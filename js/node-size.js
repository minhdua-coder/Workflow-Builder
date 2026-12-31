/* ===================== Node size (docs/node-size.md) =====================
 * A node can be made bigger by dragging the grip at its bottom right corner (or the Size fields in the panel).
 * n.size = {w, h} only while it differs from the default; sizeOf (config.js) never gives less than the default:
 * width NODE_W, height NODE_H or the room the dots of a Switch / Split / If-Else / Fork / Merge need.
 * Sizes snap to SIZE_SNAP px. Several picked nodes: dragging the grip of one gives them all the same size.
 * Double-click the grip (or Default size in the panel): back to the default size. In the JSON: "size": {"Width", "Height"} next to "position". */
const SIZE_MAX = 480, SIZE_SNAP = 8;
const autoH = n => Math.max(NODE_H, dotsOf(n)*PORT_STEP+(dotsOf(n)?20:0));
/** Set the size of n (null = default); rounds, snaps and keeps it between the default and SIZE_MAX. Returns true when it changed. */
function setNodeSize(n,w,h){
  const was=JSON.stringify(n.size||null);
  if(w==null && h==null) delete n.size;
  else {
    const snap=v=>Math.round(v/SIZE_SNAP)*SIZE_SNAP;
    const W=Math.min(SIZE_MAX,Math.max(NODE_W,snap(w??widthOf(n)))), H=Math.min(SIZE_MAX,Math.max(autoH(n),snap(h??sizeOf(n).h)));
    if(W===NODE_W && H===autoH(n)) delete n.size; else n.size={w:W,h:H};
  }
  applySize(n);
  return was!==JSON.stringify(n.size||null);
}
/** The element follows sizeOf: width, height, the icon (grows with the smaller side) and the room for the name under it. */
function applySize(n){
  const el=els.get(n.id); if(!el) return;
  const s=sizeOf(n), ic=Math.round(Math.min(96,Math.max(40,Math.min(s.w,s.h)-24)));
  el.style.width=s.w+'px'; el.style.height=s.h+'px';
  el.classList.toggle('sized',!!n.size);
  if(n.size){ el.style.setProperty('--ic',ic+'px'); el.style.setProperty('--lw',Math.max(132,s.w+40)+'px'); }
  else { el.style.removeProperty('--ic'); el.style.removeProperty('--lw'); }
  el._sig=null;      // Switch / Merge dots sit on the middle of the height: placed again by syncSwitch / syncInputs
}
/** "size" in the node JSON → {w, h}, or null. Width / Height (also width / height, w / h). */
function sizeIn(j){
  const s=j && (j.size ?? j.Size); if(!s || typeof s!=='object') return null;
  const w=Number(s.Width??s.width??s.w), h=Number(s.Height??s.height??s.h);
  return Number.isFinite(w) && Number.isFinite(h) && w>0 && h>0 ? {w:Math.min(SIZE_MAX,Math.round(w)),h:Math.min(SIZE_MAX,Math.round(h))} : null;
}
const sizeOut = n => n.size ? {Width:sizeOf(n).w, Height:sizeOf(n).h} : null;
/** Read "size" from a node JSON into n (per-node JSON editor). Not readable (null, {}) = default size. */
function sizeFromJson(n,j){ const s=sizeIn(j); if(s){ n.size=s; setNodeSize(n,s.w,s.h); } else setNodeSize(n,null,null); }

/* ---------- dragging the grip ---------- */
let rz=null;      // {ids, sx, sy, w0, h0, moved}
function resizeStart(ev,n){
  const s=sizeOf(n), many=picked.has(n.id) && picked.size>1;
  if(!many) picked.clear();
  rz={id:n.id, ids:many ? [...picked] : [n.id], w0:s.w, h0:s.h, p0:toWorld(ev.clientX,ev.clientY), moved:false, before:new Map((many?[...picked]:[n.id]).map(i=>[i,byId(i)?.size]))};
  els.get(n.id)?.classList.add('resizing'); document.body.classList.add('resizing');
  select({kind:'node',id:n.id},'keep');
  ev.preventDefault();
}
function resizeMove(ev){
  const p=toWorld(ev.clientX,ev.clientY), w=rz.w0+(p.x-rz.p0.x), h=rz.h0+(p.y-rz.p0.y);
  if(!rz.moved && Math.hypot(p.x-rz.p0.x,p.y-rz.p0.y)<3) return;
  if(!rz.moved){ rz.moved=true; hidePanel(); }
  for(const id of rz.ids){ const m=byId(id); if(m) setNodeSize(m,w,h); }
  renderEdges();
  const s=sizeOf(byId(rz.id)); sizeTip(ev,`${s.w} × ${s.h}`);
}
function resizeEnd(){
  els.get(rz.id)?.classList.remove('resizing'); document.body.classList.remove('resizing'); sizeTip(null);
  const changed=rz.ids.some(id=>JSON.stringify(byId(id)?.size)!==JSON.stringify(rz.before.get(id)));
  if(changed) save();
  else if(!rz.moved) renderPanel();
  rz=null;
}
/** Double-click on the grip: default size (the picked nodes too, when it belongs to one of them) */
function resizeReset(n){
  const ids=picked.has(n.id) && picked.size>1 ? [...picked] : [n.id];
  let any=false; for(const id of ids){ const m=byId(id); if(m && setNodeSize(m,null,null)) any=true; }
  if(!any) return;
  renderEdges(); save();
  if(selected && selected.kind==='node' && ids.includes(selected.id)) renderPanel(true);
}
/** The small W × H label next to the pointer while dragging */
function sizeTip(ev,txt){
  let t=$('#sizeTip');
  if(!ev){ if(t) t.hidden=true; return; }
  if(!t){ t=h('div',{id:'sizeTip',class:'sizetip'}); document.body.append(t); }
  t.hidden=false; t.textContent=txt; t.style.left=(ev.clientX+14)+'px'; t.style.top=(ev.clientY+14)+'px';
}

/* ---------- panel: Size W × H + Default size ---------- */
function sizeField(n){
  const s=sizeOf(n), num=(v,min)=>h('input',{type:'number',value:v,min,max:SIZE_MAX,step:SIZE_SNAP});
  const wi=num(s.w,NODE_W), hi=num(s.h,autoH(n));
  const go=()=>{ if(setNodeSize(n,Number(wi.value)||NODE_W,Number(hi.value)||autoH(n))){ renderEdges(); commit(); } const t=sizeOf(n); wi.value=t.w; hi.value=t.h; rb.disabled=!n.size; };
  wi.addEventListener('change',go); hi.addEventListener('change',go);
  const rb=h('button',{type:'button',class:'btn sm',title:'Back to the size every node of this type gets',onclick:()=>{ if(setNodeSize(n,null,null)){ renderEdges(); commit(); } const t=sizeOf(n); wi.value=t.w; hi.value=t.h; rb.disabled=true; }},'Default size');
  rb.disabled=!n.size;
  return lbl('Size (width × height, px)',h('div',{class:'sizerow'},wi,h('span',{},'×'),hi,rb),
    `Drag the corner at the bottom right of the node to change it (several picked nodes: all get the same size). Double-click the corner: default size. Smallest ${NODE_W} × ${autoH(n)}, largest ${SIZE_MAX} × ${SIZE_MAX}, in steps of ${SIZE_SNAP} px. Display only: the backend ignores it.`);
}
