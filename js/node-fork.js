/* ===================== Fork node (nodeType "fork") =====================
 * Splits the flow into several branches without any condition: every branch runs, and every branch gets the same input,
 * the context the Fork received, unchanged (docs/node-fork.md).
 * mode "parallel" (default): the branches run at the same time. mode "sequential": one after the other, in branch order (output-0 first).
 * A Merge after the branches waits for all of them and keeps each result under its own name.
 *
 * Inside the builder it reuses the outputs of a Switch / Conditional Split (hasCases), without the "default" dot:
 *   port i = branch i ↔ meta.cases[i] = {alias} ↔ the edge with SourceHandle output-i
 * so connecting, Block from here, Merge branch names, undo, copy and Arrange work as for those nodes.
 * Export: metadata {mode, branches:[{alias}]}. */

const FORK_MODES=[
  {v:'parallel',   text:'parallel — all at once'},
  {v:'sequential', text:'sequential — one after the other'},
];
const FORK_DEFAULT_MODE='parallel';
const forkModeLabel=n=>n.meta.mode==='sequential' ? 'Sequential' : n.meta.mode==='parallel' ? 'Parallel' : String(n.meta.mode);
const forkModeIn=v=>{ const t=lc(String(v??'').trim()); return t==='sequential' || t==='sequence' || t==='serial' ? 'sequential' : t==='parallel' || t==='concurrent' || !t ? 'parallel' : String(v); };
/** A branch name the builder made itself: removed with its edge (a name typed by hand stays, as for Merge) */
const forkAutoAlias=a=>/^branch\d+$/.test(String(a??'').trim());
/** A new branch: the first free name branch1, branch2, … */
function newForkBranch(n){
  const taken=new Set((n?.meta?.cases||[]).map(c=>lc(c?.alias)));
  let i=(n?.meta?.cases||[]).length+1; while(taken.has(`branch${i}`)) i++;
  return {alias:`branch${i}`};
}
const forkAlias=(n,p)=>String(n.meta.cases[p]?.alias??'').trim();
const forkName=(n,p)=>`Branch ${p+1}${forkAlias(n,p) ? ` "${forkAlias(n,p)}"` : ''}`;
/** metadata for the export */
const forkMetaOut=n=>({mode:n.meta.mode, branches:n.meta.cases.map(c=>({alias:String(c.alias??'')}))});
/** metadata from JSON → meta */
const forkMetaIn=md=>({mode:forkModeIn(md?.mode),
  cases:(Array.isArray(md?.branches) ? md.branches : []).map(b=>({alias:String((typeof b==='string' ? b : b?.alias)??'')}))});
