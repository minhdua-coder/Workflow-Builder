/* ===================== Data scopes ===================== *
 * The backend has two scopes:
 *  global  — shared for the whole run: trigger input (Start inputSchema / inputDefaults; `input.x` is an alias of `global.x`), executionId,
 *            and every value exported with a node's globalOutputs. Nodes (e.g. Set Variable) never write to global directly.
 *  context — the output of the node right BEFORE the current one (default scope; replaced after every node, never accumulated).
 *            A Switch is the exception: it passes the context it received on unchanged and adds one key, matchedCase {label, value, isDefault}.
 *            Conditional Split gives each branch its own context: only the items of that branch.
 *            Merge joins branches: context.<alias> = the output of that branch, null when it did not run.
 *  nodes   — the output of any node that runs before the current one, by nodeId: nodes.<nodeId>.<field> (js/node-refs.js, docs/node-references.md).
 *  JSONPath is only path syntax. Loop passes the current item / index through context; the itemAlias of Filter / Conditional Split is no separate scope (it exists only in their conditions: item.status). */
const RESERVED_GLOBAL=['executionId'];
const MATCHED_CASE='matchedCase';             // the one key a Switch adds to the context it passes on
const lc=x=>String(x??'').trim().toLowerCase();
const isMatchedCase=name=>lc(String(name??'').split('.')[0])===lc(MATCHED_CASE);
/** nodes with an edge into n (each node once) */
const prevOf=n=>{ const use=liveFor(n); return [...new Set(state.edges.filter(e=>e.to===n.id && use(e)).map(e=>e.from))].map(byId).filter(Boolean); };
/** Edges that count for node r: all of them for a node after a blocked edge, otherwise only the ones that still run (js/branches.js) */
const liveFor=r=>{ const off=offParts(); return !off.any || off.nodes.has(r.id) ? ()=>true : e=>!off.edges.has(e.id); };
/** names the Start node declares: inputSchema fields + inputDefaults keys */
function startFieldNames(){
  const st=state.nodes.find(x=>x.type==='start'); if(!st) return [];
  return [...new Set([...st.meta.inputSchema.fields.map(f=>f.name.trim()), ...st.meta.inputDefaults.map(r=>r.key.trim())].filter(Boolean))];
}
/** every node that can run before n (reverse walk over the edges) */
function ancestorsOf(n){
  const seen=new Set(), q=[n.id], use=liveFor(n);
  while(q.length){ const c=q.shift(); for(const e of state.edges) if(e.to===c && use(e) && !seen.has(e.from)){ seen.add(e.from); q.push(e.from); } }
  seen.delete(n.id);
  return [...seen].map(byId).filter(Boolean);
}
/** global names readable at n → where they come from */
function globalNamesAt(n){
  const out=new Map(RESERVED_GLOBAL.map(k=>[k,'execution']));
  startFieldNames().forEach(k=>out.set(k,'Start input'));
  for(const w of globalWritersAt(n).values()) if(![...out.keys()].some(k=>lc(k)===lc(w.name))) out.set(w.name,writersNote(w));
  return out;
}
/* ---- globalOutputs on every node (docs/global-outputs.md) ---- */
const GLOBAL_ALIAS_RE=/^[A-Za-z_][A-Za-z0-9_]*$/;      // global.<alias>: letters without accents, digits, _ ; no dot, no dash, not starting with a digit
/** an edge that does not always run when its node runs: a Switch / If/Else / Conditional Split picks its outputs, a Loop may run its body zero times */
const choiceEdge=e=>{ const s=byId(e.from); return !!s && (s.type==='switch' || isIf(s) || s.type==='split' || (s.type==='loop' && inBody(s,byId(e.to)||{id:''}))); };
/** true when every run that reaches n has run at least one of the nodes ws before (nodes before n). A Fork runs all of its branches, so a node on a
 *  Fork branch counts as run; a Switch / If/Else whose every output is connected and leads to one of ws counts too. */
