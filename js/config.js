/* ===================== Config ===================== */
const NODE_H = 64, NODE_W = 64;
// Loop (ForEach) is a container: it has its own size; nodes in bodyNodeIds sit inside the frame
const LABEL_ROOM = 44;      // room for the label under a node
const GAP_X = 104;          // Arrange: room between two columns
const PORT_STEP = 22;       // vertical gap between the Switch output dots
/** Switch and Conditional Split share their outputs: meta.cases[i] ↔ the edge from dot i (SourceHandle output-i) + the fixed "default" dot.
 *  Switch sends the whole run into one branch; Conditional Split divides a list, so several branches can get items in the same run. */
const hasCases = n => !!n && (n.type==='switch' || n.type==='split' || n.type==='ifelse' || n.type==='fork');
/** Fork (nodeType "fork") reuses these outputs without the "default" dot: port i = branch i, every branch runs (js/node-fork.js, docs/node-fork.md) */
const isFork = n => !!n && n.type==='fork';
/** If/Else (nodeType "if/else") reuses these outputs with exactly two dots: port 0 = true, 'default' = false (js/node-ifelse.js, docs/node-if-else.md) */
const isIf = n => !!n && n.type==='ifelse';
const newCase = n => isFork(n) ? newForkBranch(n) : n.type==='split' ? {label:'', matchMode:'all', conditions:[newCondition()]} : isIf(n) ? newIfBranch() : {label:'',value:''};
/** Output dots, top to bottom = connected ports + 1 empty dot to connect more + the fixed "default" dot (port 'default').
 *  Conditional Split also shows a dot for every case that is not connected yet.
 *  The connected dots are ordered by how high their target node stands, so edges leave in the order their targets lie and do not cross.
 *  Only the place of a dot on screen changes: case i keeps port i (SourceHandle output-i), so the exported JSON and the order cases are checked in stay the same.
 *  Ties keep the case order. An edge back to the Loop around the node (return path) goes below the others. Unconnected dots follow in case order, "default" stays last. */
function switchSlots(n){
  if(isIf(n)) return [0,'default'];      // If/Else: always the true and the false dot
  const own=state.edges.filter(e=>e.from===n.id && Number.isInteger(e.port)), used=[...new Set(own.map(e=>e.port))];
  const rest=[]; if(n.type==='split' || isFork(n)) n.meta.cases.forEach((c,i)=>{ if(!used.includes(i)) rest.push(i); });
  rest.push(spareCase(n));    // empty dot = the smallest port (case) that has no edge yet
  const y=new Map();
  for(const e of own){ if(y.has(e.port)) continue; const d=byId(e.to); y.set(e.port, !d ? Infinity : inBody(d,n) ? 1e9 : portPos(d,'in',e.inPort,true).y); }      // plain: the order must not depend on port sides (they depend on sizes)
  used.sort((a,b)=>(y.get(a)-y.get(b)) || a-b);
  return isFork(n) ? [...used,...rest.sort((a,b)=>a-b)] : [...used,...rest.sort((a,b)=>a-b),'default'];      // Fork: no default output   // the "default" dot is always the last one and never goes away
}
/** The port of the empty dot (connect one more case / branch): the smallest port with no edge (and, for Conditional Split / Fork, no case). null for If/Else. */
function spareCase(n){
  if(isIf(n)) return null;
  const used=new Set(state.edges.filter(e=>e.from===n.id && Number.isInteger(e.port)).map(e=>e.port));
  const cases=n.type==='split' || isFork(n) ? n.meta.cases.length : 0;
  let p=0; while(used.has(p) || p<cases) p++;
  return p;
}
const nextPort = n => { if(isIf(n)) return ifNextPort(n) ?? 'default'; const used=new Set(state.edges.filter(e=>e.from===n.id && Number.isInteger(e.port)).map(e=>e.port)); let p=0; while(used.has(p)) p++; return p; };
/** Switch case: how it compares the value at expressionPath. No operator (every case made before "is null" existed) = equals the text in `value`.
 *  isNull = the value exists and is null; such a case has no value. Another operator in imported JSON is kept as it is and reported. */
