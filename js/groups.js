/* ===================== Groups =====================
 * A named frame around some nodes, for display only: it has no effect on the run (docs/groups.md).
 * state.groups = [{id, name, nodeIds, color?}]; the key is left out when there are none. A node is in one group at most.
 * The frame is computed from its nodes each time the edges are drawn, so it always fits them; only the node list is kept.
 * Selecting several nodes: Shift / Ctrl / Cmd + click toggles a node, a drag on the empty canvas draws a box (docs/selection.md), Ctrl / Cmd + A picks all. */
const GROUP_PAD=14, GROUP_HEAD=30, GROUP_SIDE=34+14;      // GROUP_SIDE: the name under a node is wider than the node (132 px)
const GROUP_COLORS=['#666e75','#e00842','#2563eb','#16a34a','#d97706','#7c3aed'];   // the first is the default (no Color in the JSON)
const picked=new Set();          // nodes picked for a group (besides the selected one)
const groupEls=new Map();        // group id -> frame element
let mq=null;                     // the selection box being drawn: {sx, sy, keep, moved}

const groups=()=>state.groups||[];
const groupById=id=>groups().find(g=>g.id===id);
const groupOf=id=>groups().find(g=>g.nodeIds.includes(id));
const selGroup=()=>selected && selected.kind==='group' ? groupById(selected.id)||null : null;
/** The nodes that Group would put in a frame: the picked ones and the selected one */
const groupTargets=()=>{ const s=new Set(picked); if(selected && selected.kind==='node' && byId(selected.id)) s.add(selected.id); return state.nodes.filter(n=>s.has(n.id)).map(n=>n.id); };

/** Frame of a group in canvas coordinates {x, y, w, h}; null when none of its nodes exists */
function groupBox(g){
  let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
  for(const n of g.nodeIds.map(byId)) if(n){
    const s=sizeOf(n);
    x0=Math.min(x0,n.x-GROUP_SIDE); x1=Math.max(x1,n.x+s.w+GROUP_SIDE);
    y0=Math.min(y0,n.y-GROUP_PAD-GROUP_HEAD); y1=Math.max(y1,n.y+s.h+LABEL_ROOM+GROUP_PAD);
  }
  return x0===Infinity ? null : {x:x0, y:y0, w:x1-x0, h:y1-y0};
}

function mkGroupEl(){
  const el=document.createElement('div'); el.className='ngroup';
  el.innerHTML='<div class="ngroup-head">'+
    '<button class="ngroup-color" data-act="color" title="Change the colour of the frame"></button>'+
    '<span class="ngroup-name" title="Double-click to rename"></span>'+
    '<button class="ngroup-btn" data-act="rename" title="Rename (or double-click the name)">✎</button>'+
    '<button class="ngroup-btn" data-act="ungroup" title="Remove the frame. The nodes stay where they are (Ctrl+Shift+G)">Ungroup</button>'+
    '</div>';
  return el;
}
/** Draw every frame (called by renderEdges, so frames follow the nodes) and mark the picked nodes */
function renderGroups(){
  const box=$('#groups'), live=new Set(), sg=selGroup();
  for(const g of groups()){
    const b=groupBox(g); if(!b) continue;
    live.add(g.id);
    let el=groupEls.get(g.id);
    if(!el){ el=mkGroupEl(); groupEls.set(g.id,el); box.append(el); }
    el.dataset.id=g.id;
    Object.assign(el.style,{left:b.x+'px', top:b.y+'px', width:b.w+'px', height:b.h+'px'});
    el.style.setProperty('--g',g.color||GROUP_COLORS[0]);
    const nm=el.querySelector('.ngroup-name'); if(nm && nm.textContent!==g.name) nm.textContent=g.name;      // while renaming, the name is an input
    el.classList.toggle('selected', sg===g);
  }
  groupEls.forEach((el,id)=>{ if(!live.has(id)){ el.remove(); groupEls.delete(id); } });
  for(const id of picked) if(!byId(id)) picked.delete(id);
  els.forEach((el,id)=>el.classList.toggle('picked',picked.has(id)));
  paintPickedEdges(); syncGroupBtn(); if(typeof syncLayoutBtn==='function') syncLayoutBtn();
}
function syncGroupBtn(){
  const b=$('#btnGroup'), g=selGroup(), n=groupTargets().length; if(!b) return;
  if(g){ b.textContent='Ungroup'; b.disabled=false; b.title=`Remove the frame "${g.name}". The nodes stay (Ctrl+Shift+G)`; return; }
  b.textContent=n>1 ? `Group (${n})` : 'Group'; b.disabled=!n;
  b.title=n ? `Put the ${n>1?n+' selected nodes':'selected node'} in a named frame (Ctrl+G)` : 'Select nodes first: drag a box around them on the empty canvas, or Shift+click them. Then Group (Ctrl+G) puts them in a named frame';
}