function runsBefore(ws,n){
  ws=[].concat(ws);
  const use=liveFor(n), es=state.edges.filter(use), st=state.nodes.find(x=>x.type==='start');
  if(!st) return false;
  const F=new Set(ws.map(a=>a.id));      // nodes that make one of ws run for sure
  const ports=x=>x.type==='switch' ? [...x.meta.cases.map((c,i)=>String(i)),'default'] : isIf(x) ? ['0','default'] : null;
  for(let grew=true; grew;){
    grew=false;
    for(const x of state.nodes){
      if(F.has(x.id)) continue;
      const out=es.filter(e=>e.from===x.id), ps=ports(x);
      const forced=out.some(e=>!choiceEdge(e) && F.has(e.to))
        || (ps && out.length && ps.every(p=>out.some(e=>String(e.port)===p)) && out.every(e=>F.has(e.to)));      // one output always runs, and each one leads into F
      if(forced){ F.add(x.id); grew=true; }
    }
  }
  if(F.has(st.id)) return true;
  const seen=new Set([st.id]), w=[st.id];      // can a run reach n without entering F?
  while(w.length){ const c=w.shift(); for(const e of es) if(e.from===c && !seen.has(e.to)){ if(e.to===n.id) return false; if(F.has(e.to)) continue; seen.add(e.to); w.push(e.to); } }
  return true;
}
/** the global aliases written before n: Map lc(alias) → {name, writers:[{node, sourcePath, sure}]}, nearest writer first. sure = that node has always run when n runs */
function globalWritersAt(n){
  const out=new Map();
  for(const a of ancestorsOf(n)) for(const o of (a.meta.globalOutputs||[])){
    const nm=String(o.name??'').trim(); if(!nm) continue;
    if(!out.has(lc(nm))) out.set(lc(nm),{name:nm, writers:[]});
    out.get(lc(nm)).writers.push({node:a, sourcePath:String(o.sourcePath??'').trim()});
  }
  for(const w of out.values()) w.sure=runsBefore(w.writers.map(x=>x.node),n);      // set for sure: every run that reaches n has run one of the writers
  return out;
}
/** where a global alias comes from, for the autocomplete and the Data scopes panel */
function writersNote(w){
  const ws=w.writers, sure=w.sure;
  return `globalOutputs of ${ws.map(x=>`"${x.node.name}" ← ${x.sourcePath||'?'}`).join(', ')}`
    +(sure ? '' : ` · maybe not set: a run can reach this node without passing ${ws.length>1 ? 'any of them' : 'it'}`);
}
/** the output of node a as the nodes after it see it (any branch): {fields, note} */
function ownOutput(a){ try{ return outputOf(a,{id:'\0'}); }catch(e){ return {fields:[], note:'fields are not known'}; } }
/** the field at a dot path of a node's own output, or null when it is not known */
function ownField(a,path){
  let fs=ownOutput(a).fields||[], f=null;
  for(const part of String(path??'').trim().replace(/^\$\.?/,'').split('.').filter(Boolean)){
    f=fs.find(x=>x.name===part.replace(/\[\d+\]$/,'')); if(!f) return null;
    fs=/\[\d+\]$/.test(part) ? (f.children||[]) : f.children||[];
  }
  return f;
}
/** two writers of one alias that can run in the same run with no order between them (neither is before the other, and no Switch / If/Else
 *  sends them down different outputs) */
