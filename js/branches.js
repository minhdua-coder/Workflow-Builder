/* ===================== Disabled branches (for debugging) =====================
 * One output of a Switch / Conditional Split (a case, or the fixed "default" output) can be switched off.
 * It is kept in the workflow saved in this browser (case.off = true, meta.defaultOff = true), drawn grey on the canvas,
 * and left out of the exported JSON as if it had never been made. Nothing new reaches the backend (docs/disabled-branches.md).
 *
 * The branch of an output = the nodes that can only be reached through it: every node downstream of its edge that
 * does not run any more once all switched-off outputs are taken away, i.e. that is no longer reachable from Start.
 * It stops where paths join again: a node that an enabled path also reaches (a Merge, a shared End, the Loop around it) stays.
 *
 * Any edge can also be blocked from there on ("Block from here", e.blocked = true, saved state only, drawn as a barrier
 * bar across the edge): the edge and every node that can then no longer be reached from Start are left out the same way.
 * A block on an edge that leaves a case / default output takes that output out like ⊘ and locks its ⊘ button. */

/** Is output p (a case index or 'default') of node n switched off with its ⊘ button? */
const caseFlag=(n,p)=>hasCases(n) && (p==='default' ? !!n.meta.defaultOff : Number.isInteger(p) && !!n.meta.cases[p]?.off);
/** Is the edge that leaves output p of node n blocked? Then the ⊘ button of that output is locked until the block is removed. */
const caseBlocked=(n,p)=>hasCases(n) && state.edges.some(e=>e.from===n.id && e.port===p && e.blocked);
/** Is output p of node n off (⊘ or blocked)? An off output is left out of the export with its branch. */
const caseOff=(n,p)=>caseFlag(n,p) || caseBlocked(n,p);
const anyCaseOff=()=>state.nodes.some(n=>hasCases(n) && (n.meta.defaultOff || n.meta.cases.some(c=>c && c.off)));
/** Does the edge leave a case or the default output of a Switch / Conditional Split? */
const isCaseEdge=e=>!!e && hasCases(byId(e.from)) && (e.port==='default' || Number.isInteger(e.port));
/** Does the flow stop at this edge (blocked from here, or the case output it leaves is switched off)? */
const edgeStops=e=>!!e && (!!e.blocked || (isCaseEdge(e) && caseFlag(byId(e.from),e.port)));
const anyStop=()=>anyCaseOff() || state.edges.some(e=>e.blocked);
const NO_OFF={nodes:new Set(), edges:new Set(), any:false};
let offMemo={sig:null, val:NO_OFF};
/** What is switched off right now: {nodes: Set of nodeIds, edges: Set of edgeIds, any} */
function offParts(){
  if(!anyStop()) return NO_OFF;
  const sig=JSON.stringify([state.edges.map(e=>[e.id,e.from,e.to,e.port,!!e.blocked]), state.nodes.map(n=>hasCases(n) ? [n.id,!!n.meta.defaultOff,n.meta.cases.map(c=>!!c?.off)] : n.id)]);
  if(offMemo.sig===sig) return offMemo.val;
  const cut=edgeStops;
  const live=new Set(), st=state.nodes.find(n=>n.type==='start');
  if(st){ live.add(st.id); const q=[st.id]; while(q.length){ const c=q.shift(); for(const e of state.edges) if(e.from===c && !cut(e) && !live.has(e.to)){ live.add(e.to); q.push(e.to); } } }
  const nodes=new Set(), q=state.edges.filter(cut).map(e=>e.to);
  while(q.length){ const c=q.shift(); if(live.has(c) || nodes.has(c) || !byId(c)) continue; nodes.add(c); for(const e of state.edges) if(e.from===c) q.push(e.to); }
  const edges=new Set(state.edges.filter(e=>cut(e) || nodes.has(e.from) || nodes.has(e.to)).map(e=>e.id));
  offMemo={sig, val:{nodes, edges, any:true}};
  return offMemo.val;
}
const nodeOff=n=>!!n && offParts().nodes.has(n.id);
const edgeOff=e=>!!e && offParts().edges.has(e.id);

/** Switch output p of node n on or off (undo / redo take it like any other change). */
function setCaseOff(n,p,off){
  if(!hasCases(n)) return;
  if(caseBlocked(n,p)) return toast(`${outName(n,p)} is blocked on its edge — unblock it first; the ⊘ button comes back then`,'err');
  if(p==='default'){ if(off) n.meta.defaultOff=true; else delete n.meta.defaultOff; }
  else { const c=n.meta.cases[p]; if(!c) return; if(off) c.off=true; else delete c.off; }
  renderEdges(); save();
  const k=offParts().nodes.size;
  toast(off ? `Branch disabled${k ? ` (${k} node${k>1?'s':''} greyed)` : ''} — left out of the exported JSON` : 'Branch enabled again','ok');
}
/** Block the flow from this edge on, or unblock it. On a case / default edge of a Switch / Conditional Split the block takes that
 *  output out of the export like ⊘ does, and locks its ⊘ button until it is unblocked; then the output is as it was. */
