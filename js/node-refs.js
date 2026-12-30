/* ===================== Node references: read the output of any earlier node by its nodeId ===================== *
 *  nodes.<nodeId>.<field>        in every field that takes a variable path (collectionPath, expressionPath, sourcePath, promptPaths, …)
 *  {{nodes:<nodeId>.<field>}}    in placeholders (HTTP url, headers, body); {{nodes.<nodeId>.<field>}} works too
 * The output of a node is what it hands to the next node as context (outputOf), kept for the whole run under its nodeId.
 * Only nodes that run before the reading node can be read (a path leads from them to it, not counting the edge that closes a Loop).
 * Spec for the backend: docs/node-references.md. context and global are unchanged. */
const NODES='nodes';
const NODE_ID_RE=/^[A-Za-z0-9_][\w-]*$/;        // a nodeId that a reference can hold: letters without accents, digits, _ and -
/** path form (nodes.id.a.b, $.nodes.id.a) and placeholder form ({{nodes:id.a}}, {{nodes.id.a}}): 1 = head, 2 = nodeId, 3 = .a.b */
const NODE_REF_RE=/((?<![\w.$:-])(?:\$\.)?nodes\.|\{\{\s*nodes\s*[:.]\s*)([A-Za-z0-9_][\w-]*)((?:\.[A-Za-z_$][\w$-]*)*)/g;
/** node references in a text: [{id, path:[names], at, m, head}] */
function nodeRefsIn(text){
  const out=[];
  String(text??'').replace(NODE_REF_RE,(m,head,id,rest,at)=>{ out.push({id, path:rest ? rest.slice(1).split('.') : [], at, m, head}); return m; });
  return out;
}
/** Nodes that run before r, nearest first: a path leads from them to r (the edge that closes a Loop does not count). r itself is not in the list. */
function upstreamOf(r){
  const seen=new Set([r.id]), order=[], q=[r.id], use=liveFor(r);      // a node after a blocked edge is not there for the others
  while(q.length){ const c=q.shift(); for(const e of state.edges) if(e.to===c && !isReturn(e) && use(e) && !seen.has(e.from)){ seen.add(e.from); order.push(e.from); q.push(e.from); } }
  return order.map(byId).filter(Boolean);
}
/** Does q run in every run in which r runs? (every path from Start to r passes q). No → nodes.<q> can be null at r. */
function alwaysBefore(q,r){
  const st=state.nodes.find(x=>x.type==='start'); if(!st || st===q) return true;
  const seen=new Set([st.id]), stack=[st.id], use=liveFor(r);
  while(stack.length){ const c=stack.pop(); if(c===r.id) return false;
    for(const e of state.edges) if(e.from===c && !isReturn(e) && use(e) && e.to!==q.id && !seen.has(e.to)){ seen.add(e.to); stack.push(e.to); } }
  return true;
}
/** Output of the Start node: the trigger input (inputSchema fields + inputDefaults keys) */
function startOutput(q){
  const tree=fieldTree(q.meta.inputSchema.fields), names=new Set(tree.map(f=>f.name));
  const extra=q.meta.inputDefaults.map(r=>r.key.trim()).filter(k=>k && !names.has(k)).map(k=>({name:k, type:'default', children:[]}));
  return {fields:[...tree,...extra], unknown:null, note:'the trigger input (inputSchema / inputDefaults) — the same values as global.<name>'};
}
/** Edges out of q that lead to r (directly or later on), without the edge that closes a Loop */
function edgesToward(q,r){
  const up=new Set(upstreamOf(r).map(x=>x.id));
  return state.edges.filter(e=>e.from===q.id && !isReturn(e) && (e.to===r.id || up.has(e.to)));
}
/** What nodes.<q.id> holds when node r reads it: {fields, note, unknown, branches (Conditional Split: how many of its outputs lead to r)} */
function nodeOutputFor(q,r,seen=[]){
  if(q.type==='start') return startOutput(q);
  if(q.type==='loop') return outputOf(q,r,seen);      // inside the body: the current iteration; after the loop: results
  const outs=edgesToward(q,r);
  if(!outs.length) return {...outputOf(q,r,seen), branches:0};
  const os=[...new Set(outs.map(e=>e.to))].map(t=>({from:q, ...outputOf(q,byId(t),seen)}));
  return {fields:mergeFields(os.map(o=>o.fields)), note:os[0].note, unknown:os.map(unknownIn).find(Boolean)||null,
    branches:new Set(outs.map(e=>e.port??'')).size};
}
/** Keys of nodes.<q.id> as r sees them: {keys, closed} (closed = a key outside the list cannot exist) */
function nodeKeysFor(q,r){
  if(q.type==='start') return {keys:startFieldNames(), closed:false};
  if(q.type==='loop') return outKeys(q,r);
  const ts=[...new Set(edgesToward(q,r).map(e=>e.to))].map(byId);
  if(!ts.length) return {keys:[], closed:false};
  const ks=ts.map(t=>outKeys(q,t));
  return {keys:[...new Set(ks.flatMap(k=>k.keys))], closed:ks.every(k=>k.closed)};
}
/** Problems of the node references in node r: [message] */
function nodeRefIssues(r){
  const out=[], said=new Set(), up=new Set(upstreamOf(r).map(x=>x.id));
  for(const x of refTexts(r).flatMap(nodeRefsIn)){
    const key=x.id+'.'+lc(x.path[0]??''); if(said.has(key)) continue; said.add(key);
    const q=byId(x.id), ref=`${NODES}.${x.id}${x.path.length ? '.'+x.path.join('.') : ''}`;
    if(!q){ const like=state.nodes.find(n=>lc(n.id)===lc(x.id)); out.push(`reads ${ref}, but no node has nodeId "${x.id}"`+(like ? ` — did you mean "${like.id}"? (nodeId is case-sensitive)` : '')); continue; }
    if(q===r){ out.push(`reads its own output (${ref}) — a node can only read nodes that run before it`); continue; }
    if(nodeOff(q) && !nodeOff(r)){ out.push(`reads ${ref}, but "${q.name}" is after a blocked edge — it is left out of the exported JSON, so this reference points to a node that does not exist there`); continue; }
    if(!up.has(q.id)){
      const l=loopOf(q);
      out.push(l && loopOf(r)!==l ? `reads ${ref}, but "${q.name}" is inside the body of Loop "${l.name}" — read it only inside that body; after the loop read ${NODES}.${l.id}.results`
        : `reads ${ref}, but "${q.name}" does not run before this node (no path leads from it to here)`);
      continue;
    }
    const gm=x.path.length && goneInput(q,x.path[0]);      // a branch of a Merge that is left out of the export
    if(gm){ out.push(goneMsg(`${NODES}.${x.id}.${x.path[0]}`,gm)); continue; }
    if(q.type==='split' && nodeOutputFor(q,r).branches>1)
      out.push(`reads ${ref}, but more than one branch of Conditional Split "${q.name}" leads here, so it is not clear which branch is meant — read the branches through a Merge (context.<branch name>)`);
    const k=nodeKeysFor(q,r);
    if(x.path.length && k.closed && !k.keys.some(n=>lc(n)===lc(x.path[0])))
      out.push(`reads ${ref}, but "${x.path[0]}" is not in the output of "${q.name}" (${k.keys.join(', ')||'no fields'})`);
  }
  return out;
}
/** Suggestions for the nodes scope at r: one entry per earlier node (node:true, inserts nodes.<id>.) + the fields of its output (nodes.<id>.a, nodes.<id>.a.b) */
function nodeVars(r){
  const out=[];
  for(const q of upstreamOf(r)){
    if(q.type==='end') continue;
    const o=nodeOutputFor(q,r), skip=!alwaysBefore(q,r), unknown=unknownIn({from:q,...o});
    out.push({scope:NODES, path:q.id, node:true, more:true, type:TYPES[q.type].label, from:`"${q.name}"${skip ? ' · null when it did not run' : ''}`});
    const flat=(fs,pre)=>fs.filter(f=>/^[A-Za-z_$]/.test(f.name)).flatMap(f=>[{scope:NODES, path:pre+f.name, type:f.type, item:f.item||'', from:`output of "${q.name}"`, children:f.children},
      ...(f.type==='array' ? [] : flat(f.children||[],pre+f.name+'.'))]);
    out.push(...flat(o.fields,q.id+'.'));
    if(unknown || !o.fields.length) out.push({scope:NODES, path:q.id+'.', more:true, type:'', from:`fields of "${q.name}" are not known — type the name`});
  }
  return out;
}
/** The list that nodes.<id>.<path> leads to, for sourceList: {item, children} or null */
function nodeListAt(n,id,path,seen){
  const q=byId(id); if(!q || q===n || !upstreamOf(n).includes(q)) return null;
  let fs=nodeOutputFor(q,n,seen).fields, f=null;
  for(const name of path){ f=(fs||[]).find(x=>lc(x.name)===lc(name)); if(!f) return null; fs=f.children; }
  return f && f.type==='array' ? {item:f.item||'', children:f.children||[]} : null;
}
/** Rename nodeId old → new in every reference of the workflow. Returns the number of texts that changed. */
function renameNodeRefs(oldId,newId){
  let changed=0;
  for(const n of state.nodes) for(const [o,k] of refSlots(n)){
    const t=o[k]; if(typeof t!=='string') continue;
    const u=t.replace(NODE_REF_RE,(m,head,id,rest)=>id===oldId ? head+newId+rest : m);
    if(u!==t){ o[k]=u; changed++; }
  }
  for(const n of state.nodes) if(Array.isArray(n.ctxFrom)) n.ctxFrom=n.ctxFrom.map(x=>x===oldId?newId:x);      // where the context came from (js/ctx-follow.js)
  return changed;
}
/** Data scopes panel: the nodes group (each earlier node, folded, with the fields of its output) */
function nodeScopeRows(n){
  const P='#7c3aed', ups=upstreamOf(n).filter(q=>q.type!=='end');
  return scpGroup('nodes',NODES,P,'output of any node that runs before this one · nodes.<nodeId>.<field>',ups.length,
    ups.length ? ups.map(q=>{
      const o=nodeOutputFor(q,n), skip=!alwaysBefore(q,n), d=h('details',{class:'scp-node'});
      d.append(h('summary',{},h('code',{},`${NODES}.${q.id}`),h('small',{},` ${q.name} · ${TYPES[q.type].label}${skip ? ' · null when it did not run' : ''}`)),
        h('div',{class:'note',style:'margin:2px 0'},o.note),
        ...treeRows(o.fields,`${NODES}.${q.id}.`,1,P));
      return d;
    }) : [h('small',{class:'note'},'No node runs before this one yet.')]);
}

/* ---------- Back from `previous` ----------
 * For a few minutes on 22 Dec 2026 a Switch put out { previous, matchedCase } and paths after a Switch were rewritten to context.previous.x on open and import.
 * That format was dropped the same evening: a Switch passes on what it received + matchedCase again. Workflows saved in that format carry state.switchPrevious;
 * on open their paths go back: context.previous.x right after a Switch → context.x (once per Switch in a row, also through a Merge branch). */
const PREV_FMT='switchPrevious', PREVIOUS_KEY='previous';
/** nodes with an edge into n, without the edge that closes a loop (each node once) */
const realPrevOf=n=>[...new Set(state.edges.filter(e=>e.to===n.id && !isReturn(e)).map(e=>e.from))].map(byId).filter(Boolean);
/** How many Switches in a row hand their output to n: 0 = none; null = not one way */
function switchDepth(n,seen=new Set()){
  const ps=realPrevOf(n);
  if(!ps.some(q=>q.type==='switch')) return 0;
  if(ps.length!==1 || seen.has(ps[0].id)) return null;
  seen.add(ps[0].id);
  const d=switchDepth(ps[0],seen);
  return d===null ? null : d+1;
}
const CTX_PREV_RE=/((?<![\w.$:])(?:\$\.)?context\.|\{\{\s*context\s*[:.]\s*)((?:[A-Za-z_][\w-]*\.)?)((?:previous\.)+)/g;
/** The text with up to k "previous." taken out right after context. (or after context.<under>.) */
function shallowRefs(t,k,under){
  return String(t).replace(CTX_PREV_RE,(m,head,mid,prevs)=>{
    if(!under && lc(mid)==='previous.'){ prevs=mid+prevs; mid=''; }      // the optional branch name took the first previous.
    if(lc(mid.slice(0,-1))!==lc(under)) return m;
    const keep=Math.max(0,prevs.split('.').filter(Boolean).length-k);
    return head+mid+'previous.'.repeat(keep);
  });
}
/** Rewrite context.previous.x after a Switch back to context.x. sure: the workflow was saved in the previous format (localStorage mark);
 *  otherwise (import) only when no node of the workflow puts out a field named previous itself. Returns the number of texts that changed. */
function previousPathsBack(sure){
  if(!sure && state.nodes.some(q=>!hasCases(q) && !hasInputs(q) && q.type!=='start' && outputOf(q,null).fields.some(f=>lc(f.name)===PREVIOUS_KEY))) return 0;
  let changed=0;
  for(const n of state.nodes){
    const slots=refSlots(n).filter(([o,k])=>typeof o[k]==='string'); if(!slots.length) continue;
    const jobs=[], d=switchDepth(n); if(d) jobs.push([d,'']);
    const ps=realPrevOf(n);
    if(ps.length===1 && hasInputs(ps[0])) ps[0].meta.inputs.forEach((x,i)=>{
      const e=inEdge(ps[0],i), s=e && byId(e.from), a=x.alias.trim(), d2=s && s.type==='switch' && a ? switchDepth(s) : null;
      if(d2!==null) jobs.push([d2+1,a]);
    });
    for(const [k,under] of jobs) for(const [o,key] of slots){ const t=o[key], u=shallowRefs(t,k,under); if(u!==t){ o[key]=u; changed++; } }
  }
  return changed;
}
const backNote=k=>`${k} path${k>1?'s':''} after a Switch went back from context.previous.… to context.… — a Switch passes on what it received again (docs/data-scopes.md)`;
