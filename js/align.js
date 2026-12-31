/* ===================== Align and distribute (docs/align.md) =====================
 * Like draw.io / Figma: line up the selected nodes on one side or their centre, or space them evenly.
 * Works on: several picked nodes (box, Shift+click, Ctrl/Cmd+A), or the nodes of a selected open group frame.
 * A collapsed group is one block: its nodes move together. Nodes of an open group move one by one (the frame follows).
 * Reference: the box around everything selected. Distribute: equal gaps between the boxes (works with nodes of
 * different sizes); the first and the last stay. Each action is one Undo step and one entry in the activity log.
 * Only node positions change (the exported JSON shape is the same). */
const ALIGN_ICONS={
  left:   svgIcon('<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/>'),
  center: svgIcon('<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'),
  right:  svgIcon('<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="10" y="14" width="7" height="4" rx="1"/>'),
  top:    svgIcon('<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="7" rx="1"/>'),
  middle: svgIcon('<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'),
  bottom: svgIcon('<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="10" width="4" height="7" rx="1"/>'),
  hdist:  svgIcon('<path d="M3 4v16M21 4v16"/><rect x="6" y="8" width="4" height="8" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>'),
  vdist:  svgIcon('<path d="M4 3h16M4 21h16"/><rect x="8" y="6" width="8" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>'),
};
/** The actions, in menu order. key: Alt+Shift+key (ev.code, so it works with any keyboard layout and on a Mac) */
const ALIGN_ACTS=[
  {id:'left',   label:'Align left',             key:'L', min:2},
  {id:'center', label:'Align center',           key:'C', min:2, tip:'centres on one vertical line'},
  {id:'right',  label:'Align right',            key:'R', min:2},
  {id:'top',    label:'Align top',              key:'T', min:2},
  {id:'middle', label:'Align middle',           key:'M', min:2, tip:'centres on one horizontal line'},
  {id:'bottom', label:'Align bottom',           key:'B', min:2},
  {id:'hdist',  label:'Distribute horizontally', key:'H', min:3, tip:'equal gaps from left to right; the leftmost and rightmost stay'},
  {id:'vdist',  label:'Distribute vertically',   key:'V', min:3, tip:'equal gaps from top to bottom; the top and bottom ones stay'},
];
const DIST_MIN_GAP={x:40, y:LABEL_ROOM+16};      // when the boxes do not fit between the first and the last (the name sits under a node)