/** Put nodes in a new group. A node that was in another group leaves it; a group left empty goes. */
function groupNodes(ids){
  ids=state.nodes.filter(n=>ids.includes(n.id)).map(n=>n.id);
  if(!ids.length){ toast('Select the nodes first: drag a box around them on the empty canvas, or Shift+click them','err'); return null; }
  const gs=groups().map(g=>({...g,nodeIds:g.nodeIds.filter(i=>!ids.includes(i))})).filter(g=>g.nodeIds.length);
  let k=gs.length+1; while(gs.some(g=>g.id===`group-${k}` || g.name===`Group ${k}`)) k++;
  const g={id:`group-${k}`, name:`Group ${k}`, nodeIds:ids};
  state.groups=[...gs,g];
  picked.clear();
  select({kind:'group',id:g.id},'hide'); save();
  renameGroup(g.id);
  return g;
}
function setGroups(gs){ if(gs.length) state.groups=gs; else delete state.groups; }
/** Remove a frame; its nodes stay */
function ungroup(id){
  const g=groupById(id); if(!g) return;
  setGroups(groups().filter(x=>x!==g));
  if(selected && selected.kind==='group' && selected.id===id) selected=null;
  select(selected,'keep'); save();
  toast(`Frame "${g.name}" removed. The nodes stay where they are`,'ok');
}
/** Take nodes out of their groups (the nodes stay on the canvas) */
function takeOut(ids){
  let n=0;
  setGroups(groups().map(g=>{ const k=g.nodeIds.filter(i=>!ids.includes(i)); n+=g.nodeIds.length-k.length; return {...g,nodeIds:k}; }).filter(g=>g.nodeIds.length));
  if(!n) return toast('These nodes are not in a group');
  renderEdges(); save(); toast(`${n} node${n>1?'s':''} taken out of the group`,'ok');
}
/** A node was deleted (removeNode): it leaves its group */
function dropFromGroups(id){
  picked.delete(id);
  if(!state.groups) return;
  setGroups(groups().map(g=>({...g,nodeIds:g.nodeIds.filter(i=>i!==id)})).filter(g=>g.nodeIds.length));
  if(selected && selected.kind==='group' && !groupById(selected.id)) selected=null;
}
/** A nodeId was renamed (panel) */
function renameInGroups(oldId,newId){
  groups().forEach(g=>{ g.nodeIds=g.nodeIds.map(i=>i===oldId?newId:i); });
  if(picked.delete(oldId)) picked.add(newId);
}
function recolorGroup(id){
  const g=groupById(id); if(!g) return;
  const i=GROUP_COLORS.indexOf(g.color||GROUP_COLORS[0]), c=GROUP_COLORS[(i+1)%GROUP_COLORS.length];
  if(c===GROUP_COLORS[0]) delete g.color; else g.color=c;
  renderGroups(); save();
}
/** Type the name in place: Enter or a click elsewhere keeps it, Esc cancels */
function renameGroup(id){
  renderGroups();
  const el=groupEls.get(id), nm=el && el.querySelector('.ngroup-name'), g=groupById(id); if(!nm || !g) return;
  const inp=document.createElement('input');
  Object.assign(inp,{className:'ngroup-input', value:g.name, maxLength:80, spellcheck:false}); inp.setAttribute('aria-label','Group name');
  nm.replaceWith(inp); inp.focus(); inp.select();
  let done=false;
  const end=keep=>{
    if(done) return; done=true;
    const v=inp.value.trim(), gg=groupById(id);
    inp.replaceWith(nm);
    if(keep && gg && v && v!==gg.name){ gg.name=v; nm.textContent=v; save(); renderGroups(); }
  };
  inp.addEventListener('keydown',e=>{
    if(e.key==='Enter'){ e.preventDefault(); end(true); }
    else if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); end(false); }
  });
  inp.addEventListener('blur',()=>end(true));
}