/** Output dots after a load or import: Fork has no "default" output, such an edge gets the next free branch */
function fixForkPorts(n){ state.edges.forEach(e=>{ if(e.from===n.id && e.port==='default') delete e.port; }); }
/** What every branch receives: the context the Fork received, unchanged */
function forkOutput(q,n,seen){
  const src=seen.includes(q) ? [] : prevOf(q).map(p=>({from:p, ...outputOf(p,q,[...seen,q])}));
  const unknown=src.map(unknownIn).find(Boolean)||null, br=[...new Set(state.edges.filter(e=>n && e.from===q.id && e.to===n.id && Number.isInteger(e.port)).map(e=>forkName(q,e.port)))];
  return {unknown, fields:mergeFields(src.map(c=>c.fields)),
    note:`${src.length ? `the output of ${src.map(c=>`"${c.from.name}"`).join(' or ')}, passed on unchanged to every branch` : 'the context it received, unchanged, to every branch'}`
      +(br.length ? ` · ${br.join(', ')}` : '')+(unknown ? ` · fields of "${unknown.name}" are not known` : '')};
}
/** Validate: [message] */
function forkIssues(n){
  const out=[], cs=n.meta.cases, seen=new Set();
  const k=cs.filter((c,i)=>state.edges.some(e=>e.from===n.id && e.port===i)).length;
  if(!FORK_MODES.some(x=>x.v===n.meta.mode)) out.push(`mode "${n.meta.mode}" is not known — use parallel or sequential`);
  if(k<2) out.push(`${k ? 'only 1 branch is' : 'no branch is'} connected — a Fork needs at least 2 branches (with 1 it does nothing)`);
  cs.forEach((c,i)=>{
    const a=String(c.alias??'').trim(), who=forkName(n,i);
    if(!a) out.push(`${who} has no name`);
    else if(!BRANCH_RE.test(String(c.alias))) out.push(`${who}: the name is not valid (letters without accents, digits, _ - ; must not start with a digit)`);
    if(a && seen.has(lc(a))) out.push(`the name "${a}" is used by two branches — the backend tells branches apart by name`); seen.add(lc(a));
    if(!state.edges.some(e=>e.from===n.id && e.port===i)) out.push(`${who} (output-${i}) is not connected — connect a node to its dot, or remove the branch`);
  });
  return out;
}
function refreshForkIssues(n,box=$('#forkIssues')){
  if(!box || !isFork(n)) return;
  box.textContent=''; const b=schemaIssuesBox(forkIssues(n)); if(b) box.append(b);
}
/** Label on an edge of a Fork: the branch name */
function forkEdgeLabel(s,e){
  if(!Number.isInteger(e.port)) return null;
  const a=forkAlias(s,e.port), cut=t=>t.length>28 ? t.slice(0,27)+'…' : t;
  return a ? {text:cut(a), empty:false} : {text:`⚠ branch ${e.port+1}: no name`, empty:true};
}
/** Panel: mode + one row per branch = its name ↔ one outgoing edge (same index) */
function forkEditor(n){
  const m=n.meta, box=h('div'), issues=h('div',{id:'forkIssues'});
  const draw=()=>{
    box.textContent='';
    const mode=h('select',{},[...FORK_MODES.map(x=>[x.v,x.text]), ...(FORK_MODES.some(x=>x.v===m.mode) ? [] : [[m.mode,m.mode]])].map(([v,t])=>h('option',{value:v},t)));
    mode.value=m.mode;
    mode.addEventListener('change',()=>{ m.mode=mode.value; draw(); renderEdges(); commit(); });
    box.append(issues, lbl('mode',mode, m.mode==='sequential'
      ? 'Branch 1 runs to its end, then branch 2 starts, and so on. Change the order with ↑ ↓.'
      : 'Every branch starts at the same time. The order of the branches does not matter.'));
    const list=h('div',{class:'fld'},h('span',{},'branches'));
    const move=(i,j)=>{ moveCase(n,i,j); draw(); commit(); };
    m.cases.forEach((c,i)=>{
      const edge=state.edges.find(e=>e.from===n.id && e.port===i), tgt=edge && byId(edge.to), a=tin(c,'alias',{ph:'name of the branch'});
      a.addEventListener('input',()=>{ renderEdges(); refreshForkIssues(n,issues); });
      const r=h('div',{class:'lrow'+(caseOff(n,i)?' case-off':'')},a,
        h('button',{class:'xbtn mv',title:m.mode==='sequential' ? 'Move up — runs earlier' : 'Move up',disabled:i===0,onclick:()=>move(i,i-1)},'↑'),
        h('button',{class:'xbtn mv',title:m.mode==='sequential' ? 'Move down — runs later' : 'Move down',disabled:i===m.cases.length-1,onclick:()=>move(i,i+1)},'↓'),
        offBtn(n,i,draw),
        h('button',{class:'xbtn',title:'Remove branch (and its edge)',onclick:()=>{ removeCase(n,i); draw(); commit(); }},'×'));
      r.style.gridTemplateColumns='minmax(0,1fr) 26px 26px 26px 26px';
      list.append(r,h('small',{class:'note',style:'display:block;margin:-2px 0 8px 2px'},
        ...offNote(n,i),...(tgt ? [`${m.mode==='sequential' ? `${i+1}. ` : ''}output-${i} → ${tgt.name} · `,edgeLink(edge)] : [`output-${i} · not connected`])));
      if(pendingFocus && pendingFocus.id===n.id && pendingFocus.idx===i){ pendingFocus=null; setTimeout(()=>a.focus(),0); }
    });
    if(!m.cases.length) list.append(h('small',{class:'note',style:'display:block'},'No branch yet. Drag from the dot of the node to another node.'));
    list.append(h('button',{class:'addbtn',onclick:()=>{ m.cases.push(newForkBranch(n)); draw(); renderEdges(); commit(); }},'+ Add branch'));
    box.append(list);
    refreshForkIssues(n,issues);
  };
  draw(); return box;
}
