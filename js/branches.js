/* ===================== Blocked edges ("Block from here", for debugging) =====================
 * Any edge can be blocked from there on (e.blocked = true, saved state only, drawn as a barrier bar across the edge):
 * the edge and every node that can then no longer be reached from Start are greyed and left out of the exported JSON
 * as if they had never been made. Nothing new reaches the backend (docs/disabled-branches.md).
 *
 * What a block cuts off = the nodes that can only be reached through blocked edges: every node downstream that does not
 * run any more once all blocked edges are taken away, i.e. that is no longer reachable from Start.
 * It stops where paths join again: a node that a path without a block also reaches (a Merge, a shared End, the Loop around it) stays.
 *
 * A block on an edge that leaves a case / default output of a Switch / Conditional Split (or true / false of an If/Else)
 * takes that whole output out of the export (the case is removed, later cases move up).
 * Until 29 Dec 2026 an output could also be switched off with "Disable branch" (case.off, meta.defaultOff). That is gone:
 * offFlagsToBlocks turns such flags into blocks on the output's edges when a workflow is loaded (same effect). */

/** Is the edge that leaves output p (a case index or 'default') of node n blocked? */
const caseBlocked=(n,p)=>hasCases(n) && state.edges.some(e=>e.from===n.id && e.port===p && e.blocked);
/** Is output p of node n off? An off output is left out of the export with its branch. */
const caseOff=caseBlocked;
/** Does the edge leave a case or the default output of a Switch / Conditional Split? */
const isCaseEdge=e=>!!e && hasCases(byId(e.from)) && (e.port==='default' || Number.isInteger(e.port));
/** Does the flow stop at this edge (blocked from here)? */
const edgeStops=e=>!!e && !!e.blocked;
const anyStop=()=>state.edges.some(e=>e.blocked);
const NO_OFF={nodes:new Set(), edges:new Set(), any:false};
let offMemo={sig:null, val:NO_OFF};
/** What is cut off right now: {nodes: Set of nodeIds, edges: Set of edgeIds, any} */
function offParts(){
  if(!anyStop()) return NO_OFF;
  const sig=JSON.stringify([state.edges.map(e=>[e.id,e.from,e.to,e.port,!!e.blocked]), state.nodes.map(n=>n.id)]);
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
/** Merge input i in the export? Only when an edge ends at its dot and that edge is not blocked / cut off.
 *  A blocked or unconnected input counts as no branch at all: it is left out of metadata.inputs and later inputs move up (docs/node-merge.md).
 *  Inside a part that is off everything stays (the whole node is left out anyway). */
const inputLive=(n,i)=>{ const e=inEdge(n,i); return !!e && (nodeOff(n) || !edgeOff(e)); };
/** Why Merge input i is left out of the export: 'blocked', 'unconnected', or '' when it is exported */
const inputGone=(n,i)=>inputLive(n,i) ? '' : inEdge(n,i) ? 'blocked' : 'unconnected';

/** Block the flow from this edge on, or unblock it (undo / redo take it like any other change). */
function setEdgeBlocked(e,on){
  if(!e) return;
  if(on) e.blocked=true; else delete e.blocked;
  renderEdges(); save();
  const k=offParts().nodes.size;
  toast(on ? `Blocked from here${k ? ` — ${k} node${k>1?'s':''} after it greyed` : ''}: the edge${k ? ' and everything after it' : ''} is left out of the exported JSON` : 'Unblocked — runs again','ok');
}
/** Block or unblock output p of node n: every edge that leaves it (the shortcut in the Switch / Conditional Split / If/Else panel). */
function setOutputBlocked(n,p,on){
  const es=state.edges.filter(e=>e.from===n.id && e.port===p); if(!es.length) return;
  for(const e of es) if(on) e.blocked=true; else delete e.blocked;
  renderEdges(); save();
  const k=offParts().nodes.size;
  toast(on ? `${outName(n,p)} blocked${k ? ` — ${k} node${k>1?'s':''} greyed` : ''}: left out of the exported JSON` : `${outName(n,p)} unblocked — runs again`,'ok');
}
/** Saved before 29 Dec 2026: "Disable branch" flags (case.off, meta.defaultOff) become blocks on the edges of that output,
 *  which leave the same part out of the export. A switched-off output with no edge only loses its flag. Returns how many outputs were turned. */
function offFlagsToBlocks(nodes,edges){
  let k=0;
  for(const n of nodes||[]){
    const m=n && n.meta; if(!m) continue;
    const outs=[];
    if(m.defaultOff){ outs.push('default'); delete m.defaultOff; }
    if(Array.isArray(m.cases)) m.cases.forEach((c,i)=>{ if(c && c.off){ outs.push(i); delete c.off; } });
    for(const p of outs){ const es=(edges||[]).filter(e=>e.from===n.id && e.port===p); es.forEach(e=>{ e.blocked=true; }); if(es.length) k++; }
  }
  return k;
}
/** Name of output p for messages: Case 2 "VIP" / default */
const outName=(n,p)=>isFork(n) ? forkName(n,p) : isIf(n) ? (p==='default' ? 'the false output' : `the true output${String(n.meta.cases[0]?.label??'').trim() ? ` "${n.meta.cases[0].label.trim()}"` : ''}`) : p==='default' ? 'default' : `Case ${p+1}${String(n.meta.cases[p]?.label??'').trim() ? ` "${n.meta.cases[p].label.trim()}"` : ''}`;

/** Grey the switched-off nodes on the canvas (edges and dots are drawn by renderEdges / syncSwitch). */
function paintOff(){
  const off=offParts().nodes;
  els.forEach((el,id)=>el.classList.toggle('off', off.has(id)));
}

/** Count for Validate and the Export dialog: outs = blocked edges (those not already inside a part that is off), nodes = nodes they take out. */
function offSummary(){
  let outs=0;
  for(const e of state.edges) if(e.blocked && !nodeOff(byId(e.from))) outs++;
  return {outs, nodes:offParts().nodes.size};
}
/** Text for messages: "2 edges blocked (5 nodes)" */
const offText=off=>`${off.outs} edge${off.outs>1?'s':''} blocked${off.nodes ? ` (${off.nodes} node${off.nodes>1?'s':''})` : ''}`;
/** Nodes where the flow now stops on purpose: the live source of a blocked edge. Validate takes them as an end of the path. */
const blockStops=()=>{ const off=offParts(); return off.any ? [...new Set(state.edges.filter(e=>edgeStops(e) && !off.nodes.has(e.from)).map(e=>e.from))] : []; };

/** The workflow as exported: blocked edges (a blocked case / default output), the edges and nodes of their branches removed,
 *  Merge inputs that are blocked or have no edge removed, later case / input numbers moved up.
 *  Returns {nodes, edges (state edges kept), src(e) → new SourceHandle, tgt(e) → new TargetHandle} — null when nothing is left out. */
function exportCut(){
  const off=offParts();
  if(!off.any && !state.nodes.some(n=>hasInputs(n) && n.meta.inputs.some((x,i)=>!inputLive(n,i)))) return null;
  const keepEdges=state.edges.filter(e=>!off.edges.has(e.id));
  const caseMap=new Map(), inMap=new Map();      // nodeId → old index → new index
  const nodes=state.nodes.filter(n=>!off.nodes.has(n.id)).map(n=>{
    const c=JSON.parse(JSON.stringify(n));
    if(hasCases(n) && !isIf(n)){      // If/Else keeps its branch: its keys still name the edges (js/node-ifelse.js)
      const m=new Map(); let j=0; n.meta.cases.forEach((x,i)=>{ if(!caseOff(n,i)) m.set(i,j++); });
      caseMap.set(n.id,m); c.meta.cases=n.meta.cases.filter((x,i)=>!caseOff(n,i));
    }
    if(hasInputs(n)){
      const m=new Map(); let j=0; n.meta.inputs.forEach((x,i)=>{ if(inputLive(n,i)) m.set(i,j++); });      // blocked or unconnected = no branch
      inMap.set(n.id,m); c.meta.inputs=n.meta.inputs.filter((x,i)=>inputLive(n,i));
    }
    if(n.type==='loop') c.meta.bodyNodeIds=n.meta.bodyNodeIds.filter(b=>!off.nodes.has(b));
    return c;
  });
  return {nodes, edges:keepEdges, dropped:off.nodes,
    src:(e,h)=>{ const m=caseMap.get(e.from); return m && /^output-\d+$/.test(h||'') ? 'output-'+m.get(e.port) : h; },
    tgt:(e,h)=>{ const m=inMap.get(e.to); return m && /^input-\d+$/.test(h||'') ? 'input-'+m.get(e.inPort) : h; }};
}