/** What the tools move now: [{ns:[nodes], x, y, w, h, name}]. A collapsed group is one item (its block). */
function alignUnits(){
  let ids=groupTargets();
  if(ids.length<2){ const g=selGroup(); if(g && !g.collapsed) ids=g.nodeIds.filter(byId); }
  const out=[], seen=new Set();
  for(const id of ids){
    if(seen.has(id)) continue;
    const hg=hiddenIn(id);
    if(hg){ const b=collapsedBox(hg), ns=hg.nodeIds.map(byId).filter(Boolean); ns.forEach(n=>seen.add(n.id)); if(b) out.push({ns, ...b, name:hg.name}); continue; }
    const n=byId(id); if(!n) continue; seen.add(id);
    const s=sizeOf(n); out.push({ns:[n], x:n.x, y:n.y, w:s.w, h:s.h, name:n.name});
  }
  return out;
}
/** Where each item goes for action `id`: [{u, x, y}]; plus `spread` when Distribute had no room and went past the last one */
function alignPlan(id,us){
  const x0=Math.min(...us.map(u=>u.x)), y0=Math.min(...us.map(u=>u.y)), x1=Math.max(...us.map(u=>u.x+u.w)), y1=Math.max(...us.map(u=>u.y+u.h));
  const r=Math.round, put=(u,x,y)=>({u, x:r(x), y:r(y)});
  switch(id){
    case 'left':   return {moves:us.map(u=>put(u,x0,u.y))};
    case 'right':  return {moves:us.map(u=>put(u,x1-u.w,u.y))};
    case 'center': return {moves:us.map(u=>put(u,(x0+x1)/2-u.w/2,u.y))};
    case 'top':    return {moves:us.map(u=>put(u,u.x,y0))};
    case 'bottom': return {moves:us.map(u=>put(u,u.x,y1-u.h))};
    case 'middle': return {moves:us.map(u=>put(u,u.x,(y0+y1)/2-u.h/2))};
  }
  // distribute: order by centre (then by the other axis, so the order does not depend on how they were picked)
  const h=id==='hdist', P=h?'x':'y', Q=h?'y':'x', S=h?'w':'h';
  const ord=[...us].sort((a,b)=>(a[P]+a[S]/2)-(b[P]+b[S]/2) || a[Q]-b[Q]);
  const start=Math.min(...ord.map(u=>u[P])), end=Math.max(...ord.map(u=>u[P]+u[S]));
  const sum=ord.reduce((t,u)=>t+u[S],0); let gap=(end-start-sum)/(ord.length-1), spread=false;
  if(gap<DIST_MIN_GAP[P]*.25){ gap=DIST_MIN_GAP[P]; spread=true; }      // they do not fit: a fixed gap, going on past the last one
  let at=start; const moves=[];
  for(const u of ord){ moves.push(h ? put(u,at,u.y) : put(u,u.x,at)); at+=u[S]+gap; }
  return {moves, spread, gap:r(gap)};
}
/** Run an action on the current selection: one Undo step */
function alignRun(id){
  const act=ALIGN_ACTS.find(a=>a.id===id); if(!act) return;
  if(drag||conn||pan||ed||mq||rz) return;      // not while something is being dragged
  nudgeFlush();      // arrow-key moves just before: their own Undo step
  const us=alignUnits();
  if(us.length<act.min) return toast(act.min===2
    ? 'Select at least 2 nodes first: drag a box around them on the empty canvas, or Shift+click them'
    : 'Distribute needs at least 3 selected nodes (the first and the last stay, the ones between are spaced evenly)');
  const {moves,spread,gap}=alignPlan(id,us), box=u=>({x0:u.x, y0:u.y, x1:u.x+u.w, y1:u.y+u.h+LABEL_ROOM});
  const over=(a,b)=>a.x0<b.x1 && b.x0<a.x1 && a.y0<b.y1 && b.y0<a.y1;
  const pairs=ls=>{ let c=0; for(let i=0;i<ls.length;i++) for(let j=i+1;j<ls.length;j++) if(over(ls[i],ls[j])) c++; return c; };
  const before=pairs(us.map(box));
  let moved=0;
  for(const m of moves){
    const dx=m.x-m.u.x, dy=m.y-m.u.y; if(!dx && !dy) continue;
    moved++; for(const n of m.u.ns){ n.x+=dx; n.y+=dy; }
  }
  if(!moved) return toast(`${act.label}: the selected nodes are already in place`);
  const after=pairs(moves.map(m=>box({...m.u, x:m.x, y:m.y})));
  const notes=[`${act.label}: ${moved} of ${us.length} moved.`];
  if(spread) notes.push(`They did not fit between the ${id==='hdist'?'leftmost and rightmost':'top and bottom'} ones, so they are ${gap} px apart and the last one moved ${id==='hdist'?'right':'down'}.`);
  if(after>before) notes.push(`⚠ Some nodes now lie on top of each other. Use ${id==='left'||id==='center'||id==='right'?'Distribute vertically':'Distribute horizontally'}, move them, or press Undo (Ctrl+Z).`);
  toast(notes.join('\n'), after>before ? 'err' : undefined);
  els.forEach(el=>el.classList.add('animating')); $('#groups').classList.add('animating');      // frames glide with their nodes, as in Arrange
  state.nodes.forEach(placeNode);
  actTag('user','align',`${act.label} (${us.length} selected)`);      // js/activity-log.js
  const st=state, t0=performance.now();
  (function tick(){ if(state!==st) return; renderEdges(); if(performance.now()-t0<360) requestAnimationFrame(tick); else { els.forEach(el=>el.classList.remove('animating')); $('#groups').classList.remove('animating'); renderEdges(); } })();
  save(); syncAlignMenu();
}