/** Shift / Ctrl / Cmd + click on a node: add it to or take it out of the selection */
function togglePick(id){
  if(!picked.size && selected && selected.kind==='node' && byId(selected.id)) picked.add(selected.id);
  if(picked.has(id)) picked.delete(id); else picked.add(id);
  select(null,'hide');
}
function pickAll(){ picked.clear(); state.nodes.forEach(n=>picked.add(n.id)); select(null,'hide'); }

/** pointerdown on a frame (canvas.js): select the group and start dragging it with all its nodes. true = handled. */
function groupPointerDown(ev,gel){
  const g=groupById(gel.dataset.id); if(!g) return false;
  if(ev.target.closest('input')) return true;                         // typing the name
  if(ev.target.closest('[data-act]')){ ev.preventDefault(); return true; }   // a button in the header: its click does the rest
  picked.clear();
  select({kind:'group',id:g.id},'hide');
  const w=toWorld(ev.clientX,ev.clientY);
  drag={group:g.id, sx:ev.clientX, sy:ev.clientY, wx:w.x, wy:w.y, moved:false, multi:g.nodeIds.map(byId).filter(Boolean).map(n=>({n,x:n.x,y:n.y}))};
  gel.classList.add('dragging');
  ev.preventDefault(); return true;
}
/** Several nodes move together: a group frame, or several picked nodes */
function dragMany(ev){
  const w=toWorld(ev.clientX,ev.clientY), dx=Math.round(w.x-drag.wx), dy=Math.round(w.y-drag.wy);
  for(const o of drag.multi){ o.n.x=o.x+dx; o.n.y=o.y+dy; placeNode(o.n); }
  renderEdges();
}

/* Drag on the empty canvas: a box that picks every node fully inside it (Alt: every node it touches), like draw.io (docs/selection.md).
 * add (Shift / Ctrl / Cmd held): the nodes already picked stay picked. */
function startMarquee(ev,add){
  const keep=new Set(add ? picked : []); if(add && selected && selected.kind==='node' && byId(selected.id)) keep.add(selected.id);
  mq={sx:ev.clientX, sy:ev.clientY, keep};
  if(!add) picked.clear();
  select(null,'hide'); moveMarquee(ev); ev.preventDefault();
}
function moveMarquee(ev){
  const r=canvas.getBoundingClientRect(), m=$('#marquee');
  const x0=Math.min(mq.sx,ev.clientX), y0=Math.min(mq.sy,ev.clientY), x1=Math.max(mq.sx,ev.clientX), y1=Math.max(mq.sy,ev.clientY);
  mq.moved=mq.moved || x1-x0>3 || y1-y0>3;
  Object.assign(m.style,{left:x0-r.left+'px', top:y0-r.top+'px', width:x1-x0+'px', height:y1-y0+'px'}); m.hidden=!mq.moved;
  const a=toWorld(x0,y0), b=toWorld(x1,y1), touch=!!ev.altKey;
  m.classList.toggle('touch',touch);
  picked.clear(); mq.keep.forEach(i=>picked.add(i));
  if(mq.moved) for(const n of state.nodes){
    const s=sizeOf(n);
    if(touch ? n.x<b.x && n.x+s.w>a.x && n.y<b.y && n.y+s.h>a.y : n.x>=a.x && n.x+s.w<=b.x && n.y>=a.y && n.y+s.h<=b.y) picked.add(n.id);
  }
  els.forEach((el,id)=>el.classList.toggle('picked',picked.has(id)));
  paintPickedEdges(); syncGroupBtn(); if(typeof syncLayoutBtn==='function') syncLayoutBtn();
}
/** Edges whose two ends are both picked are shown as picked too (they are copied, duplicated and deleted with the nodes) */
function paintPickedEdges(){
  const on=picked.size>1;
  gEdges.querySelectorAll('.edge-g').forEach(g=>{
    const id=g.querySelector('[data-edge]')?.getAttribute('data-edge'), e=id && state.edges.find(x=>x.id===id);
    g.classList.toggle('picked', on && !!e && picked.has(e.from) && picked.has(e.to));
  });
}
function endMarquee(){ $('#marquee').hidden=true; mq=null; }