const IS_NULL='isNull';
const caseOp = c => { const o=String(c?.operator??'').trim(); return !o || o.toLowerCase()==='equals' ? 'equals' : o.toLowerCase()==='isnull' ? IS_NULL : o; };
const isNullCase = c => caseOp(c)===IS_NULL;
const caseOut = c => ({label:c.label, ...(caseOp(c)==='equals' ? {} : {operator:caseOp(c)}), ...(isNullCase(c) ? {} : {value:c.value})});
const blankCase = c => !c || ('alias' in c && !('label' in c) ? !String(c.alias??'').trim() || forkAutoAlias(c.alias) : (caseOp(c)==='equals' && !String(c.label??'').trim() && !String(c.value??'').trim() && !(c.conditions||[]).some(filledCondition)));
/** Edge i ↔ case i (SourceHandle output-i). Make sure every port in use has a case. */
function ensureCases(n){
  const mx=Math.max(-1,...state.edges.filter(e=>e.from===n.id && Number.isInteger(e.port)).map(e=>e.port));
  while(n.meta.cases.length<=mx) n.meta.cases.push(newCase(n));
}
/** Drop blank trailing cases that no edge uses any more (after an edge / target node is removed). */
function trimCases(n){
  if(isIf(n)) return;      // If/Else always keeps its one branch
  const inUse=i=>state.edges.some(e=>e.from===n.id && e.port===i);
  if(isFork(n)){      // Fork: a branch with a name the builder gave goes with its edge, wherever it stands; later ports move up (as Merge does with its inputs)
    for(let i=n.meta.cases.length-1; i>=0; i--) if(blankCase(n.meta.cases[i]) && !inUse(i)){
      n.meta.cases.splice(i,1); state.edges.forEach(e=>{ if(e.from===n.id && Number.isInteger(e.port) && e.port>i) e.port--; });
    }
    return;
  }
  while(n.meta.cases.length && blankCase(n.meta.cases[n.meta.cases.length-1]) && !inUse(n.meta.cases.length-1)) n.meta.cases.pop();
}
/** Remove case i with its edge; later ports shift down by 1 so edge ↔ case stays aligned. */
function removeCase(n,i){
  state.edges.filter(e=>e.from===n.id && e.port===i).forEach(releaseInput);
  state.edges=state.edges.filter(e=>!(e.from===n.id && e.port===i));
  state.edges.forEach(e=>{ if(e.from===n.id && Number.isInteger(e.port) && e.port>i) e.port--; });
  n.meta.cases.splice(i,1);
  renderEdges(); save();
}
/** Conditional Split: move case i one place up or down. An item goes to the first case that matches, so the order counts; each edge stays with its case. */
function moveCase(n,i,j){
  const cs=n.meta.cases; if(!cs[i] || !cs[j]) return;
  [cs[i],cs[j]]=[cs[j],cs[i]];
  state.edges.forEach(e=>{ if(e.from===n.id) e.port = e.port===i ? j : e.port===j ? i : e.port; });
  renderEdges(); save();
}
/* Merge: the mirror image. meta.inputs[i] = {alias} ↔ the edge that ends at input dot i (e.inPort = i, TargetHandle input-i).
 * The edge says where a branch comes from, so two outputs of one Conditional Split can go straight into the same Merge. */
const hasInputs = n => !!n && n.type==='merge';
/** Input dots, top to bottom: one per branch + 1 empty dot. Connected dots are ordered by how high their source node stands, so edges arrive
 *  in the order their sources lie and do not cross; several edges from one Switch / Conditional Split / If-Else keep that node's case order.
 *  Only the place of a dot on screen changes: branch i keeps inputs[i] and TargetHandle input-i, so the JSON stays the same.
 *  Branches without an edge and the empty dot follow in branch order. */
function inputSlots(n){
  const all=[...n.meta.inputs.keys(), n.meta.inputs.length], key=new Map();
  for(const i of all){
    const e=inEdge(n,i), s=e && byId(e.from); if(!e) continue;
    const y=!s ? Infinity : hasCases(s) ? s.y+sizeOf(s).h/2 : portPos(s, inBody(s,n) ? 'loop' : 'out', undefined, true).y;      // a case node by its middle: its dot order depends on this node (no loop between the two)
    key.set(i,[y, !s ? 0 : s.id, e.port==='default' ? 1e6 : Number.isInteger(e.port) ? e.port : 0]);
  }
  const used=all.filter(i=>key.has(i)).sort((a,b)=>{ const p=key.get(a), q=key.get(b); return (p[0]-q[0]) || (p[1]<q[1]?-1:p[1]>q[1]?1:0) || (p[2]-q[2]) || a-b; });
  return [...used, ...all.filter(i=>!key.has(i))];
}
/* ---------- Which dots show, and where (docs/port-dots.md) ----------
 * The empty dot (connect one more) and an output nobody connected to (Switch / Conditional Split "default", If/Else "false") show only while
 * the node is open for a new link: the mouse is over it, it is selected (on a phone: tap the node), or an edge is being drawn from or onto it.
 * The dots that show are spread evenly along the side of the node: dot i of k at (i+1)/(k+1) of its height, so they follow the node's size. */