/* ---------- The Align button and its menu (bottom right, next to Arrange) ---------- */
function alignMenuEl(){
  let m=$('#alignMenu'); if(m) return m;
  m=document.createElement('div'); m.id='alignMenu'; m.setAttribute('role','menu'); m.hidden=true;
  const mac=/Mac|iPhone|iPad/.test(navigator.platform||''), mod=mac?'⌥⇧':'Alt+Shift+';
  ALIGN_ACTS.forEach((a,i)=>{
    if(i===6) m.appendChild(Object.assign(document.createElement('div'),{className:'sep'}));
    const b=document.createElement('button'); b.type='button'; b.dataset.align=a.id; b.setAttribute('role','menuitem');
    b.title=a.label+(a.tip?` (${a.tip})`:'')+` · ${mod}${a.key}`;
    b.innerHTML=`<span class="ic">${ALIGN_ICONS[a.id]}</span><span class="lb">${a.label}</span><kbd>${mod}${a.key}</kbd>`;
    b.onclick=ev=>{ ev.stopPropagation(); alignRun(a.id); };
    m.appendChild(b);
  });
  m.addEventListener('pointerdown',ev=>ev.stopPropagation());      // the canvas below must not start a box or let go of the selection
  canvas.appendChild(m);
  return m;
}
function openAlignMenu(on){
  const m=alignMenuEl(), b=$('#btnAlign'); on=on ?? m.hidden;
  m.hidden=!on; if(b) b.setAttribute('aria-expanded',String(on));
  if(on){
    syncAlignMenu();
    const r=canvas.getBoundingClientRect(), br=b.getBoundingClientRect();
    m.style.right=Math.max(8,r.right-br.right)+'px'; m.style.bottom=Math.max(8,r.bottom-br.top+6)+'px';
  }
}
/** Enable what fits the selection: called whenever the selection changes (syncLayoutBtn) */
function syncAlignMenu(){
  const n=alignUnits().length, b=$('#btnAlign');
  if(b){
    b.disabled=n<2; b.textContent=n>1 ? `Align (${n}) ▾` : 'Align ▾';
    b.title=n>1 ? `Align or space evenly the ${n} selected ${n===1?'item':'items'} (Alt+Shift+L / C / R / T / M / B, H / V)` : 'Select 2 or more nodes (drag a box on the empty canvas, or Shift+click), then align them or space them evenly';
  }
  const m=$('#alignMenu'); if(!m) return;
  if(n<2 && !m.hidden) openAlignMenu(false);
  m.querySelectorAll('button[data-align]').forEach(x=>{ x.disabled=n<ALIGN_ACTS.find(a=>a.id===x.dataset.align).min; });
}
(function(){
  const b=$('#btnAlign'); if(!b) return;
  b.onclick=ev=>{ ev.stopPropagation(); openAlignMenu(); };
  document.addEventListener('pointerdown',ev=>{ const m=$('#alignMenu'); if(m && !m.hidden && !m.contains(ev.target) && ev.target!==b) openAlignMenu(false); },true);
  window.addEventListener('keydown',ev=>{
    const m=$('#alignMenu');
    if(ev.key==='Escape' && m && !m.hidden){ openAlignMenu(false); ev.stopImmediatePropagation(); return; }      // Esc closes the menu first; the selection stays
    if(!ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey) return;
    if(document.body.classList.contains('tab-agents') || document.body.classList.contains('tab-envs')) return;
    if(['#exp','#imp','#lib'].some(s=>$(s) && !$(s).hidden)) return;
    const t=ev.target; if(t && t.closest && t.closest('input,textarea,select,[contenteditable]')) return;
    const a=ALIGN_ACTS.find(x=>ev.code==='Key'+x.key); if(!a) return;
    ev.preventDefault(); alignRun(a.id);
  },true);
})();

/* ---------- Move with the arrow keys (docs/align.md, "Arrow keys") ----------
 * Selected nodes (picked, one selected node, or a selected group frame / collapsed block: its nodes) move 1 px per press,
 * 10 px with Shift. A run of presses close together is one Undo step: the step is taken NUDGE_MS after the last press,
 * or at once when anything else is pressed or clicked. */
const NUDGE_STEP=1, NUDGE_BIG=10, NUDGE_MS=700;
let nudge=null;      // {timer, ids} while a run of presses is open
/** Node ids the arrow keys move now */
function nudgeIds(){
  const out=new Set(), add=id=>{ const hg=hiddenIn(id); if(hg) hg.nodeIds.filter(byId).forEach(i=>out.add(i)); else if(byId(id)) out.add(id); };
  groupTargets().forEach(add);
  if(!out.size){ const g=selGroup(); if(g) g.nodeIds.filter(byId).forEach(i=>out.add(i)); }
  return [...out];
}
function nudgeFlush(){
  if(!nudge) return;
  clearTimeout(nudge.timer); const n=nudge.ids.length; nudge=null;
  actTag('user','node.move',`Moved with the arrow keys (${n} node${n===1?'':'s'})`);      // js/activity-log.js
  save();
}
function nudgeBy(dx,dy){
  const ids=nudgeIds(); if(!ids.length) return false;
  if(nudge && nudge.ids.join()!==ids.join()) nudgeFlush();      // other nodes: a new step
  for(const id of ids){ const n=byId(id); n.x+=dx; n.y+=dy; placeNode(n); }
  renderEdges();
  if(!nudge) nudge={ids};
  clearTimeout(nudge.timer); nudge.timer=setTimeout(nudgeFlush,NUDGE_MS);
  return true;
}
(function(){
  const DIRS={ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
  window.addEventListener('keydown',ev=>{
    const d=DIRS[ev.key];
    if(!d){ if(nudge && !['Shift','Alt','Control','Meta'].includes(ev.key)) nudgeFlush(); return; }      // Ctrl+Z, Delete, …: the run of presses is one step first
    if(ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if(document.body.classList.contains('tab-agents') || document.body.classList.contains('tab-envs')) return;
    if(['#exp','#imp','#lib','#crl'].some(s=>$(s) && !$(s).hidden)) return;
    const t=ev.target; if(t && t.closest && t.closest('input,textarea,select,[contenteditable],[role=separator],[role=menu],dialog')) return;      // typing, the panel grip, the Align menu
    if(drag||conn||pan||ed||mq||rz) return;
    const s=ev.shiftKey ? NUDGE_BIG : NUDGE_STEP;
    if(nudgeBy(d[0]*s,d[1]*s)) ev.preventDefault();      // no page scroll
  },true);
  window.addEventListener('pointerdown',()=>nudgeFlush(),true);
  window.addEventListener('blur',()=>nudgeFlush());
})();