function writeRace(a,b){
  const anc=x=>new Set(ancestorsOf(x).map(y=>y.id)), aa=anc(a), ab=anc(b);
  if(aa.has(b.id) || ab.has(a.id)) return false;
  const reach=(from,to)=>{ const seen=new Set([from]), q=[from]; while(q.length){ const c=q.shift(); if(c===to) return true; for(const e of state.edges) if(e.from===c && !seen.has(e.to)){ seen.add(e.to); q.push(e.to); } } return false; };
  for(const x of state.nodes) if((x.type==='switch' || isIf(x)) && aa.has(x.id) && ab.has(x.id)){
    const ports=t=>new Set(state.edges.filter(e=>e.from===x.id && reach(e.to,t.id)).map(e=>String(e.port)));
    const pa=ports(a), pb=ports(b);
    if(pa.size && pb.size && ![...pa].some(p=>pb.has(p))) return false;      // only one of the two outputs runs
  }
  return true;
}
/** problems of the globalOutputs of the whole workflow: aliases written twice in a race (docs/global-outputs.md) */
function globalRaceIssues(){
  const out=[], ws=state.nodes.filter(n=>!nodeOff(n) && GLOBAL_OUT_TYPES.includes(n.type)).flatMap(n=>(n.meta.globalOutputs||[]).filter(o=>String(o.name??'').trim()).map(o=>({n, name:o.name.trim()})));
  for(let i=0;i<ws.length;i++) for(let j=i+1;j<ws.length;j++){
    const a=ws[i], b=ws[j];
    if(a.n===b.n || lc(a.name)!==lc(b.name) || !writeRace(a.n,b.n)) continue;
    out.push({n:a.n, msg:`global.${a.name} is also written by "${b.n.name}", and the two can both run in one run with no order between them (parallel or separate branches) — which value is kept is not defined; give one of them another alias`});
  }
  return out;
}
/** output keys of the single node right before n: {from, keys, closed} (closed = a key outside the list cannot exist) or null when unknown */
function contextAt(n,seen=[]){
  const ps=prevOf(n);
  return ps.length!==1 ? null : outKeys(ps[0],n,seen);
}
/** output keys node q hands to the next node n: {from, keys, closed} */
function outKeys(q,n,seen=[]){
  if(q.type==='switch'){      // passes its own context on + matchedCase (`seen` stops at a ring of Switches)
    const c=seen.includes(q) ? null : contextAt(q,[...seen,q]);
    return {from:q, keys:[...(c?c.keys:[]).filter(k=>!isMatchedCase(k)), MATCHED_CASE], closed:!!c && c.closed};
  }
  if(isIf(q) || isFork(q)){      // If/Else and Fork pass the context they received on unchanged
    const c=seen.includes(q) ? null : contextAt(q,[...seen,q]);
    return {from:q, keys:c ? c.keys : [], closed:!!c && c.closed};
  }
  if(q.type==='loop') return inBody(q,n) ? {from:q, keys:[q.meta.itemAlias.trim()||'currentItem', q.meta.indexAlias.trim()||'currentIndex'], closed:false}   // first node of the body: {itemAlias, indexAlias, accumulator?}
                                         : {from:q, keys:['results'], closed:false};                                                                         // after the loop: results[] (+ accumulator)
  if(q.type==='setvar') return {from:q, keys:[...new Set(q.meta.mappings.map(v=>v.targetField.trim().split('.')[0]).filter(Boolean))], closed:true};       // the mapping result is the node's output
  if(q.type==='agent' && q.meta.outputSchemaOn){ const sc=q.meta.outputSchema; return {from:q, keys:sc.fields.map(f=>f.name.trim()).filter(Boolean), closed:!sc.allowAdditionalFields && sc.fields.length>0}; }
  if(q.type==='agent') return {from:q, keys:['text'], closed:true};      // no outputSchema: the output is only { text }
  if(q.type==='filter') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), FIRST_ITEM])].filter(Boolean), closed:false};
  if(q.type==='file') return {from:q, keys:[FILE_OUT, FILE_PAGES], closed:true};      // exactly these two keys (docs/node-file.md)
  if(q.type==='aggregate') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), AGG_COUNT])].filter(Boolean), closed:!!q.meta.outputVariable.trim()};      // exactly these two keys (docs/node-aggregate.md)
  if(q.type==='join') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), ...JOIN_RESERVED])].filter(Boolean), closed:!!q.meta.outputVariable.trim()};      // exactly these four keys (docs/node-join.md)
  if(q.type==='split') return {from:q, keys:[...new Set([q.meta.outputVariable.trim(), FIRST_ITEM])].filter(Boolean), closed:!!q.meta.outputVariable.trim()};      // exactly these two keys
  if(hasInputs(q)){ const ins=q.meta.inputs.filter((x,i)=>inputLive(q,i));      // a blocked or unconnected branch is left out
    return {from:q, keys:ins.map(x=>x.alias.trim()).filter(Boolean), closed:ins.every(x=>x.alias.trim())}; }      // exactly the branch names
  return {from:q, keys:[], closed:false};
}
/** A Merge branch that is left out of the export, by its name: {m, i, name, why: 'blocked' | 'unconnected'}, or null when m has an exported branch of that name */
function goneInput(m,name){
  if(!hasInputs(m) || nodeOff(m)) return null;
  const k=lc(String(name??'').trim()), ins=m.meta.inputs;
  if(!k || ins.some((x,i)=>lc(x.alias.trim())===k && inputLive(m,i))) return null;
  const i=ins.findIndex(x=>lc(x.alias.trim())===k);
  return i<0 ? null : {m, i, name:ins[i].alias.trim(), why:inputGone(m,i)};
}
/** The Merge whose output reaches n as its context (a Switch, If/Else or Fork in between passes it on unchanged) */
function mergeBefore(n,seen=[]){
  const ps=prevOf(n); if(ps.length!==1) return null;
  const q=ps[0]; if(hasInputs(q)) return q;
  return (q.type==='switch' || isIf(q) || isFork(q)) && !seen.includes(q) ? mergeBefore(q,[...seen,q]) : null;
}
/** Message for a reference to such a branch (docs/node-merge.md) */
const goneMsg=(ref,g)=>`reads ${ref}, but branch ${g.i+1} "${g.name}" of Merge "${g.m.name}" is ${g.why==='blocked' ? 'blocked' : 'not connected'} — it is left out of the exported JSON, so the backend has no such branch. Connect or unblock that branch, or remove this reference`;
/** global./input./context. references in a text: path form (global.x) and placeholder form ({{global:x}}) */
function refsIn(text){
  const out=[], t=String(text??'');
  t.replace(/\{\{\s*(global|input|context)\s*:\s*([A-Za-z_][\w-]*)/g,(m,sc,nm)=>{ out.push({scope:sc==='context'?'context':'global', name:nm}); return m; });
  t.replace(/(?<![\w.$:])(global|input|context)\.([A-Za-z_][\w-]*)/g,(m,sc,nm)=>{ out.push({scope:sc==='context'?'context':'global', name:nm}); return m; });
  const d=/^\s*\$\.(?:(global|input|context)\.)?([A-Za-z_][\w-]*)/.exec(t);      // a path that starts with $.: $ is the context ($.data = context.data); $.global.x, $.context.x too
  if(d && (d[1] || !['global','input','context',NODES].includes(d[2]))) out.push({scope:d[1] && d[1]!=='context' ? 'global' : 'context', name:d[2]});
  return out;
}
/** every text of a node that can hold a reference, as [object, key] (so that it can be rewritten: renameNodeRefs, previousPathsBack) */
function refSlots(n){
  const m=n.meta, of=(list,k)=>list.map(x=>[x,k]);
  switch(n.type){
    case 'http'  : return [[m,'url'], [m,'body'], ...of(m.headers,'value'), ...of(m.queryBindings,'value')];
    case 'agent' : return of([...m.promptPaths, ...m.filePaths],'path');
    case 'tool'  : return of(m.argumentBindings,'value');
    case 'setvar': return of(m.mappings.filter(v=>v.source!=='literal'),'sourcePath');
    case 'loop'  : case 'filter': case 'split': case 'aggregate': return [[m,'collectionPath']];
    case 'join'  : return [[m,'leftCollectionPath'], [m,'rightCollectionPath']];
    case 'switch': return [[m,'expressionPath']];
    case 'ifelse': return of(m.cases[0]?.conditions||[],'property');
    case 'file'  : return [[m,'filePath']];
    default      : return [];
  }
}
/** every text of a node that can hold a reference */
const refTexts=n=>refSlots(n).map(([o,k])=>exprRefText(o[k],ctxTplSlot(n,o,k)));      // an expression (=… or {{= … }}) gives only its paths (js/expr.js)
/** Reference / globalOutputs problems of the whole workflow: [{n, msg}] */
function scopeIssues(){
  const out=[], reserved=new Set([...RESERVED_GLOBAL,...startFieldNames()].map(lc));
  for(const n of state.nodes){
    if(n.type==='start'||n.type==='end') continue;
    const wr=globalWritersAt(n), gl=globalNamesAt(n), glc=new Set([...gl.keys()].map(lc)), cx=contextAt(n), seen=new Set();
    for(const r of refTexts(n).flatMap(refsIn)){
      const key=r.scope+'.'+lc(r.name); if(seen.has(key)) continue; seen.add(key);
      if(r.scope==='global' && !glc.has(lc(r.name)))
        out.push({n,msg:`reads global.${r.name}, but it is not defined by the Start input, executionId or the globalOutputs of an earlier node`});
      else if(r.scope==='global' && !startFieldNames().concat(RESERVED_GLOBAL).some(k=>lc(k)===lc(r.name))){
        const w=wr.get(lc(r.name));
        if(w && !w.sure) out.push({n,msg:`reads global.${r.name}, which may not be set when this node runs: it is written only by ${w.writers.map(x=>`"${x.node.name}"`).join(', ')}, and a run can reach this node without passing ${w.writers.length>1?'any of them':'it'} (the path is then missing and the node fails)`});
      }
      const gm=r.scope==='context' && goneInput(mergeBefore(n),r.name);
      if(gm){ out.push({n,msg:goneMsg(`context.${r.name}`,gm)}); continue; }
      if(r.scope==='context' && cx && cx.closed && !cx.keys.some(k=>lc(k)===lc(r.name)))
        out.push({n,msg:`reads context.${r.name}, which is not in the output of the previous node "${cx.from.name}" (${cx.keys.join(', ')||'no fields'})`});
    }
    nodeRefIssues(n).forEach(msg=>out.push({n,msg}));
    if(n.type==='switch') for(const q of prevOf(n)) if(outputOf(q,n).fields.some(f=>isMatchedCase(f.name) && !f.bySwitch))
      out.push({n,msg:`adds ${MATCHED_CASE} to the context, which replaces the field "${MATCHED_CASE}" in the output of "${q.name}" — rename that field to keep it`});
    const go=(n.meta.globalOutputs||[]).filter(o=>String(o.name??'').trim());
    if(go.length && !GLOBAL_OUT_TYPES.includes(n.type)) out.push({n,msg:`a ${TYPES[n.type].label} node cannot write globalOutputs — they are left out of the export`});
    if(go.length && loopOf(n)) out.push({n,msg:'globalOutputs is not supported inside a Loop body — write the value after the loop (the Loop node itself can write from its results)'});
    const names=new Set();
    for(const o of go){
      const nm=o.name.trim();
      if(!GLOBAL_ALIAS_RE.test(nm)) out.push({n,msg:`globalOutputs alias "${nm}" is not a valid name (letters without accents, digits, _ ; must not start with a digit; no dot, dash or space)`});
      else if(reserved.has(lc(nm))) out.push({n,msg:`globalOutputs alias "${nm}" is reserved (executionId or a field of the Start input)`});
      else if(/^input/i.test(nm)) out.push({n,msg:`globalOutputs alias "${nm}" uses the reserved prefix "input"`});
      if(names.has(lc(nm))) out.push({n,msg:`globalOutputs alias "${nm}" is listed twice`}); names.add(lc(nm));
      if(!String(o.sourcePath??'').trim()) out.push({n,msg:`globalOutputs "${nm}" has no sourcePath (the path in this node's output)`});
      else { const sp=o.sourcePath.trim().replace(/^\$\.?/,''), ok=outKeys(n,{id:'\0'}), first=sp.split(/[.[]/)[0];
        if(/^(global|input|context|nodes)\./i.test(sp)) out.push({n,msg:`globalOutputs "${nm}": sourcePath "${o.sourcePath.trim()}" must be a path in THIS node's output, without a scope (e.g. ${ok.keys[0]||'data.caseId'}); to keep a value of another node, write it from that node`});
        else if(first && ok.closed && !ok.keys.some(k=>lc(k)===lc(first))) out.push({n,msg:`globalOutputs "${nm}": sourcePath "${sp}" is not in the output of this node (${ok.keys.join(', ')||'no fields'})`});
      }
    }
  }
  out.push(...globalRaceIssues());
  return out;
}
/** all problems that Validate reports (Join lists / aliases / keys / outputVariable + Aggregate collectionPath / valuePath / outputVariable + File operation / filePath / skip / take + Set Variable rows + Filter limit / outputVariable + Conditional Split cases + Merge branches + Agent promptPaths, filePaths and outputSchema + references + globalOutputs) */
const allIssues=()=>[...state.nodes.filter(n=>n.type==='setvar').flatMap(n=>mappingIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='filter').flatMap(n=>filterIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='split').flatMap(n=>splitIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(hasInputs).flatMap(n=>mergeIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='switch').flatMap(n=>switchIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(isIf).flatMap(n=>ifIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(isFork).flatMap(n=>forkIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='file').flatMap(n=>fileIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='aggregate').flatMap(n=>aggregateIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='join').flatMap(n=>joinIssues(n).map(msg=>({n,msg}))),
  ...state.nodes.filter(n=>n.type==='agent').flatMap(n=>[...pathRowIssues(n,'promptPaths'), ...filePathIssues(n), ...cacheIssues(n), ...(n.meta.outputSchemaOn?schemaIssues(n.meta.outputSchema):[])].map(msg=>({n,msg}))), ...state.nodes.flatMap(n=>exprIssues(n).map(msg=>({n,msg}))), ...scopeIssues(), ...envIssues()];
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
/** Switch: the context it received, unchanged, + matchedCase. The nearest Switch wins over an earlier one. */
function switchOutput(q,n,seen){
  const src=seen.includes(q) ? [] : prevOf(q).map(p=>({from:p, ...outputOf(p,q,[...seen,q])}));
  const unknown=src.map(unknownIn).find(Boolean)||null, branch=state.edges.filter(e=>e.from===q.id && e.to===n.id).map(e=>edgeLabel(e)?.text).filter(Boolean);
  const path=contextPath(q.meta.expressionPath), nul=path ? nullOnBranch(q,n) : null, got=mergeFields(src.map(c=>c.fields));
  return {unknown,
    fields:[...(nul===null ? got : narrowNull(got,path,nul)).filter(f=>!isMatchedCase(f.name)),
      {name:MATCHED_CASE, type:'object', bySwitch:true, children:[{name:'label',type:'string',children:[]},{name:'value',type:'string | null',children:[]},{name:'isDefault',type:'boolean',children:[]}]}],
    note:`${src.length ? `the output of ${src.map(c=>`"${c.from.name}"`).join(' or ')}, passed on` : 'the context it received'} + ${MATCHED_CASE}`
      +(branch.length ? ` · branch: ${branch.join(' or ')}` : '')+(unknown ? ` · fields of "${unknown.name}" are not known` : '')};
}
/** Filter: the filtered list + firstItem. Both have the item type of the input list, when it is known (`seen` stops at a ring of nodes).
 *  hideChildren: the scope panel lists the fields of an element under firstItem only, where the path is real. */
function filterOutput(q,seen){
  const src=seen.includes(q) ? null : sourceList(q,[...seen,q]), item=src?.item||'', children=src?.children||[], name=q.meta.outputVariable.trim()||'(outputVariable)';
  return {fields:[...(lc(name)===lc(FIRST_ITEM) ? [] : [{name, type:'array', item, children, hideChildren:true}]),
      {name:FIRST_ITEM, type:[...new Set([...(item||'item').split(' | '),'null'])].join(' | '), children}],
    note:`filtered list + ${FIRST_ITEM} (null when nothing matches)`};
}
/** Aggregate: the list of collected values + count. The element type is the type of valuePath in one item of the input list, when it is known
 *  (flatten: the element type of that field when it is a list). */
function aggregateOutput(q,seen){
  const m=q.meta, src=seen.includes(q) ? null : sourceList(q,[...seen,q]), a=aliasOf(m), t=plainPath(m.valuePath), name=m.outputVariable.trim()||'(outputVariable)';
  let type=src?.item||'', item='', children=src?.children||[];
  if(src && hasAlias(t,a) && t!==a){
    const rest=t.slice(a.length);
    if(!/^(\.[A-Za-z_$][\w$-]*)+$/.test(rest)) { type=''; children=[]; }      // an index or another form: the type is not worked out
    else { let fs=src.children, f=null;
      for(const nm of rest.slice(1).split('.')){ f=(fs||[]).find(x=>lc(x.name)===lc(nm)); if(!f) break; fs=f.children; }
      type=f ? f.type : ''; item=f ? f.item||'' : ''; children=f ? f.children||[] : []; }
  }
  const elem=m.flatten ? (type==='array' ? item : type && !type.split(' | ').includes('array') ? type : '') : type;
  return {fields:[...(lc(name)===lc(AGG_COUNT) ? [] : [{name, type:'array', item:elem, children, hideChildren:true}]),
      {name:AGG_COUNT, type:'integer', required:true, children:[]}],
    note:`${String(m.valuePath).trim()||'(valuePath)'} of every item of ${String(m.collectionPath).trim()||'(collectionPath)'}${m.skipEmpty ? ', empty values left out' : ''}${m.flatten ? ', lists flattened' : ''}${m.unique ? ', duplicates removed' : ''} + ${AGG_COUNT}`};
}
/** Join: the list of pairs {<leftAlias>, <rightAlias>} + count + the items of each list that found no partner.
 *  An item of a pair is null on the side that can miss: left for joinType right / full, right for left / full. */
function joinOutput(q,seen){
  const m=q.meta, la=joinAlias(m,'left'), ra=joinAlias(m,'right'), name=m.outputVariable.trim()||'(outputVariable)';
  const L=seen.includes(q) ? null : sourceList(q,[...seen,q],m.leftCollectionPath), R=seen.includes(q) ? null : sourceList(q,[...seen,q],m.rightCollectionPath);
  const t=(src,nullable)=>[...new Set([...(src?.item||'item').split(' | '), ...(nullable ? ['null'] : [])])].join(' | ');
  const jt=m.joinType, lNull=jt==='right'||jt==='full', rNull=jt==='left'||jt==='full';
  const pair=[{name:la, type:t(L,lNull), required:true, children:L?.children||[]}, ...(la===ra ? [] : [{name:ra, type:t(R,rNull), required:true, children:R?.children||[]}])];
  return {fields:[...(JOIN_RESERVED.some(r=>lc(r)===lc(name)) ? [] : [{name, type:'array', item:'object', children:pair, hideChildren:true}]),
      {name:JOIN_COUNT, type:'integer', required:true, children:[]},
      {name:JOIN_UNMATCHED_LEFT, type:'array', item:L?.item||'', children:L?.children||[], hideChildren:true},
      {name:JOIN_UNMATCHED_RIGHT, type:'array', item:R?.item||'', children:R?.children||[], hideChildren:true}],
    note:`${jt} join of ${String(m.leftCollectionPath).trim()||'(left list)'} and ${String(m.rightCollectionPath).trim()||'(right list)'} on ${m.keys.filter(k=>String(k.leftKey).trim()).map(k=>`${String(k.leftKey).trim()} = ${String(k.rightKey).trim()||'?'}`).join(' and ')||'(no key)'} — one { ${la}, ${ra} } per pair + ${JOIN_COUNT} + the items without a partner`};
}
/** Conditional Split: the same two keys as a Filter, holding only the items of the branch that leads to n. A branch without items is skipped, so firstItem always holds an item. */
function splitOutput(q,n,seen){
  const branch=state.edges.filter(e=>e.from===q.id && e.to===n.id).map(e=>edgeLabel(e)?.text).filter(Boolean);
  const o=filterOutput(q,seen), kinds=t=>t.split(' | ').filter(x=>x!=='null').join(' | ')||'item';
  return {fields:o.fields.map(f=>f.name===FIRST_ITEM ? {...f, type:kinds(f.type)} : f),
    note:`only the items of ${branch.length ? `branch: ${branch.join(' or ')}` : 'this branch'} + ${FIRST_ITEM} (a branch without items is skipped)`};
}
/** Merge: one field per branch, holding what the last node of that branch put out */
function mergeOutput(q,seen){
  const fields=q.meta.inputs.flatMap((x,i)=>{
    const e=inEdge(q,i), s=e && byId(e.from); if(!s || !x.alias.trim() || (edgeOff(e) && !nodeOff(q))) return [];      // a blocked branch is left out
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
    case 'ifelse': return ifOutput(q,n,seen);
    case 'fork'  : return forkOutput(q,n,seen);
    case 'agent' : if(!q.meta.outputSchemaOn) return {fields:[{name:'text', type:'string', children:[]}], note:'outputSchema is off — the answer is plain text'};
                   return {fields:fieldTree(q.meta.outputSchema.fields), note: q.meta.outputSchema.allowAdditionalFields ? 'outputSchema (extra fields allowed)' : 'outputSchema (closed)'};
    case 'setvar': return {fields:q.meta.mappings.filter(r=>r.targetField.trim()).map(r=>({name:r.targetField.trim(), type:r.source==='literal'?litType(r.literal):'from '+(r.sourcePath.trim()||'?'), children:[]})), note:'result of the mappings'};
    case 'filter': return filterOutput(q,seen);
    case 'split' : return splitOutput(q,n,seen);
    case 'aggregate': return aggregateOutput(q,seen);
    case 'join'  : return joinOutput(q,seen);
    case 'merge' : return mergeOutput(q,seen);
    case 'file'  : return {fields:[{name:FILE_OUT, type:'object', required:true, children:FILE_FIELDS}, {name:FILE_PAGES, type:'integer', required:true, children:[]}],
                           note:`the new file object + ${FILE_PAGES}, the number of pages it has`};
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
  for(const w of globalWritersAt(n).values()){      // every alias an earlier node writes with globalOutputs, with its writers (docs/global-outputs.md)
    if([...globals.keys()].some(k=>lc(k)===lc(w.name))) continue;
    const fs=w.writers.map(x=>ownField(x.node,x.sourcePath)), f=fs.every(Boolean) ? fs[0] : null;
    globals.set(w.name,{type: f ? [...new Set(fs.map(x=>x.type))].join(' | ') : '—', children: f && f.type!=='array' ? f.children||[] : [], maybe:!w.sure, from:writersNote(w)});
  }
  const preds=prevOf(n);
  return {globals:[...globals].map(([name,v])=>({name,...v})), ctx:preds.map(q=>({from:q, ...outputOf(q,n,seen)}))};
}
/** Variables node n can read, each once, for the autocomplete: varsAt + the nodes scope (nodeVars). */
function acVars(n){
  const seen=new Set();
  return [...varsAt(n), ...nodeVars(n)].filter(v=>{ const k=v.scope+'.'+v.path; return !seen.has(k) && seen.add(k); });
}
/** Variables node n can read: [{scope, path, type, item (element type of an array, when known), from}], once per node they can come from. Children of objects are listed as a.b; children of an array are not (they need an index). */
function varsAt(n,seen=[]){
  const info=scopeInfo(n,seen), st=state.nodes.find(x=>x.type==='start'), startTree=st ? fieldTree(st.meta.inputSchema.fields) : [];
  const flat=(fs,scope,from,pre='')=>fs.filter(f=>/^[A-Za-z_$]/.test(f.name)).flatMap(f=>[{scope,path:pre+f.name,type:f.type,item:f.item||'',from,children:f.children},
    ...(f.type==='array' ? [] : flat(f.children||[],scope,from,pre+f.name+'.'))]);
  const out=info.globals.flatMap(g=>flat([{...g,...(g.from==='Start input' ? startTree.find(f=>f.name===g.name) : {children:g.children||[]})}],'global',g.from));
  const prev=info.ctx.filter(c=>!inBody(n,c.from));      // the edge that closes a loop is not a source of the Loop node's own input
  prev.forEach(c=>out.push(...flat(c.fields,'context',`output of "${c.from.name}"`)));
  const unknown=prev.map(unknownIn).find(Boolean);
  if(unknown) out.push({scope:'context',path:'',type:'',from:`fields of "${unknown.name}" are not known — type the name`});
  return out;
}
/** The list that collectionPath leads to (path: another field holding a list path, e.g. the two lists of a Join): {item: element type or '', children: fields of one element}; null when it is not known to be a list */
function sourceList(n,seen=[],path=n.meta.collectionPath){
  const p=String(path??'').trim(), nm=/^(?:\$\.)?nodes\.([A-Za-z0-9_][\w-]*)\.(.+)$/i.exec(p);
  if(nm) return nodeListAt(n,nm[1],nm[2].split('.'),[...seen,n]);
  const m=/^(?:\$\.)?(global|input|context)\.(.+)$/i.exec(p); if(!m) return null;
  const scope=lc(m[1])==='context'?'context':'global', at=varsAt(n,seen).filter(v=>v.scope===scope), hits=at.filter(v=>v.path && lc(v.path)===lc(m[2]));
  if(!hits.length || !hits.every(v=>v.type==='array')) return null;
  const sure=at.every(v=>v.path) && hits.every(v=>v.item);           // a node with unknown fields may bring another kind of list
  return {item: sure ? [...new Set(hits.flatMap(v=>v.item.split(' | ')))].join(' | ') : '', children: mergeFields(hits.map(v=>v.children||[]))};
}
/** Filter / Conditional Split / Aggregate: the item itself (its alias) + its fields, when the list's schema is known. Join: side = left / right picks the list and its alias. */
function acItemFields(n,side){
  const join=n.type==='join' && (side==='left' || side==='right'), list=join ? sourceList(n,[],n.meta[side+'CollectionPath']) : sourceList(n), a=join ? joinAlias(n.meta,side) : aliasOf(n.meta);
  const flat=(fs,pre)=>fs.flatMap(f=>[{scope:'',path:pre+f.name,type:f.type,from:'field of each element'}, ...(f.type==='array' ? [] : flat(f.children||[],pre+f.name+'.'))]);
  return [{scope:'',path:a,type:list?.item||'',from:'the item itself'}, ...(list ? flat(list.children,a+'.') : [])];
}
/** Outline the nodes the clicked node reads from: blue = context source (previous node, and through a Switch or Merge the nodes before it), orange dashed = nodes that export globals */
function markScopes(n){
  els.forEach(el=>el.classList.remove('ctx-src','glob-src','node-src'));
  if(!n || n.type==='start' || n.type==='end') return;
  const prev=new Set(prevOf(n).map(q=>q.id));
  prev.forEach(id=>{ const q=byId(id); if(q.type==='switch' || isIf(q) || isFork(q) || hasInputs(q)) prevOf(q).forEach(p=>p.id!==n.id && prev.add(p.id)); });      // a Set also visits what is added on the way
  prev.forEach(id=>els.get(id)&&els.get(id).classList.add('ctx-src'));
  ancestorsOf(n).filter(a=>(a.meta.globalOutputs||[]).some(o=>o.name.trim()) && !prev.has(a.id)).forEach(a=>els.get(a.id)&&els.get(a.id).classList.add('glob-src'));
  refTexts(n).flatMap(nodeRefsIn).forEach(x=>{ const el=els.get(x.id); if(el && x.id!==n.id) el.classList.add('node-src'); });      // purple = read through nodes.<nodeId>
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
/* Each group (global / context / nodes) is folded to one line with a count; a click opens it. Which groups are open is kept in this browser only (not in the JSON). */
const SCOPE_OPEN_KEY='workflow-builder-scope-groups';
let scopeOpen={}; try{ scopeOpen=JSON.parse(localStorage.getItem(SCOPE_OPEN_KEY))||{}; }catch(e){}
function scpGroup(key,badge,color,desc,count,rows){
  const d=h('details',{class:'scp-grp','data-grp':key});
  d.open=!!scopeOpen[key];
  d.append(h('summary',{class:'scp-head',title:'Click to show or hide'},h('span',{class:'scp-badge',style:`background:${color}`},badge),h('span',{class:'scp-count'},String(count)),h('span',{class:'scp-desc'},desc)),...rows);
  d.addEventListener('toggle',()=>{ scopeOpen[key]=d.open; try{ localStorage.setItem(SCOPE_OPEN_KEY,JSON.stringify(scopeOpen)); }catch(e){} });
  return d;
}
function fillScopes(d,n){
  const info=scopeInfo(n), G='#b45309', C='#2563eb', mg=hasInputs(n);      // a Merge reads nothing itself: show its result, as the next node sees it
  if(mg) info.ctx=[{from:n, ...outputOf(n,null)}];
  const ctxRows=info.ctx.map(c=>treeRows(c.fields,'context.',0,C)), ctxCount=ctxRows.reduce((a,r)=>a+r.length,0);
  d.append(h('summary',{},mg ? 'Data scopes — what the next node can read' : 'Data scopes — what this node can read'),
    h('small',{class:'note'},'UI help only — not in the JSON. Click a group to open it, a row to copy its path.'),
    scpGroup('global','global',G,'shared for the whole run · input.x = global.x',info.globals.length,
      info.globals.length ? info.globals.map(g=>scpRow('global.'+g.name,g.type,g.from,G)) : [h('small',{class:'note'},'No global variable here yet.')]),
    scpGroup('context','context',C,mg ? 'output of this Merge' : info.ctx.length>1 ? `output of the previous node (${info.ctx.length} nodes lead here — it depends on which one ran)` : 'output of the previous node',ctxCount,
      info.ctx.length ? info.ctx.flatMap((c,i)=>[
          h('div',{class:'note',style:'margin:4px 0 2px'},h('b',{},c.from.name),` · ${TYPES[c.from.type].label} — ${c.note}`),
          ...ctxRows[i]])
        : [h('small',{class:'note'},'No node leads here yet, so the context is empty.')]),
    nodeScopeRows(n));
}
/** globalOutputs editor: copies values of this node's output into global, under an alias, for every node after it (docs/global-outputs.md) */
function globalOutputsSec(n,open){
  const m=n.meta, inLoop=loopOf(n);
  return sec(`globalOutputs — write to global${m.globalOutputs.length ? ` (${m.globalOutputs.length})` : ''}`,[
    h('div',{class:'grid2',style:'font-size:11px;color:var(--muted,#666);margin-bottom:2px'},h('span',{},'alias → global.<alias>'),h('span',{},'path in this node\'s output')),
    listEditor(m.globalOutputs,[{key:'name',ph:'caseId'},{key:'sourcePath',ph:'data.caseId',ac:'own'}],()=>({name:'',sourcePath:''}),'Add global'),
    inLoop ? h('small',{class:'note err'},`⚠ This node is inside the body of Loop "${inLoop.name}": globalOutputs is not allowed there. Write the value after the loop.`) : null,
    h('small',{class:'note'},'Every node that comes after this one on the canvas (a path of edges leads from here to it, also through a Merge) can read the value as global.<alias>; type global. for suggestions. A node on another branch cannot. The path is read in THIS node\'s output, without context. (e.g. data.caseId). A later write of the same alias replaces the value. Alias: letters, digits, _ ; not executionId, a Start input field or input….')],open);
}