let dotsHover=null;      // the node the mouse is over (js/canvas.js)
const dotsOpen = n => !!n && (dotsHover===n.id || (typeof selected!=='undefined' && !!selected && selected.kind==='node' && selected.id===n.id)
  || (typeof conn!=='undefined' && !!conn && (conn.from===n.id || conn.over===n.id)));
const multiDot = n => hasCases(n) || hasInputs(n);
/** A dot that shows only while the node is open: the empty input of a Merge, the empty output, an unconnected default / false output. */
function spareDot(n,side,p){
  if(side==='in') return hasInputs(n) && p===n.meta.inputs.length;
  if(!hasCases(n)) return false;
  if(p==='default') return !state.edges.some(e=>e.from===n.id && e.port==='default');
  return p===spareCase(n);
}
/** The dots drawn now, top to bottom. plain: as if the node were not open (Arrange and the dot order of other nodes use this, so they do not change on hover). */
function dotSlots(n,side,plain){
  const sl=side==='in' ? inputSlots(n) : switchSlots(n);
  return !plain && dotsOpen(n) ? sl : sl.filter(p=>!spareDot(n,side,p));
}
/** Height of dot i of k from the top of the node: spread evenly along the side. */
const dotTop = (n,i,k) => Math.round(sizeOf(n).h*(i+1)/(k+1)*2)/2;
const inEdge = (n,i) => state.edges.find(e=>e.to===n.id && e.inPort===i);
const nextInput = n => { let i=0; while(inEdge(n,i)) i++; return i; };         // a named branch that lost its edge is used again first
/** Name proposed for a branch: the case label when the edge comes straight from a Switch / Conditional Split, otherwise the name of its last node ("Đọc OCR" → docOCR). */
function aliasBase(e){
  const s=byId(e.from), c=hasCases(s) && s.meta.cases[e.port];
  const text=!hasCases(s) ? s?.name : isFork(s) ? String(c?.alias??'').trim() || `branch ${(e.port||0)+1}` : isIf(s) ? (e.port==='default' ? 'else' : String(c?.label??'').trim() || 'ifTrue') : e.port==='default' ? 'default' : String(c?.label??'').trim() || String(c?.value??'').trim() || `case ${(e.port||0)+1}`;
  const w=String(text??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').split(/[^A-Za-z0-9_]+/).filter(Boolean);
  const a=w.map((x,i)=>i ? x[0].toUpperCase()+x.slice(1) : x===x.toUpperCase() ? x.toLowerCase() : x[0].toLowerCase()+x.slice(1)).join('');
  return !a ? `branch${e.inPort+1}` : /^\d/.test(a) ? 'branch'+a : a;
}
/** Every edge into a Merge has its named branch. */
function ensureInputs(n){
  const ins=n.meta.inputs;
  for(const e of state.edges.filter(e=>e.to===n.id && Number.isInteger(e.inPort)).sort((a,b)=>a.inPort-b.inPort)){
    while(ins.length<=e.inPort) ins.push(null);
    if(ins[e.inPort]) continue;
    const base=aliasBase(e), taken=new Set(ins.filter(Boolean).map(x=>lc(x.alias)));
    let a=base; for(let i=2; taken.has(lc(a)); i++) a=`${base}_${i}`;
    ins[e.inPort]={alias:a};
  }
  ins.forEach((x,i)=>{ if(!x) ins[i]={alias:''}; });
}
/** Take branch i out of the list; later input dots move up by 1 so edge ↔ branch stays aligned. */
function cutInput(n,i){
  n.meta.inputs.splice(i,1);
  state.edges.forEach(e=>{ if(e.to===n.id && e.inPort>i) e.inPort--; });
}
/** Call before edge e is removed: its branch goes too, unless the user gave it a name of their own. Then it stays, so the next edge can take it over and context.<name> keeps working. */
function releaseInput(e){
  const n=byId(e.to); if(!hasInputs(n) || !Number.isInteger(e.inPort)) return;
  const a=n.meta.inputs[e.inPort]?.alias.trim()||'', plain=a.replace(/_\d+$/,'');
  if(!a || [a,plain].includes(aliasBase(e)) || /^(case|branch)\d+$/.test(plain)) cutInput(n,e.inPort);
}
function moveInput(n,i,j){
  const ins=n.meta.inputs; if(!ins[i] || !ins[j]) return;
  [ins[i],ins[j]]=[ins[j],ins[i]];
  state.edges.forEach(e=>{ if(e.to===n.id) e.inPort = e.inPort===i ? j : e.inPort===j ? i : e.inPort; });
  renderEdges(); save();
}
/** Number of output dots of a Switch / Conditional Split / If-Else, without ordering them (sizeOf must not depend on where other nodes stand). */
const caseDots = n => isIf(n) ? 2 : new Set([...state.edges.filter(e=>e.from===n.id && Number.isInteger(e.port)).map(e=>e.port), ...(n.type==='split' || isFork(n) ? n.meta.cases.keys() : [])]).size+(isFork(n) ? 1 : 2);
const dotsOf = n => hasCases(n) ? caseDots(n) : hasInputs(n) ? n.meta.inputs.length+1 : 0;
const sizeOf = n => ({w: Math.max(NODE_W, n.size ? n.size.w||0 : 0), h: Math.max(NODE_H, dotsOf(n)*PORT_STEP+(dotsOf(n)?20:0), n.size ? n.size.h||0 : 0)});      // n.size: made bigger by hand (js/node-size.js)
const widthOf = n => sizeOf(n).w;
const STORE = 'workflow-builder-v1';          // legacy key (single workflow) — only used to migrate data into the library
const LIB_KEY = 'workflow-builder-lib-v1';    // multi-workflow library
const FLOW_PERIOD = 0.7;      // seconds per dash cycle (matches the CSS @keyframes flow)

const svgIcon = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICONS = {
  start : svgIcon('<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" fill="currentColor"/>'),
  end   : svgIcon('<path d="M5.5 21V3.5"/><path d="M5.5 4.5h12.5l-3 4 3 4H5.5" fill="currentColor" fill-opacity=".15"/>'),
  http  : svgIcon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18"/>'),
  agent : svgIcon('<rect x="4" y="8" width="16" height="12" rx="3.5"/><path d="M12 8V5"/><circle cx="12" cy="3.8" r="1.1"/><circle cx="9" cy="14" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="14" r="1.3" fill="currentColor" stroke="none"/><path d="M1.8 13v3.5M22.2 13v3.5"/>'),
  setvar: svgIcon('<path d="M4 20l1-4.2L16.3 4.5a2.1 2.1 0 0 1 3 3L8 18.8z"/><path d="M14.5 6.3l3.2 3.2"/>'),
  loop  : svgIcon('<path d="M20 11a8 8 0 0 0-14-4.5L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14 4.5l2-2"/><path d="M20 20v-4.5h-4.5"/>'),
  ifelse: svgIcon('<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/><path d="M10 10.2a2.1 2.1 0 1 1 2.6 2c-.4.1-.6.5-.6.9v.4"/><circle cx="12" cy="15.9" r=".6" fill="currentColor" stroke="none"/>'),
  switch: svgIcon('<path d="M3 12h4.5"/><path d="M7.5 12c3.5 0 3-6 7.5-6H20"/><path d="M7.5 12c3.5 0 3 6 7.5 6H20"/><path d="M17.5 3.5 20 6l-2.5 2.5M17.5 15.5 20 18l-2.5 2.5"/>'),
  split : svgIcon('<path d="M3 6h3.5M3 12h3.5M3 18h3.5"/><path d="M10 12h2.5c2.5 0 2-6 4.5-6h3.5M12.5 12h8M12.5 12c2.5 0 2 6 4.5 6h3.5"/><path d="M18.5 4l2 2-2 2M18.5 10l2 2-2 2M18.5 16l2 2-2 2"/>'),
  fork  : svgIcon('<circle cx="4.5" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M6 12h3M9 12c3 0 3-6.5 6.5-6.5H20M9 12h11M9 12c3 0 3 6.5 6.5 6.5H20"/>'),
  merge : svgIcon('<path d="M3.5 6h3.5c2.5 0 2 6 4.5 6H20M3.5 12h8M3.5 18h3.5c2.5 0 2-6 4.5-6"/><path d="M17 9l3 3-3 3"/>'),
  filter: svgIcon('<path d="M3.5 5h17l-6.5 8v6.5l-4-2V13z"/>'),
  file  : svgIcon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>'),
  aggregate: svgIcon('<path d="M8 3.5H5.5v17H8M16 3.5h2.5v17H16"/><path d="M9.5 8h5M9.5 12h5M9.5 16h5"/>'),
  join  : svgIcon('<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/><path d="M12 7.4a5.5 5.5 0 0 1 0 9.2a5.5 5.5 0 0 1 0-9.2z" fill="currentColor" fill-opacity=".35" stroke="none"/>'),
  tool  : svgIcon('<path d="M14.7 6.3a4 4 0 0 0-5.3 5.1l-5.9 5.9a2 2 0 0 0 2.8 2.8l5.9-5.9a4 4 0 0 0 5.1-5.3l-2.5 2.5-2.4-.6-.6-2.4z"/>'),
};
const TYPES = {
  // colors taken from the AIA palette: charcoal 600, digital red 500, purple 500/700, salmon 500/700, warm grey 500/600
  start :{label:'Start',        sub:'Entry point',    icon:ICONS.start,  color:'#333d47', fixed:true},
  end   :{label:'End',          sub:'Finish',         icon:ICONS.end,    color:'#e00842', fixed:true},
  http  :{label:'HTTP',         sub:'Call an API',    icon:ICONS.http,   color:'#5856d6'},
  agent :{label:'Agent',        sub:'AI agent',       icon:ICONS.agent,  color:'#e26276'},
  setvar:{label:'Set Variable', sub:'Assign vars',    icon:ICONS.setvar, color:'#79736f'},
  loop  :{label:'Loop',         sub:'Iterate',        icon:ICONS.loop,   color:'#4645ab'},
  ifelse:{label:'If/Else',      sub:'True or false',  icon:ICONS.ifelse, color:'#b5651d', slug:'if'},
  switch:{label:'Switch',       sub:'Branch',         icon:ICONS.switch, color:'#c64a67'},
  split :{label:'Conditional Split', sub:'Split a list',  icon:ICONS.split,  color:'#a8483a'},
  fork  :{label:'Fork',         sub:'Run branches',   icon:ICONS.fork,   color:'#2f6f8f'},
  merge :{label:'Merge',        sub:'Join branches',  icon:ICONS.merge,  color:'#2b7a78'},
  filter:{label:'Filter',       sub:'Filter a list',  icon:ICONS.filter, color:'#7a5195'},
  file  :{label:'File',         sub:'Work on a file', icon:ICONS.file,   color:'#3d6b99'},
  aggregate:{label:'Aggregate', sub:'Collect a field', icon:ICONS.aggregate, color:'#8a6a1f'},
  join  :{label:'Join',         sub:'Pair two lists', icon:ICONS.join,   color:'#2f6f4f'},
  tool  :{label:'Tool',         sub:'MCP tool',       icon:ICONS.tool,   color:'#666e75'},
};
/** The Components list, grouped by what the nodes do (UI only: the exported JSON does not know about these groups).
 *  Start is not listed: every workflow has exactly one. A workflow can contain several End nodes. */
const PALETTE_GROUPS = [
  {id:'ai',    label:'AI',            types:['agent']},
  {id:'integ', label:'Integrations',  types:['http','tool']},
  {id:'data',  label:'Data & files',  types:['setvar','filter','aggregate','join','file']},
  {id:'flow',  label:'Flow control',  types:['loop','ifelse','switch','split','fork','merge','end']},
];
const PALETTE = PALETTE_GROUPS.flatMap(g=>g.types);
const PAL_KEY = 'workflow-builder-palette-v1';   // which palette groups are folded
/** Node types that may carry metadata.globalOutputs [{name, sourcePath}]: every node except Start (its input already is global), End (nothing runs after it)
 *  and Conditional Split (each branch gets another output, so "this node's output" has no single value). Not allowed inside a Loop body (docs/global-outputs.md). */
const GLOBAL_OUT_TYPES=['http','agent','setvar','tool','loop','ifelse','switch','fork','merge','filter','file','aggregate','join'];
// nodeType trong JSON (nodeCode = "workflow." + nodeType)
const NODE_TYPE = {start:'start', end:'end', http:'http', agent:'agent', setvar:'set_variable', loop:'loop', ifelse:'if/else', switch:'switch', split:'conditional_split', fork:'fork', merge:'merge', filter:'filter', aggregate:'aggregate', join:'join', file:'file', tool:'mcp_tool'};
for(const k in TYPES) TYPES[k].nt = NODE_TYPE[k];
