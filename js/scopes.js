/* ===================== Data scopes ===================== *
 * The backend has two scopes:
 *  global  — shared for the whole run: trigger input (Start inputSchema / inputDefaults; `input.x` is an alias of `global.x`), executionId,
 *            and every value exported with a node's globalOutputs. Nodes (e.g. Set Variable) never write to global directly.
 *  context — the output of the node right BEFORE the current one (default scope; replaced after every node, never accumulated).
 *            A Switch puts out { previous: the context it received, unchanged; matchedCase: {label, value, isDefault} }.
 *            Conditional Split gives each branch { <outputVariable>: the items of that branch, firstItem, previous: the context the Split received }.
 *            Merge joins branches: context.<alias> = the output of that branch, null when it did not run.
 *  JSONPath is only path syntax. Loop passes the current item / index through context; the itemAlias of Filter / Conditional Split is no separate scope (it exists only in their conditions: item.status). */
const GLOBAL_OUT_TYPES=['http','setvar'];     // nodes known to accept globalOutputs (HTTP, Set Variable)
const RESERVED_GLOBAL=['executionId'];
const MATCHED_CASE='matchedCase';             // the key of a Switch output beside previous
const lc=x=>String(x??'').trim().toLowerCase();
const isMatchedCase=name=>lc(String(name??'').split('.')[0])===lc(MATCHED_CASE);
/** nodes with an edge into n (each node once) */
const prevOf=n=>[...new Set(state.edges.filter(e=>e.to===n.id).map(e=>e.from))].map(byId).filter(Boolean);
/** names the Start node declares: inputSchema fields + inputDefaults keys */
function startFieldNames(){
  const st=state.nodes.find(x=>x.type==='start'); if(!st) return [];
  return [...new Set([...st.meta.inputSchema.fields.map(f=>f.name.trim()), ...st.meta.inputDefaults.map(r=>r.key.trim())].filter(Boolean))];
}
/** every node that can run before n (reverse walk over the edges) */
function ancestorsOf(n){
  const seen=new Set(), q=[n.id];
  while(q.length){ const c=q.shift(); for(const e of state.edges) if(e.to===c && !seen.has(e.from)){ seen.add(e.from); q.push(e.from); } }
  seen.delete(n.id);
  return [...seen].map(byId).filter(Boolean);
}
/** global names readable at n → where they come from */
function globalNamesAt(n){
  const out=new Map(RESERVED_GLOBAL.map(k=>[k,'execution']));
  startFieldNames().forEach(k=>out.set(k,'Start input'));
  for(const a of ancestorsOf(n)) for(const o of (a.meta.globalOutputs||[])) if(o.name.trim() && !out.has(o.name.trim())) out.set(o.name.trim(),`globalOutputs of "${a.name}"`);
  return out;
}
/** output keys of the single node right before n: {from, keys, closed} (closed = a key outside the list cannot exist) or null when unknown */
function contextAt(n,seen=[]){
  const ps=prevOf(n);
  if(ps.length!==1) return null;
  const q=ps[0];
  if(q.type==='switch') return {from:q, keys:[PREVIOUS, MATCHED_CASE], closed:true};      // exactly these two keys
  if(q.type==='loop') return inBody(q,n) ? {from:q, keys:[q.meta.itemAlias.trim()||'currentItem', q.meta.indexAlias.trim()||'currentIndex'], closed:false}   // first node of the body: {itemAlias, indexAlias, accumulator?}
                                         : {from:q, keys:['results'], closed:false};                                                                         // after the loop: results[] (+ accumulator)
  if(q.type==='setvar') return {from:q, keys:[...new Set(q.meta.mappings.map(v=>v.targetField.trim().split('.')[0]).filter(Boolean))], closed:true};       // the mapping result is the node's output
  if(q.type==='agent' && q.meta.outputSchemaOn){ const sc=q.meta.outputSchema; return {from:q, keys:sc.fields.map(f=>f.name.trim()).filter(Boolean), closed:!sc.allowAdditionalFields && sc.fields.length>0}; }
  if(q.type==='agent') return {from:q, keys:['text'], closed:true};      // no outputSchema: the output is only { text }
  if(q.type==='filter') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), FIRST_ITEM])].filter(Boolean), closed:false};
  if(q.type==='split') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), FIRST_ITEM, PREVIOUS])].filter(Boolean), closed:!!q.meta.outputVariable.trim()};      // exactly these three keys
  if(hasInputs(q)) return {from:q, keys:q.meta.inputs.map(x=>x.alias.trim()).filter(Boolean), closed:q.meta.inputs.every(x=>x.alias.trim())};      // exactly the branch names
  return {from:q, keys:[], closed:false};
}
/** global./input./context. references in a text: path form (global.x) and placeholder form ({{global:x}}) */
function refsIn(text){
  const out=[], t=String(text??'');
  t.replace(/\{\{\s*(global|input|context)\s*:\s*([A-Za-z_][\w-]*)/g,(m,sc,nm)=>{ out.push({scope:sc==='context'?'context':'global', name:nm}); return m; });
  t.replace(/(?<![\w.$:])(global|input|context)\.([A-Za-z_][\w-]*)/g,(m,sc,nm)=>{ out.push({scope:sc==='context'?'context':'global', name:nm}); return m; });
  return out;
}
/** every text of a node that can hold a reference, as [object, key] (so that it can be rewritten, see switchPathsIn) */
function refSlots(n){
  const m=n.meta, of=(list,k)=>list.map(x=>[x,k]);
  switch(n.type){
    case 'http'  : return [[m,'url'], [m,'body'], ...of(m.headers,'value'), ...of(m.queryBindings,'value')];
    case 'agent' : return of([...m.promptPaths, ...m.filePaths],'path');
    case 'tool'  : return of(m.argumentBindings,'value');
    case 'setvar': return of(m.mappings.filter(v=>v.source!=='literal'),'sourcePath');
    case 'loop'  : case 'filter': case 'split': return [[m,'collectionPath']];
    case 'switch': return [[m,'expressionPath']];
    default      : return [];
  }
}
const refTexts=n=>refSlots(n).map(([o,k])=>o[k]);
/** nodes with an edge into n, without the edge that closes a loop (each node once) */
const realPrevOf=n=>[...new Set(state.edges.filter(e=>e.to===n.id && !isReturn(e)).map(e=>e.from))].map(byId).filter(Boolean);
/** Reference / globalOutputs problems of the whole workflow: [{n, msg}] */
function scopeIssues(){
  const out=[], reserved=new Set([...RESERVED_GLOBAL,...startFieldNames()].map(lc));
  for(const n of state.nodes){
    if(n.type==='start'||n.type==='end') continue;
    const gl=globalNamesAt(n), glc=new Set([...gl.keys()].map(lc)), cx=contextAt(n), seen=new Set();
    for(const r of refTexts(n).flatMap(refsIn)){
      const key=r.scope+'.'+lc(r.name); if(seen.has(key)) continue; seen.add(key);
      if(r.scope==='global' && !glc.has(lc(r.name)))
        out.push({n,msg:`reads global.${r.name}, but it is not defined by the Start input, executionId or the globalOutputs of an earlier node`});
      if(r.scope==='context' && cx && cx.closed && !cx.keys.some(k=>lc(k)===lc(r.name)))
        out.push({n,msg:`reads context.${r.name}, which is not in the output of the previous node "${cx.from.name}" (${cx.keys.join(', ')||'no fields'})`
          +(hasCases(cx.from) ? ` — what the ${TYPES[cx.from.type].label} received is under ${PREVIOUS}: context.${PREVIOUS}.${r.name}` : '')});
      const ps=realPrevOf(n), sw=ps.find(q=>q.type==='switch');      // several ways in: contextAt knows nothing, but after a Switch only previous and matchedCase exist
      if(r.scope==='context' && ps.length>1 && sw && ![PREVIOUS,MATCHED_CASE].some(k=>lc(k)===lc(r.name)))
        out.push({n,msg:`reads context.${r.name}, but ${ps.length} nodes lead here and after Switch "${sw.name}" what it received is under ${PREVIOUS}: context.${PREVIOUS}.${r.name} — one path cannot fit every way in`});
    }
    const go=(n.meta.globalOutputs||[]).filter(o=>o.name.trim());
    if(go.length && loopOf(n)) out.push({n,msg:'globalOutputs is not supported inside a Loop body'});
    const names=new Set();
    for(const o of go){
      const nm=o.name.trim();
      if(reserved.has(lc(nm))) out.push({n,msg:`globalOutputs name "${nm}" is reserved (executionId or a field of the Start input)`});
      else if(/^input(\.|$)/i.test(nm)) out.push({n,msg:`globalOutputs name "${nm}" uses the reserved prefix "input"`});
      if(names.has(lc(nm))) out.push({n,msg:`globalOutputs name "${nm}" is listed twice`}); names.add(lc(nm));
      if(!o.sourcePath.trim()) out.push({n,msg:`globalOutputs "${nm}" has no sourcePath`});
    }
  }
  return out;
}
/** all problems that Validate reports (Set Variable rows + Filter limit / outputVariable + Conditional Split cases + Merge branches + Agent promptPaths, filePaths and outputSchema + references + globalOutputs) */
const allIssues=()=>[...state.nodes.filter(n=>n.type==='setvar').flatMap(n=>mappingIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='filter').flatMap(n=>filterIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='split').flatMap(n=>splitIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(hasInputs).flatMap(n=>mergeIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='switch').flatMap(n=>switchIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='agent').flatMap(n=>[...pathRowIssues(n,'promptPaths'), ...filePathIssues(n), ...(n.meta.outputSchemaOn?schemaIssues(n.meta.outputSchema):[])].map(msg=>({n,msg}))), ...scopeIssues()];
/* ---------- Scope visualisation (UI only — never part of the exported / imported JSON) ---------- */
const litType=v=>{ const t=typedConstant(v); return t===null ? 'null' : Array.isArray(t) ? 'array' : typeof t==='object' ? 'object' : typeof t==='number' ? (Number.isInteger(t)?'integer':'number') : typeof t; };
const fieldTree=fs=>(fs||[]).filter(f=>f.name.trim()).map(f=>({name:f.name.trim(), type:f.type, required:!!f.required, item:f.type==='array' ? f.items?.type||'' : '', children:fieldTree(f.type==='object' ? f.fields : f.type==='array' && f.items && f.items.type==='object' ? f.items.fields : [])}));
/** Fields that arrive from several nodes, as one list: same name → one entry; required only when every source has it as required */
function mergeFields(lists){
  if(lists.length===1) return lists[0];
  const out=new Map();
  lists.forEach(fs=>fs.forEach(f=>out.set(f.name,[...(out.get(f.name)||[]),f])));
  return [...out.values()].map(fs=>({...fs[0], type:[...new Set(fs.flatMap(f=>f.type.split(' | ')))].join(' | '), item:fs.every(f=>f.item) ? [...new Set(fs.map(f=>f.item))].join(' | ') : '', required:fs.length===lists.length && fs.every(f=>f.required), children:mergeFields(fs.map(f=>f.children||[]))}));
}
/** The node whose fields the builder cannot know, for one entry of outputOf (looks through a Switch); null when they are known */
const unknownIn=c=>'unknown' in c ? c.unknown : !c.fields.length && c.from.type!=='start' ? c.from : null;
/** What an "is null" case tells about the value at expressionPath on the way from Switch q to n: true = it is null, false = it is not, null = not known */
function nullOnBranch(q,n){
  const ports=state.edges.filter(e=>e.from===q.id && e.to===n.id).map(e=>e.port), at=q.meta.cases.map(isNullCase);
  if(!ports.length || !at.includes(true)) return null;
  const on=ports.map(p=>p!=='default' && !!at[p]);
  return on.every(Boolean) ? true : on.some(Boolean) ? null : false;
}
/** The same fields with the one at path (names) narrowed: null → type null without children, not null → the type without null */
const narrowNull=(fields,path,isNull)=>fields.map(f=>lc(f.name)!==lc(path[0]) ? f
  : path.length>1 ? {...f, children:narrowNull(f.children||[],path.slice(1),isNull)}
  : isNull ? {...f, type:'null', item:'', children:[]} : {...f, type:f.type.split(' | ').filter(t=>t!=='null').join(' | ')||f.type});
/** Switch / Conditional Split: the context node q received, as the field previous (its children are the fields of the node(s) before q) */
function previousField(q,seen,narrow=f=>f){
  const src=seen.includes(q) ? [] : realPrevOf(q).map(p=>({from:p, ...outputOf(p,q,[...seen,q])})), unknown=src.map(unknownIn).find(Boolean)||null;
  return {name:PREVIOUS, type:'object', children:narrow(mergeFields(src.map(c=>c.fields))),
    note:`the context ${TYPES[q.type].label} received${src.length ? `: the output of ${src.map(c=>`"${c.from.name}"`).join(' or ')}` : ''}, unchanged`+(unknown ? ` — fields of "${unknown.name}" are not known` : '')};
}
/** Switch: { previous: the context it received, unchanged; matchedCase }. An earlier Switch's matchedCase is at context.previous.matchedCase. */
function switchOutput(q,n,seen){
  const branch=state.edges.filter(e=>e.from===q.id && e.to===n.id).map(e=>edgeLabel(e)?.text).filter(Boolean);
  const path=contextPath(q.meta.expressionPath), nul=path ? nullOnBranch(q,n) : null;
  return {unknown:null,
    fields:[previousField(q,seen,got=>nul===null ? got : narrowNull(got,path,nul)),
      {name:MATCHED_CASE, type:'object', children:[{name:'label',type:'string',children:[]},{name:'value',type:'string | null',children:[]},{name:'isDefault',type:'boolean',children:[]}]}],
    note:`${PREVIOUS} (the context it received) + ${MATCHED_CASE}`+(branch.length ? ` · branch: ${branch.join(' or ')}` : '')};
}
/** Filter: the filtered list + firstItem. Both have the item type of the input list, when it is known (`seen` stops at a ring of nodes).
 *  hideChildren: the scope panel lists the fields of an element under firstItem only, where the path is real. */
function filterOutput(q,seen){
  const src=seen.includes(q) ? null : sourceList(q,[...seen,q]), item=src?.item||'', children=src?.children||[], name=q.meta.outputVariable.trim()||'(outputVariable)';
  return {fields:[...(lc(name)===lc(FIRST_ITEM) ? [] : [{name, type:'array', item, children, hideChildren:true}]),
      {name:FIRST_ITEM, type:[...new Set([...(item||'item').split(' | '),'null'])].join(' | '), children}],
    note:`filtered list + ${FIRST_ITEM} (null when nothing matches)`};
}
/** Conditional Split: the same two keys as a Filter, holding only the items of the branch that leads to n. A branch without items is skipped, so firstItem always holds an item. */
function splitOutput(q,n,seen){
  const branch=state.edges.filter(e=>e.from===q.id && e.to===n.id).map(e=>edgeLabel(e)?.text).filter(Boolean);
  const o=filterOutput(q,seen), kinds=t=>t.split(' | ').filter(x=>x!=='null').join(' | ')||'item';
  return {unknown:null, fields:[...o.fields.map(f=>f.name===FIRST_ITEM ? {...f, type:kinds(f.type)} : f), previousField(q,seen)],
    note:`only the items of ${branch.length ? `branch: ${branch.join(' or ')}` : 'this branch'} + ${FIRST_ITEM} (a branch without items is skipped) + ${PREVIOUS}`};
}
/** Merge: one field per branch, holding what the last node of that branch put out */
function mergeOutput(q,seen){
  const fields=q.meta.inputs.flatMap((x,i)=>{
    const e=inEdge(q,i), s=e && byId(e.from); if(!s || !x.alias.trim()) return [];
    const o=seen.includes(q) ? {fields:[]} : outputOf(s,q,[...seen,q]), skip=maySkip(q,e), known=!unknownIn({from:s,...o}) && s.type!=='start', lab=edgeLabel(e)?.text;
    return [{name:x.alias.trim(), type:(known ? 'object' : 'any')+(skip ? ' | null' : ''), children:o.fields,
      note:`output of "${s.name}"${lab && lab!==x.alias.trim() ? ` (${lab})` : ''}${known ? '' : ' — fields are not known'}${skip ? ' · null when this branch did not run' : ''}`}];
  });
  return {fields, unknown:null, note:fields.length ? 'one field per branch, under the name of the branch' : 'no branch is connected yet'};
}
/** What node q puts into the context of the node after it (n = that next node): {fields:[{name,type,required?,children}], note, unknown? (see unknownIn)} */
function outputOf(q,n,seen=[]){
  switch(q.type){
    case 'switch': return switchOutput(q,n,seen);
    case 'agent' : if(!q.meta.outputSchemaOn) return {fields:[{name:'text', type:'string', children:[]}], note:'outputSchema is off — the answer is plain text'};
                   return {fields:fieldTree(q.meta.outputSchema.fields), note: q.meta.outputSchema.allowAdditionalFields ? 'outputSchema (extra fields allowed)' : 'outputSchema (closed)'};
    case 'setvar': return {fields:q.meta.mappings.filter(r=>r.targetField.trim()).map(r=>({name:r.targetField.trim(), type:r.source==='literal'?litType(r.literal):'from '+(r.sourcePath.trim()||'?'), children:[]})), note:'result of the mappings'};
    case 'filter': return filterOutput(q,seen);
    case 'split' : return splitOutput(q,n,seen);
    case 'merge' : return mergeOutput(q,seen);
    case 'loop'  : return inBody(q,n)
      ? {fields:[{name:q.meta.itemAlias.trim()||'currentItem', type:'item', children:[]},{name:q.meta.indexAlias.trim()||'currentIndex', type:'integer', children:[]}], note:'entry of the loop body (+ accumulator when configured)'}
      : {fields:[{name:'results', type:'array', children:[]}], note:'after the loop (+ accumulator for Reduce / DoUntil)'};
    case 'http'  : return {fields:[], note:`response data taken with responsePath ${q.meta.responsePath||'$'} — fields are not known`};
    case 'start' : return {fields:[], note:'trigger — read the input through global.*'};
    default      : return {fields:[], note:'fields are not known'};
  }
}
/** Everything node n can read: {globals:[{name,type,from}], ctx:[{from, fields, note}]} */
function scopeInfo(n,seen=[]){
  const st=state.nodes.find(x=>x.type==='start'), globals=new Map();
  globals.set('executionId',{type:'string', from:'execution'});
  if(st){
    st.meta.inputSchema.fields.filter(f=>f.name.trim()).forEach(f=>globals.set(f.name.trim(),{type:f.type, from:'Start input'}));
    st.meta.inputDefaults.filter(r=>r.key.trim() && !globals.has(r.key.trim())).forEach(r=>globals.set(r.key.trim(),{type:'default', from:'Start inputDefaults'}));
  }
  for(const a of ancestorsOf(n)) for(const o of (a.meta.globalOutputs||[])){
    const nm=o.name.trim(); if(!nm || globals.has(nm)) continue;
    const src=a.type==='setvar' ? a.meta.mappings.find(r=>r.targetField.trim()===o.sourcePath.trim()) : null;
    globals.set(nm,{type: src ? (src.source==='literal'?litType(src.literal):'—') : '—', from:`globalOutputs of "${a.name}" ← ${o.sourcePath||'?'}`});
  }
  const preds=prevOf(n);
  return {globals:[...globals].map(([name,v])=>({name,...v})), ctx:preds.map(q=>({from:q, ...outputOf(q,n,seen)}))};
}
/** Variables node n can read, each once, for the autocomplete. See varsAt. */
function acVars(n){
  const seen=new Set();
  return varsAt(n).filter(v=>{ const k=v.scope+'.'+v.path; return !seen.has(k) && seen.add(k); });
}
/** Variables node n can read: [{scope, path, type, item (element type of an array, when known), from}], once per node they can come from. Children of objects are listed as a.b; children of an array are not (they need an index). */
function varsAt(n,seen=[]){
  const info=scopeInfo(n,seen), st=state.nodes.find(x=>x.type==='start'), startTree=st ? fieldTree(st.meta.inputSchema.fields) : [];
  const flat=(fs,scope,from,pre='')=>fs.filter(f=>/^[A-Za-z_$]/.test(f.name)).flatMap(f=>[{scope,path:pre+f.name,type:f.type,item:f.item||'',from,children:f.children},
    ...(f.type==='array' ? [] : flat(f.children||[],scope,from,pre+f.name+'.'))]);
  const out=info.globals.flatMap(g=>flat([{...g,...(g.from==='Start input' ? startTree.find(f=>f.name===g.name) : {children:[]})}],'global',g.from));
  const prev=info.ctx.filter(c=>!inBody(n,c.from));      // the edge that closes a loop is not a source of the Loop node's own input
  prev.forEach(c=>out.push(...flat(c.fields,'context',`output of "${c.from.name}"`)));
  const unknown=prev.map(unknownIn).find(Boolean);
  if(unknown) out.push({scope:'context',path:'',type:'',from:`fields of "${unknown.name}" are not known — type the name`});
  return out;
}
/** The list that collectionPath leads to: {item: element type or '', children: fields of one element}; null when it is not known to be a list */
function sourceList(n,seen=[]){
  const m=/^(?:\$\.)?(global|input|context)\.(.+)$/i.exec(n.meta.collectionPath.trim()); if(!m) return null;
  const scope=lc(m[1])==='context'?'context':'global', at=varsAt(n,seen).filter(v=>v.scope===scope), hits=at.filter(v=>v.path && lc(v.path)===lc(m[2]));
  if(!hits.length || !hits.every(v=>v.type==='array')) return null;
  const sure=at.every(v=>v.path) && hits.every(v=>v.item);           // a node with unknown fields may bring another kind of list
  return {item: sure ? [...new Set(hits.flatMap(v=>v.item.split(' | ')))].join(' | ') : '', children: mergeFields(hits.map(v=>v.children||[]))};
}
/** Filter / Conditional Split: the item itself (its alias) + its fields, when the list's schema is known */
function acItemFields(n){
  const list=sourceList(n), a=aliasOf(n.meta);
  const flat=(fs,pre)=>fs.flatMap(f=>[{scope:'',path:pre+f.name,type:f.type,from:'field of each element'}, ...(f.type==='array' ? [] : flat(f.children||[],pre+f.name+'.'))]);
  return [{scope:'',path:a,type:list?.item||'',from:'the item itself'}, ...(list ? flat(list.children,a+'.') : [])];
}
/** Outline the nodes the clicked node reads from: blue = context source (previous node, and through a Switch, Conditional Split or Merge the nodes before it), orange dashed = nodes that export globals */
function markScopes(n){
  els.forEach(el=>el.classList.remove('ctx-src','glob-src'));
  if(!n || n.type==='start' || n.type==='end') return;
  const prev=new Set(prevOf(n).map(q=>q.id));
  prev.forEach(id=>{ const q=byId(id); if(hasCases(q) || hasInputs(q)) prevOf(q).forEach(p=>p.id!==n.id && prev.add(p.id)); });      // a Set also visits what is added on the way
  prev.forEach(id=>els.get(id)&&els.get(id).classList.add('ctx-src'));
  ancestorsOf(n).filter(a=>(a.meta.globalOutputs||[]).some(o=>o.name.trim()) && !prev.has(a.id)).forEach(a=>els.get(a.id)&&els.get(a.id).classList.add('glob-src'));
}
function copyPath(t){ copyText(t).then(ok=>toast(ok?`Copied ${t}`:`Select and copy: ${t}`,ok?'ok':'err')); }
const scpRow=(path,type,note,color,indent=0)=>h('div',{class:'scp-row',title:'Click to copy '+path,style:`--k:${color};margin-left:${indent*14}px`,onclick:()=>copyPath(path)},
  h('code',{},path), type?h('small',{class:'scp-type'},type):null, note?h('small',{},note):null);
function treeRows(fields,prefix,indent,color){
  return fields.flatMap(f=>[scpRow(prefix+f.name, f.type+(f.required?' · required':''), f.note||'', color, indent), ...treeRows(f.hideChildren ? [] : f.children||[],prefix+f.name+'.',indent+1,color)]);
}
/** "Data scopes" section of the node panel: global variables that exist at this node + the context from the node(s) before it */
function scopeSection(n){
  const d=h('details',{id:'scopeSec'}); d.open=true; fillScopes(d,n); return d;
}
/** rebuild the rows of the section (after edges / nodes changed while the panel is open) */
function refreshScopes(){
  const d=document.getElementById('scopeSec'), n=panel.hidden?null:byId(panelId);
  if(d && n){ const o=d.open; d.textContent=''; fillScopes(d,n); d.open=o; }
  markScopes(n);
}
function fillScopes(d,n){
  const info=scopeInfo(n), G='#b45309', C='#2563eb', mg=hasInputs(n);      // a Merge reads nothing itself: show its result, as the next node sees it
  if(mg) info.ctx=[{from:n, ...outputOf(n,null)}];
  d.append(h('summary',{},mg ? 'Data scopes — what the next node can read' : 'Data scopes — what this node can read'),
    h('small',{class:'note'},'UI help only — not part of the exported / imported JSON. Click a row to copy its path. The blue / orange outlines on the canvas show where the data comes from.'),
    h('div',{class:'scp-head'},h('span',{class:'scp-badge',style:`background:${G}`},'global'),h('span',{},'shared for the whole run · input.x = global.x')),
    ...info.globals.map(g=>scpRow('global.'+g.name,g.type,g.from,G)),
    h('div',{class:'scp-head'},h('span',{class:'scp-badge',style:`background:${C}`},'context'),
      h('span',{},mg ? 'output of this Merge' : info.ctx.length>1 ? `output of the previous node (${info.ctx.length} nodes lead here — it depends on which one ran)` : 'output of the previous node')),
    ...(info.ctx.length ? info.ctx.flatMap(c=>[
        h('div',{class:'note',style:'margin:4px 0 2px'},h('b',{},c.from.name),` · ${TYPES[c.from.type].label} — ${c.note}`),
        ...treeRows(c.fields,'context.',0,C)])
      : [h('small',{class:'note'},'No node leads here yet, so the context is empty.')]));
}
/** globalOutputs editor: copies values of this node's output (context) into global for the nodes after it */
function globalOutputsSec(m,open){
  return sec('globalOutputs',[
    listEditor(m.globalOutputs,[{key:'name',ph:'caseId'},{key:'sourcePath',ph:'data.caseId',ac:'own'}],()=>({name:'',sourcePath:''}),'Add output'),
    h('small',{class:'note'},'Saves values from THIS node\'s output into global, so later nodes can read global.name. Not supported inside a Loop body; the name must not be executionId, a field of the Start input, or start with "input".')],open);
}
/* ---------- Older workflows: a Switch used to pass its context on with matchedCase added ----------
 * Since 22 Dec 2026 a Switch puts out { previous, matchedCase }. Paths written for the older output read context.x right after a Switch;
 * they now have to read context.previous.x. matchedCase stays where it was (context.matchedCase is the nearest Switch, as before).
 * Saved workflows carry state.switchPrevious once their paths are in the new form (internal, never exported). docs/data-scopes.md "Older workflows". */
const PREV_FMT='switchPrevious';
/** How many Switches in a row hand their output to n, counted back from n: 0 = none; null = not one way (several nodes lead here, or to a Switch on the way, and a Switch is among them) */
function switchDepth(n,seen=new Set()){
  const ps=realPrevOf(n);
  if(!ps.some(q=>q.type==='switch')) return 0;
  if(ps.length!==1 || seen.has(ps[0].id)) return null;
  seen.add(ps[0].id);
  const d=switchDepth(ps[0],seen);
  return d===null ? null : d+1;
}
/** context references in a text, in path form (context.x, $.context.x) and placeholder form ({{context:x}}, {{context.x}}): 1 = head, 2 = first name, 3 = .second name */
const CTX_REF_RE=/((?<![\w.$:])(?:\$\.)?context\.|\{\{\s*context\s*:\s*)([A-Za-z_][\w-]*)(\.[A-Za-z_][\w-]*)?/g;
/** Each reference that the older output explains: under = '' for context.x, or a Merge branch name for context.<under>.x. kind: 'case' (matchedCase, stays), 'prev' (already starts with previous), 'old' */
function oldRefs(t,under){
  const out=[];
  String(t??'').replace(CTX_REF_RE,(m,head,a,b,at)=>{
    const name=under ? (lc(a)===lc(under) && b ? b.slice(1) : null) : a;
    if(name!==null) out.push({at, m, head, a, b:b||'', kind:isMatchedCase(name) ? 'case' : lc(name)===lc(PREVIOUS) ? 'prev' : 'old'});
    return m;
  });
  return out;
}
/** The text with previous. put in front of every reference that is not matchedCase (k times: one per Switch in a row). withPrev: also references that already start with previous (they named a field "previous" of the older output). */
function deepenRefs(t,k,under,withPrev){
  const refs=oldRefs(t,under).filter(r=>r.kind==='old' || (withPrev && r.kind==='prev')); if(!refs.length) return t;
  let s=String(t), add='previous.'.repeat(k);
  for(const r of refs.reverse()) s=s.slice(0,r.at)+r.head+(under ? r.a+'.'+add+r.b.slice(1) : add+r.a+r.b)+s.slice(r.at+r.m.length);
  return s;
}
/** Where the older Switch output is read in the open workflow: [{n, slots, k, under}] (n reads it straight after k Switches, or through branch `under` of a Merge) */
function oldSwitchReaders(){
  const out=[];
  for(const n of state.nodes){
    const slots=refSlots(n).filter(([o,key])=>typeof o[key]==='string'); if(!slots.length) continue;
    const d=switchDepth(n); if(d) out.push({n, slots, k:d, under:''});
    const ps=realPrevOf(n);
    if(ps.length===1 && hasInputs(ps[0])) ps[0].meta.inputs.forEach((x,i)=>{
      const e=inEdge(ps[0],i), s=e && byId(e.from), a=x.alias.trim(), d2=s && s.type==='switch' && a ? switchDepth(s) : null;
      if(d2!==null) out.push({n, slots, k:d2+1, under:a});
    });
  }
  return out;
}
/** Rewrite the paths of an older workflow for the Switch output { previous, matchedCase }. sure: the workflow is known to be older (saved without the mark);
 *  otherwise (import) it is taken as older only when no path after a Switch starts with previous yet. Returns the number of texts that changed. */
function switchPathsIn(sure){
  const readers=oldSwitchReaders();
  const newer=!sure && readers.some(r=>r.slots.some(([o,key])=>oldRefs(o[key],r.under).some(x=>x.kind==='prev')));
  let changed=0;
  if(!newer) for(const r of readers) for(const sl of r.slots){ const [o,key]=sl, t=o[key], u=deepenRefs(t,r.k,r.under,sure); if(u!==t){ o[key]=u; changed++; } }
  state[PREV_FMT]=true;
  return changed;
}