/* ---------- groups in the JSON: workflowDefinition.Groups (docs/groups.md) ---------- */
function groupsOut(){
  return groups().map(g=>({GroupId:g.id, Name:g.name, NodeIds:g.nodeIds.filter(i=>byId(i)), ...(g.color?{Color:g.color}:{})})).filter(g=>g.NodeIds.length);
}
/** Read groups from the JSON (GroupId / Name / NodeIds / Color) or from the saved state (id / name / nodeIds / color). Needs the nodes in place.
 *  Anything invalid is skipped; a node listed twice stays in the first group; a group with no existing node is dropped. */
function groupsIn(list){
  const out=[], used=new Set();
  if(!Array.isArray(list)) return out;
  for(const x of list){
    if(!x || typeof x!=='object') continue;
    const v=(...ks)=>{ for(const k of ks) if(x[k]!=null) return x[k]; };
    const raw=v('NodeIds','nodeIds'), nodeIds=[...new Set((Array.isArray(raw)?raw:[]).map(String))].filter(i=>byId(i) && !used.has(i));
    if(!nodeIds.length) continue;
    nodeIds.forEach(i=>used.add(i));
    let id=String(v('GroupId','groupId','id')??'').trim()||`group-${out.length+1}`; while(out.some(g=>g.id===id)) id+='-2';
    const g={id, name:String(v('Name','name')??'').trim().slice(0,80)||`Group ${out.length+1}`, nodeIds}, c=String(v('Color','color')??'').toLowerCase();
    if(/^#[0-9a-f]{6}$/.test(c) && c!==GROUP_COLORS[0]) g.color=c;
    out.push(g);
  }
  return out;
}

/* ---------- buttons and keys ---------- */
$('#btnGroup').onclick=()=>{ const g=selGroup(); if(g) ungroup(g.id); else groupNodes(groupTargets()); };
$('#groups').addEventListener('click',ev=>{
  const b=ev.target.closest('[data-act]'), el=b && b.closest('.ngroup'); if(!el) return;
  const id=el.dataset.id, act=b.dataset.act;
  if(act==='color') recolorGroup(id);
  else if(act==='rename'){ select({kind:'group',id},'hide'); renameGroup(id); }
  else if(act==='ungroup') ungroup(id);
});
$('#groups').addEventListener('dblclick',ev=>{ const el=ev.target.closest('.ngroup'); if(el && ev.target.closest('.ngroup-head') && !ev.target.closest('[data-act],input')) renameGroup(el.dataset.id); });
/** Ctrl/Cmd+G groups, Ctrl/Cmd+Shift+G ungroups (or takes the selected nodes out of their group), Ctrl/Cmd+A picks every node. true = handled. */
function groupKeys(ev){
  if(!(ev.ctrlKey||ev.metaKey) || ev.altKey) return false;
  const k=ev.key.toLowerCase();
  if(k==='a' && !ev.shiftKey){ ev.preventDefault(); pickAll(); return true; }
  if(k!=='g') return false;
  ev.preventDefault();
  if(drag||conn||pan||ed||mq) return true;
  const g=selGroup();
  if(ev.shiftKey){ if(g) ungroup(g.id); else if(groupTargets().length) takeOut(groupTargets()); else toast('Select a group (click its frame) to ungroup it'); }
  else if(g) toast(`"${g.name}" is already a group. Select nodes to make another one`);
  else groupNodes(groupTargets());
  return true;
}
