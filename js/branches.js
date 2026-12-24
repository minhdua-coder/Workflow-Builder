/* ===================== Disabled branches (for debugging) =====================
 * One output of a Switch / Conditional Split (a case, or the fixed "default" output) can be switched off.
 * It is kept in the workflow saved in this browser (case.off = true, meta.defaultOff = true), drawn grey on the canvas,
 * and left out of the exported JSON as if it had never been made. Nothing new reaches the backend (docs/disabled-branches.md).
 *
 * The branch of an output = the nodes that can only be reached through it: every node downstream of its edge that
 * does not run any more once all switched-off outputs are taken away, i.e. that is no longer reachable from Start.
 * It stops where paths join again: a node that an enabled path also reaches (a Merge, a shared End, the Loop around it) stays. */

/** Is output p (a case index or 'default') of node n switched off? */
const caseOff=(n,p)=>hasCases(n) && (p==='default' ? !!n.meta.defaultOff : Number.isInteger(p) && !!n.meta.cases[p]?.off);
const anyCaseOff=()=>state.nodes.some(n=>hasCases(n) && (n.meta.defaultOff || n.meta.cases.some(c=>c && c.off)));
const NO_OFF={nodes:new Set(), edges:new Set(), any:false};
let offMemo={sig:null, val:NO_OFF};
/** What is switched off right now: {nodes: Set of nodeIds, edges: Set of edgeIds, any} */
function offParts(){
  if(!anyCaseOff()) return NO_OFF;
  const sig=JSON.stringify([state.edges.map(e=>[e.id,e.from,e.to,e.port]), state.nodes.map(n=>hasCases(n) ? [n.id,!!n.meta.defaultOff,n.meta.cases.map(c=>!!c?.off)] : n.id)]);
  if(offMemo.sig===sig) return offMemo.val;
  const cut=e=>caseOff(byId(e.from),e.port);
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
  if(p==='default'){ if(off) n.meta.defaultOff=true; else delete n.meta.defaultOff; }
  else { const c=n.meta.cases[p]; if(!c) return; if(off) c.off=true; else delete c.off; }
  renderEdges(); save();
  const k=offParts().nodes.size;
  toast(off ? `Branch disabled${k ? ` (${k} node${k>1?'s':''} greyed)` : ''} — left out of the exported JSON` : 'Branch enabled again','ok');
}
/** Name of output p for messages: Case 2 "VIP" / default */
const outName=(n,p)=>p==='default' ? 'default' : `Case ${p+1}${String(n.meta.cases[p]?.label??'').trim() ? ` "${n.meta.cases[p].label.trim()}"` : ''}`;

/** Grey the switched-off nodes on the canvas (edges and dots are drawn by renderEdges / syncSwitch). */
function paintOff(){
  const off=offParts().nodes;
  els.forEach((el,id)=>el.classList.toggle('off', off.has(id)));
}

/** Count for the Export dialog: how many outputs are switched off and how many nodes they take out. */
function offSummary(){
  let outs=0;
  for(const n of state.nodes) if(hasCases(n) && !nodeOff(n)) outs+=(n.meta.defaultOff?1:0)+n.meta.cases.filter(c=>c && c.off).length;
  return {outs, nodes:offParts().nodes.size};
}

/** The workflow as exported: switched-off outputs, the edges and nodes of their branches removed, later case / input numbers moved up.
 *  Returns {nodes, edges (state edges kept), src(e) → new SourceHandle, tgt(e) → new TargetHandle} — null when nothing is switched off. */
function exportCut(){
  const off=offParts(); if(!off.any) return null;
  const keepEdges=state.edges.filter(e=>!off.edges.has(e.id));
  const caseMap=new Map(), inMap=new Map();      // nodeId → old index → new index
  const nodes=state.nodes.filter(n=>!off.nodes.has(n.id)).map(n=>{
    const c=JSON.parse(JSON.stringify(n));
    if(hasCases(n)){
      const m=new Map(); let j=0; n.meta.cases.forEach((x,i)=>{ if(!x?.off) m.set(i,j++); });
      caseMap.set(n.id,m); c.meta.cases=n.meta.cases.filter(x=>!x?.off);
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