function setEdgeBlocked(e,on){
  if(!e) return;
  if(on) e.blocked=true; else delete e.blocked;
  renderEdges(); save();
  const k=offParts().nodes.size;
  toast(on ? `Blocked from here${k ? ` — ${k} node${k>1?'s':''} after it greyed` : ''}: the edge${k ? ' and everything after it' : ''} is left out of the exported JSON` : 'Unblocked — runs again','ok');
}
/** Name of output p for messages: Case 2 "VIP" / default */
const outName=(n,p)=>isIf(n) ? (p==='default' ? 'the false output' : `the true output${String(n.meta.cases[0]?.label??'').trim() ? ` "${n.meta.cases[0].label.trim()}"` : ''}`) : p==='default' ? 'default' : `Case ${p+1}${String(n.meta.cases[p]?.label??'').trim() ? ` "${n.meta.cases[p].label.trim()}"` : ''}`;

/** Grey the switched-off nodes on the canvas (edges and dots are drawn by renderEdges / syncSwitch). */
function paintOff(){
  const off=offParts().nodes;
  els.forEach((el,id)=>el.classList.toggle('off', off.has(id)));
}

/** Count for Validate and the Export dialog: outs = switched-off outputs + blocked edges (those not already inside a part that is off), nodes = nodes they take out. */
function offSummary(){
  let outs=0;
  for(const n of state.nodes) if(hasCases(n) && !nodeOff(n)) outs+=['default',...n.meta.cases.keys()].filter(p=>caseFlag(n,p) && !caseBlocked(n,p)).length;
  for(const e of state.edges) if(e.blocked && !nodeOff(byId(e.from))) outs++;
  return {outs, nodes:offParts().nodes.size};
}
/** Text for messages: "2 branches blocked / disabled (5 nodes)" */
const offText=off=>`${off.outs} branch${off.outs>1?'es':''} blocked / disabled${off.nodes ? ` (${off.nodes} node${off.nodes>1?'s':''})` : ''}`;
/** Nodes where the flow now stops on purpose: the live source of a blocked edge. Validate takes them as an end of the path. */
const blockStops=()=>{ const off=offParts(); return off.any ? [...new Set(state.edges.filter(e=>edgeStops(e) && !off.nodes.has(e.from)).map(e=>e.from))] : []; };

/** The workflow as exported: blocked edges, switched-off outputs, the edges and nodes of their branches removed, later case / input numbers moved up.
 *  Returns {nodes, edges (state edges kept), src(e) → new SourceHandle, tgt(e) → new TargetHandle} — null when nothing is switched off. */
function exportCut(){
  const off=offParts(); if(!off.any) return null;
  const keepEdges=state.edges.filter(e=>!off.edges.has(e.id));
  const caseMap=new Map(), inMap=new Map();      // nodeId → old index → new index
  const nodes=state.nodes.filter(n=>!off.nodes.has(n.id)).map(n=>{
    const c=JSON.parse(JSON.stringify(n));
    if(hasCases(n) && !isIf(n)){      // If/Else keeps its branch: its keys still name the edges (js/node-ifelse.js)
      const m=new Map(); let j=0; n.meta.cases.forEach((x,i)=>{ if(!caseOff(n,i)) m.set(i,j++); });
      caseMap.set(n.id,m); c.meta.cases=n.meta.cases.filter((x,i)=>!caseOff(n,i));
    }
    if(hasInputs(n)){
      const gone=new Set(state.edges.filter(e=>e.to===n.id && off.edges.has(e.id) && Number.isInteger(e.inPort)).map(e=>e.inPort));
      const m=new Map(); let j=0; n.meta.inputs.forEach((x,i)=>{ if(!gone.has(i)) m.set(i,j++); });
      inMap.set(n.id,m); c.meta.inputs=n.meta.inputs.filter((x,i)=>!gone.has(i));
    }
    if(n.type==='loop') c.meta.bodyNodeIds=n.meta.bodyNodeIds.filter(b=>!off.nodes.has(b));
    return c;
  });
  return {nodes, edges:keepEdges, dropped:off.nodes,
    src:(e,h)=>{ const m=caseMap.get(e.from); return m && /^output-\d+$/.test(h||'') ? 'output-'+m.get(e.port) : h; },
    tgt:(e,h)=>{ const m=inMap.get(e.to); return m && /^input-\d+$/.test(h||'') ? 'input-'+m.get(e.inPort) : h; }};
}
