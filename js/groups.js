/* ===================== Groups =====================
 * A named frame around some nodes, for display only: it has no effect on the run (docs/groups.md).
 * state.groups = [{id, name, nodeIds, color?}]; the key is left out when there are none. A node is in one group at most.
 * The frame is computed from its nodes each time the edges are drawn, so it always fits them; only the node list is kept.
 * Selecting several nodes: Shift / Ctrl / Cmd + click toggles a node, a drag on the empty canvas draws a box (docs/selection.md), Ctrl / Cmd + A picks all. */
const GROUP_PAD=14, GROUP_HEAD=8, GROUP_SIDE=34+14;      // GROUP_HEAD: a little room at the top for the ▾ button; the name sits under the frame
      // GROUP_SIDE: the name under a node is wider than the node (132 px)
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

/* ---------- Collapsed groups (docs/groups.md, "Collapse"): the group is drawn as one block, like a node ----------
 * g.collapsed = true. Its nodes are hidden, edges between them are not drawn, edges into / out of the group end on the block.
 * The block sits at the top left corner of its nodes (min x, min y), so it stays where the group was and moves the nodes when dragged.
 * Display only: the nodes keep their places and the nodes / edges in the JSON do not change. */
const GC_W=NODE_W, GC_H=NODE_H;      // the block is a node: same size, the name under it
const GROUP_ICON=svgIcon('<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2" fill="currentColor" fill-opacity=".18"/>');
/** The collapsed group a node is hidden in, or null */
const hiddenIn=id=>{ const g=groupOf(id); return g && g.collapsed ? g : null; };
const isHidden=id=>!!hiddenIn(id);
/** Block of a collapsed group {x, y, w, h}; null when none of its nodes exists */
function collapsedBox(g){
  const ns=g.nodeIds.map(byId).filter(Boolean); if(!ns.length) return null;
  return {x:Math.min(...ns.map(n=>n.x)), y:Math.min(...ns.map(n=>n.y)), w:GC_W, h:GC_H};
}
/** A stand-in node for the block: edges into / out of the group are drawn to it, and Arrange places it like one node */
function groupProxy(g){
  const b=collapsedBox(g); if(!b) return null;
  return {id:'group:'+g.id, type:'group', name:g.name, x:b.x, y:b.y, size:{w:b.w,h:b.h}, meta:{}, gid:g.id};
}
/** Collapse (on = true) or expand a group: one Undo step */
function setCollapsed(id,on){
  const g=groupById(id); if(!g || !!g.collapsed===!!on) return;
  if(on){
    g.collapsed=true;
    for(const i of g.nodeIds) picked.delete(i);
    if(selected && ((selected.kind==='node' && g.nodeIds.includes(selected.id)) || (selected.kind==='edge' && (()=>{ const e=state.edges.find(x=>x.id===selected.id); return e && g.nodeIds.includes(e.from) && g.nodeIds.includes(e.to); })()))) selected={kind:'group',id};
    pullBack(g);
  } else expandGroup(g);
  select(selected && selected.kind==='node' && !byId(selected.id) ? null : selected,'keep'); save();
}
/* ---------- Making room when a group opens (docs/groups.md, "Collapse") ----------
 * The open frame is bigger than the block. Nodes (and other groups, moved whole) that the frame would cover are pushed away:
 * first the group itself moves right / down past what lies left of / above it, then everything right of the block moves right
 * (like inserting a column), then what still lies under the frame moves down. What moved is kept in g.spread (browser only,
 * not exported), so collapsing the group again puts every node that was not moved since back where it was. */
const ROOM_GAP=24, NAME_ROOM=34;      // NAME_ROOM: the group's name under its frame
/** Things that can be in the way: an ungrouped node, or a whole other group. {ids, box:{x,y,w,h}} in canvas coordinates. */
function roomUnits(g){
  const out=[], seen=new Set(g.nodeIds);
  for(const o of groups()) if(o!==g){
    const b=groupBox(o); o.nodeIds.forEach(i=>seen.add(i)); if(!b) continue;
    out.push({ids:o.nodeIds.filter(byId), box:{...b, h:b.h+(o.collapsed?LABEL_ROOM:NAME_ROOM)}});
  }
  for(const n of state.nodes) if(!seen.has(n.id)){ const z=sizeOf(n); out.push({ids:[n.id], box:{x:n.x, y:n.y, w:z.w, h:z.h+LABEL_ROOM}}); }
  return out;
}
const hits=(a,b,p=0)=>a.x<b.x+b.w+p && b.x<a.x+a.w+p && a.y<b.y+b.h+p && b.y<a.y+a.h+p;
function expandGroup(g){
  const blk=collapsedBox(g); delete g.collapsed; delete g.spread;
  const fr=()=>{ const b=groupBox(g); return b && {...b, h:b.h+NAME_ROOM}; };
  if(!blk || !fr()) return;
  const before=new Map(state.nodes.map(n=>[n.id,[n.x,n.y]])), cx=blk.x+blk.w/2, cy=blk.y+blk.h/2;
  const shift=(ids,dx,dy)=>{ for(const i of ids){ const n=byId(i); if(n){ n.x+=dx; n.y+=dy; } } };
  let units=roomUnits(g), F=fr();
  // 1) what lies left of / above the block and under the frame: the group moves right / down past it
  const left=units.filter(u=>hits(u.box,F,ROOM_GAP/2) && u.box.x+u.box.w/2<cx && u.box.y<F.y+F.h);
  const dl=Math.max(0,...left.map(u=>u.box.x+u.box.w+ROOM_GAP-F.x));
  if(dl) shift(g.nodeIds,dl,0);
  F=fr();
  const up=units.filter(u=>hits(u.box,F,ROOM_GAP/2) && u.box.y+u.box.h/2<cy && u.box.x+u.box.w/2>=F.x && u.box.x+u.box.w/2<=F.x+F.w);
  const dt=Math.max(0,...up.map(u=>u.box.y+u.box.h+ROOM_GAP-F.y));
  if(dt) shift(g.nodeIds,0,dt);
  F=fr(); units=roomUnits(g);
  // 2) what lies right of the block and under the frame: everything right of the block moves right by as much
  const rx=blk.x+blk.w+dl, right=units.filter(u=>u.box.x>=rx-ROOM_GAP);
  const dx=Math.max(0,...right.filter(u=>hits(u.box,F,ROOM_GAP/2)).map(u=>F.x+F.w+ROOM_GAP-u.box.x));
  if(dx) right.forEach(u=>shift(u.ids,dx,0));
  // 3) what still lies under the frame (below the block): moved down, with what is below it in the same columns
  units=roomUnits(g);
  const low=units.filter(u=>hits(u.box,F,ROOM_GAP/2));
  const dy=Math.max(0,...low.map(u=>F.y+F.h+ROOM_GAP-u.box.y));
  if(dy){ const top=Math.min(...low.map(u=>u.box.y)); units.filter(u=>u.box.y>=top && u.box.x<F.x+F.w+ROOM_GAP && u.box.x+u.box.w>F.x-ROOM_GAP).forEach(u=>shift(u.ids,0,dy)); }
  const moved={}; for(const n of state.nodes){ const [x,y]=before.get(n.id)||[]; if(x!==n.x || y!==n.y) moved[n.id]=[x,y,n.x,n.y]; }
  if(Object.keys(moved).length){
    g.spread=moved;
    els.forEach(el=>el.classList.add('animating')); $('#groups').classList.add('animating'); state.nodes.forEach(placeNode);
    const t0=performance.now(), st=state; (function tick(){ if(state!==st) return; renderEdges(); if(performance.now()-t0<480) requestAnimationFrame(tick); else { els.forEach(el=>el.classList.remove('animating')); $('#groups').classList.remove('animating'); } })();
  }
}
/** Collapsing again: nodes pushed away when the group opened go back, unless they were moved since */
function pullBack(g){
  const sp=g.spread; delete g.spread; if(!sp) return;
  let n0=0;
  for(const [id,[x0,y0,x1,y1]] of Object.entries(sp)){ const n=byId(id); if(n && n.x===x1 && n.y===y1){ n.x=x0; n.y=y0; n0++; } }
  if(n0){ els.forEach(el=>el.classList.add('animating')); $('#groups').classList.add('animating'); state.nodes.forEach(placeNode);
    setTimeout(()=>{ els.forEach(el=>el.classList.remove('animating')); $('#groups').classList.remove('animating'); },480); }
}
const toggleCollapsed=id=>{ const g=groupById(id); if(g) setCollapsed(id,!g.collapsed); };
/** A hidden node is selected from elsewhere (Notes list, AI Review, Validate, …): its group opens */
function revealNode(id){
  const g=hiddenIn(id); if(!g) return false;
  expandGroup(g); save(); toast(`Group "${g.name}" expanded to show the node`);
  return true;
}
/** Edges into / out of a collapsed group are drawn from / to its block: the ends to draw, or null when the edge lies inside one collapsed group */
function drawnEnds(e){
  const s=byId(e.from), d=byId(e.to); if(!s || !d) return null;
  const gs=hiddenIn(e.from), gd=hiddenIn(e.to);
  if(gs && gs===gd) return null;
  if(!gs && !gd) return {s,d,e,via:false};
  const {points,route,lane,run,...rest}=e;      // bends belong to the hidden end: the edge takes its automatic path to the block
  return {s:gs?groupProxy(gs):s, d:gd?groupProxy(gd):d, e:rest, via:true};
}
/** The edge is drawn to a collapsed block: it can be selected, but not bent or dragged (its bends are kept for when the group opens) */
const viaCollapsed=id=>{ const e=state.edges.find(x=>x.id===id); return !!e && (isHidden(e.from) || isHidden(e.to)); };
/** What Arrange works on: a collapsed group is one node (its block); afterwards its nodes move by as much as the block (arrange.js planLayout) */
function layoutGraph(scope){
  const col=groups().filter(g=>g.collapsed && g.nodeIds.some(byId));
  if(!col.length) return {nodes:state.nodes, edges:state.edges, byId, scope, px:null};
  const px=new Map(), of=new Map();
  for(const g of col){
    const p=groupProxy(g); p.members=g.nodeIds.map(byId).filter(Boolean);
    p.hasStart=p.members.some(n=>n.type==='start'); p.hasEnd=!p.hasStart && p.members.some(n=>n.type==='end'); p.fixed=p.members.some(n=>TYPES[n.type] && TYPES[n.type].fixed);
    px.set(p.id,p); p.members.forEach(n=>of.set(n.id,p));
  }
  const map=id=>of.has(id) ? of.get(id).id : id, nodes=[], put=new Set();
  for(const n of state.nodes){ const p=of.get(n.id); if(!p) nodes.push(n); else if(!put.has(p.id)){ put.add(p.id); nodes.push(p); } }
  const edges=state.edges.filter(e=>map(e.from)!==map(e.to)).map(e=>of.has(e.from)||of.has(e.to) ? {id:e.id, from:map(e.from), to:map(e.to), port:of.has(e.from)?undefined:e.port, inPort:of.has(e.to)?undefined:e.inPort} : e);
  const look=id=>px.get(id)||byId(id);
  return {nodes, edges, byId:look, px, scope:scope && {...scope, ids:new Set([...scope.ids].map(map)), root:scope.root ? map(scope.root) : null}};
}
/** The proxies' new places → their nodes' new places (pos: Map id → {x,y}) */
function layoutUnfold(G,pos){
  if(!G.px) return;
  for(const p of G.px.values()){ const q=pos.get(p.id); if(!q) continue; pos.delete(p.id); const dx=q.x-p.x, dy=q.y-p.y; for(const n of p.members) pos.set(n.id,{x:n.x+dx, y:n.y+dy}); }
}
/** Run view: the block shows how its nodes ran (✓ finished, ✕ failed, ● running, ■ did not finish, ↷ skipped) */
function paintGroupRuns(){
  const m=typeof runView!=='undefined' && runView && runView.m;
  groupEls.forEach((el,id)=>{
    const g=groupById(id), box=el.querySelector('.ngroup-run'); if(!box) return;
    el.classList.remove('run-ok','run-fail','run-running','run-stopped','run-skip');
    const c={ok:0,fail:0,running:0,stopped:0,skip:0};
    if(m && g && g.collapsed) for(const i of g.nodeIds){ const r=m.nodes.get(i); if(r && r.status in c) c[r.status]++; }
    const st=c.fail ? 'fail' : c.running ? 'running' : c.stopped ? 'stopped' : c.ok ? 'ok' : c.skip ? 'skip' : '';
    if(st) el.classList.add('run-'+st);
    const sig=JSON.stringify(c); if(box.dataset.sig===sig) return; box.dataset.sig=sig; box.textContent='';
    const sym={ok:'✓',fail:'✕',running:'●',stopped:'■',skip:'↷'};
    for(const k in c) if(c[k]) box.append(h('span',{class:'gr-'+k,title:`${c[k]} ${RUN_LBL_G[k]}`},`${sym[k]}${c[k]}`));
  });
}
const RUN_LBL_G={ok:'finished', fail:'failed', running:'running', stopped:'did not finish', skip:'skipped'};

/** Frame of a group in canvas coordinates {x, y, w, h}; null when none of its nodes exists. A collapsed group: its block. */
function groupBox(g){
  if(g.collapsed) return collapsedBox(g);
  const b=fitBox(g); if(!b) return null;
  if(g.size){ b.w=Math.max(b.w,g.size.w||0); b.h=Math.max(b.h,g.size.h||0); }      // made bigger by hand: grows right / down from the top left corner
  return b;
}
/** The smallest frame that fits the nodes (with room for their names) */
function fitBox(g){
  let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
  for(const n of g.nodeIds.map(byId)) if(n){
    const s=sizeOf(n);
    x0=Math.min(x0,n.x-GROUP_SIDE); x1=Math.max(x1,n.x+s.w+GROUP_SIDE);
    y0=Math.min(y0,n.y-GROUP_PAD-GROUP_HEAD); y1=Math.max(y1,n.y+s.h+LABEL_ROOM+GROUP_PAD);
  }
  return x0===Infinity ? null : {x:x0, y:y0, w:x1-x0, h:y1-y0};
}
/* ---------- Group size (docs/groups.md, "Size") ----------
 * g.size = {w, h}: the frame made bigger by hand. The frame starts at the top left of its nodes as before and is at least
 * that big; it never gets smaller than its nodes need, so moving a node out still grows it. Snaps to 8 px, up to 4000 px. */
const GSIZE_SNAP=8, GSIZE_MAX=4000;
function setGroupSize(id,w,h){
  const g=groupById(id); if(!g) return;
  const f=fitBox(g); if(!f) return;
  const cl=(v,lo)=>Math.min(GSIZE_MAX,Math.max(lo,Math.round(v/GSIZE_SNAP)*GSIZE_SNAP));
  w=cl(w,f.w); h=cl(h,f.h);
  if(w<=Math.ceil(f.w) && h<=Math.ceil(f.h)) delete g.size; else g.size={w,h};
}
/** pointermove while a grip of the frame is dragged (canvas.js) */
function groupResizeMove(ev){
  const r=drag.gres, k=state.view.k, dx=(ev.clientX-drag.sx)/k, dy=(ev.clientY-drag.sy)/k;
  setGroupSize(r.id, r.kind==='s' ? r.w0 : r.w0+dx, r.kind==='e' ? r.h0 : r.h0+dy);
  renderEdges();
}

function mkGroupEl(){
  const el=document.createElement('div'); el.className='ngroup';
  // only the ▾ (collapse) is on the frame; name, colour, ungroup and the rest are in the group panel (click the frame)
  el.innerHTML='<button class="ngroup-fold" data-act="fold" title="Collapse: show the group as one block"></button>'+
    '<div class="ngrip" data-gr="e" title="Drag to make the frame wider"></div><div class="ngrip" data-gr="s" title="Drag to make the frame taller"></div>'+
    '<div class="ngrip" data-gr="se" title="Drag to resize the frame · double-click: fit its nodes"></div>'+
    '<div class="ngroup-head"><span class="ngroup-name" title="Double-click to rename"></span><small class="ngroup-sub"></small></div>'+
    '<div class="ngroup-node"><div class="gport in"></div><div class="ic">'+GROUP_ICON+'</div><span class="gcount"></span><span class="gnote" hidden>🗒</span>'+
    '<span class="ngroup-run"></span><button class="gexp" data-act="fold" title="Expand: show the nodes of this group again (or double-click)">▸</button>'+
    '<div class="gport out"></div><div class="lbl"><b></b><small></small></div></div>';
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
    const col=!!g.collapsed, ns=g.nodeIds.map(byId).filter(Boolean);
    el.classList.toggle('collapsed', col);
    el.classList.toggle('picked', col && picked.size>0 && ns.every(n=>picked.has(n.id)));
    const sub=el.querySelector('.ngroup-sub'), st=`${ns.length} node${ns.length===1?'':'s'}`; if(sub.textContent!==st) sub.textContent=st;
    const fb=el.querySelector('.ngroup-fold'), ft=col ? '▸' : '▾';
    if(fb.textContent!==ft){ fb.textContent=ft; fb.title=col ? 'Expand: show the nodes of this group again (or double-click the block)' : 'Collapse: show the group as one block, like a node'; }
    if(col){
      const nt=ns.filter(n=>String(n.note||'').trim()).length, ids=new Set(ns.map(n=>n.id));
      el.querySelector('.gcount').textContent=ns.length;
      el.querySelector('.ngroup-node .lbl b').textContent=g.name;
      el.querySelector('.ngroup-node .lbl small').textContent=`Group · ${ns.length} node${ns.length===1?'':'s'}`;
      const ne=el.querySelector('.gnote'); ne.hidden=!nt; ne.title=nt ? `${nt} node${nt===1?' has a note':'s have notes'}` : '';
      el.querySelector('.gport.in').hidden=!state.edges.some(e=>ids.has(e.to) && !ids.has(e.from));      // a dot only where an edge comes in / goes out
      el.querySelector('.gport.out').hidden=!state.edges.some(e=>ids.has(e.from) && !ids.has(e.to));
      el.title=`${g.name} (collapsed): ${ns.map(n=>n.name||n.id).join(', ')}\nClick: group settings · double-click or ▸: expand · drag: move all its nodes`;
    } else el.removeAttribute('title');
  }
  groupEls.forEach((el,id)=>{ if(!live.has(id)){ el.remove(); groupEls.delete(id); } });
  for(const id of picked) if(!byId(id)) picked.delete(id);
  els.forEach((el,id)=>{ el.classList.toggle('picked',picked.has(id)); el.classList.toggle('gc-hidden',isHidden(id)); });
  paintPickedEdges(); syncGroupBtn(); if(typeof syncLayoutBtn==='function') syncLayoutBtn(); paintGroupRuns(); syncGroupPanel();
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
function setGroupColor(id,c){
  const g=groupById(id); if(!g) return;
  if(!c || c===GROUP_COLORS[0]) delete g.color; else g.color=c;
  renderGroups(); save();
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
  const w=toWorld(ev.clientX,ev.clientY), grip=!g.collapsed && ev.target.closest('.ngrip');
  if(grip){      // a grip: change the size of the frame
    const b=groupBox(g);
    drag={group:g.id, sx:ev.clientX, sy:ev.clientY, moved:false, gres:{id:g.id, kind:grip.dataset.gr, w0:b.w, h0:b.h}};
    gel.classList.add('resizing'); ev.preventDefault(); return true;
  }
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
    const hg=hiddenIn(n.id), r=hg ? collapsedBox(hg) : {x:n.x, y:n.y, ...sizeOf(n)};      // a node of a collapsed group is picked with its block
    if(touch ? r.x<b.x && r.x+r.w>a.x && r.y<b.y && r.y+r.h>a.y : r.x>=a.x && r.x+r.w<=b.x && r.y>=a.y && r.y+r.h<=b.y) picked.add(n.id);
  }
  els.forEach((el,id)=>el.classList.toggle('picked',picked.has(id)));
  groupEls.forEach((el,id)=>{ const g=groupById(id); el.classList.toggle('picked', !!g && !!g.collapsed && picked.size>0 && g.nodeIds.filter(byId).every(i=>picked.has(i))); });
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
  return groups().map(g=>({GroupId:g.id, Name:g.name, NodeIds:g.nodeIds.filter(i=>byId(i)), ...(g.color?{Color:g.color}:{}), ...(g.collapsed?{Collapsed:true}:{}), ...(g.size?{Size:{Width:g.size.w, Height:g.size.h}}:{})})).filter(g=>g.NodeIds.length);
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
    if(v('Collapsed','collapsed')===true) g.collapsed=true;      // shown as one block (display only)
    const sz=v('Size','size'), sw=sz && Number(sz.Width??sz.width??sz.w), sh=sz && Number(sz.Height??sz.height??sz.h);
    if(sz && typeof sz==='object' && Number.isFinite(sw) && Number.isFinite(sh) && sw>0 && sh>0) g.size={w:Math.min(GSIZE_MAX,Math.round(sw)), h:Math.min(GSIZE_MAX,Math.round(sh))};      // made bigger by hand
    if(x.spread && typeof x.spread==='object' && !Array.isArray(x.spread)){      // browser only (saved state): what opening it pushed away
      const sp={}; for(const [k,a] of Object.entries(x.spread)) if(Array.isArray(a) && a.length===4 && a.every(Number.isFinite) && byId(k)) sp[k]=a;
      if(Object.keys(sp).length) g.spread=sp;
    }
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
  else if(act==='fold') toggleCollapsed(id);
});
$('#groups').addEventListener('dblclick',ev=>{
  const el=ev.target.closest('.ngroup'); if(!el || ev.target.closest('[data-act],input')) return;
  const g=groupById(el.dataset.id);
  if(g && ev.target.closest('.ngrip')){ if(g.size){ delete g.size; renderEdges(); save(); } return; }      // double-click a grip: the frame fits its nodes again
  if(ev.target.closest('.ngroup-name')) renameGroup(el.dataset.id);
  else if(g && g.collapsed) setCollapsed(g.id,false);      // double-click the block: open it
  else if(ev.target.closest('.ngroup-head')) renameGroup(el.dataset.id);
});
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

/* ---------- The group panel: a click on a frame or a collapsed block opens it on the right, like a node's ----------
 * Name, colour, view (expanded / collapsed), its nodes (click = open the node, Take out), Arrange group, Ungroup. */
let panelGroup=null, groupSig='';
function renderGroupPanel(g,force){
  if(!force && panelGroup===g.id && !panel.hidden){ syncGroupPanel(); return; }
  acClose(); markScopes(null);
  panelId=null; curNode=null; panelEdge=null; panelGroup=g.id; panel.hidden=false;
  buildGroupPanel(g); pbody.scrollTop=0;
}
/** Called each time the frames are drawn: keep the group panel in step (rebuilt only when what it shows changed), close it when the group is gone */
function syncGroupPanel(){
  if(!panelGroup || panel.hidden) return;
  const g=groupById(panelGroup); if(!g){ hidePanel(); return; }
  if(!(selected && selected.kind==='group' && selected.id===g.id)){ panelGroup=null; return; }
  if(groupPanelSig(g)===groupSig) return;
  if(pbody.contains(document.activeElement) && document.activeElement.matches('input[type=text]')) return;      // typing the name
  const st=pbody.scrollTop; buildGroupPanel(g); pbody.scrollTop=st;
}
function groupPanelSig(g){
  const m=typeof runView!=='undefined' && runView && runView.m, b=groupBox(g);
  return JSON.stringify([g.name,g.color||'',!!g.collapsed,b ? [Math.round(b.w),Math.round(b.h)] : 0,!!g.size,g.nodeIds.map(byId).filter(Boolean).map(n=>[n.id,n.name,n.type,!!String(n.note||'').trim(),m && m.nodes.get(n.id) ? m.nodes.get(n.id).status : ''])]);
}
function buildGroupPanel(g){
  groupSig=groupPanelSig(g);
  const id=g.id, ns=g.nodeIds.map(byId).filter(Boolean), m=typeof runView!=='undefined' && runView && runView.m;
  panel.classList.add('edgemode','groupmode');
  $('#panelTitle').textContent=g.name; $('#panelSub').textContent='Group config'; $('#panelIc').innerHTML=GROUP_ICON; $('#panelDup').hidden=true;
  panel.style.setProperty('--c',g.color||GROUP_COLORS[0]);
  pbody.textContent='';
  const row=(label,ctl,hint)=>h('div',{class:'erow'},h('span',{class:'elbl'},label),ctl,hint?h('small',{class:'ehint'},hint):null);
  const nm=h('input',{type:'text',value:g.name,maxLength:80,spellcheck:'false','aria-label':'Group name'});
  const commit=()=>{ const v=nm.value.trim(), x=groupById(id); if(!x) return; if(!v){ nm.value=x.name; return; } if(v!==x.name){ x.name=v; renderGroups(); save(); } };
  nm.addEventListener('change',commit); nm.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); nm.blur(); } });
  const sw=h('div',{class:'eswatch',role:'group'},...GROUP_COLORS.map((c,i)=>{
    const b=h('button',{type:'button',class:'eswb',title:['Gray','Red','Blue','Green','Orange','Purple'][i],'aria-label':['Gray','Red','Blue','Green','Orange','Purple'][i]+' colour','aria-pressed':String((g.color||GROUP_COLORS[0])===c),onclick:()=>setGroupColor(id,c)});
    b.style.setProperty('--sw',c); return b;
  }));
  const view=h('div',{class:'eseg',role:'group'},
    h('button',{type:'button',class:'esegb gview','aria-pressed':String(!g.collapsed),title:'Show every node of the group in its frame',onclick:()=>setCollapsed(id,false)},'Expanded'),
    h('button',{type:'button',class:'esegb gview','aria-pressed':String(!!g.collapsed),title:'Show the group as one block, like a node',onclick:()=>setCollapsed(id,true)},'Collapsed'));
  pbody.append(sec('General',[
    row('Name',nm), row('Color',sw),
    row('View',view,g.collapsed ? 'Its nodes are hidden; edges into and out of the group end on the block. Double-click the block to expand it.' : 'Collapsed shows the group as one block, like a node. Nothing in the exported nodes and edges changes.'),
    g.collapsed ? null : groupSizeRow(g,row),
    row('GroupId',h('input',{type:'text',value:g.id,disabled:true}))
  ]));
  const sym={ok:'✓',fail:'✕',running:'●',stopped:'■',skip:'↷'};
  const list=h('div',{class:'glist'},...ns.map(n=>{
    const r=m && m.nodes.get(n.id), cfg=TYPES[n.type]||{};
    const ic=h('span',{class:'gic'}); ic.innerHTML=cfg.icon||''; ic.style.setProperty('--c',cfg.color||'#666e75');
    return h('div',{class:'gitem'},
      h('button',{type:'button',class:'linkbtn enode',title:'Open this node'+(g.collapsed?' (the group expands)':''),onclick:()=>select({kind:'node',id:n.id})},ic,nodeTitle(n),h('code',{},n.id)),
      String(n.note||'').trim() ? h('span',{class:'gmark',title:String(n.note).trim().slice(0,300)},'🗒') : null,
      r && sym[r.status] ? h('span',{class:'gmark gr-'+r.status,title:RUN_LBL_G[r.status]},sym[r.status]) : null,
      h('button',{type:'button',class:'btn sm gout',title:'Take this node out of the group (it stays on the canvas)',onclick:()=>{ if(ns.length===1) return ungroup(id); takeOut([n.id]); }},'Take out'));
  }));
  pbody.append(sec(`Nodes (${ns.length})`,[list]));
  const acts=h('div',{class:'ebtns wrap'},
    h('button',{type:'button',class:'btn sm',title:'Copy the group: its nodes (new nodeIds), the edges between them and its settings, placed below it (Ctrl+D)',onclick:()=>duplicateGroup(id)},'Duplicate'),
    g.collapsed ? null : h('button',{type:'button',class:'btn sm',title:'Arrange only the nodes of this group. The rest does not move',onclick:()=>{ select({kind:'group',id},'keep'); autoLayout(); }},'Arrange group'),
    h('button',{type:'button',class:'btn sm',title:'Fit the view',onclick:()=>{ if(typeof fit==='function') fit(); }},'Fit view'));
  pbody.append(sec('Actions',[acts]),
    h('div',{class:'edel'},h('button',{type:'button',class:'btn danger',title:'Remove the frame. The nodes stay where they are (Delete key)',onclick:()=>ungroup(id)},'Ungroup')));
}

/** The Size row of the group panel: width x height of the frame, Fit nodes */
function groupSizeRow(g,row){
  const id=g.id, b=groupBox(g), f=fitBox(g); if(!b || !f) return null;
  const inp=(v,lab)=>h('input',{type:'number',min:String(Math.ceil(lab==='Width'?f.w:f.h)),max:String(GSIZE_MAX),step:String(GSIZE_SNAP),value:String(Math.round(v)),'aria-label':'Frame '+lab.toLowerCase(),title:`${lab} of the frame (px). It cannot be smaller than its nodes need (${Math.ceil(lab==='Width'?f.w:f.h)} px)`});
  const wi=inp(b.w,'Width'), hi=inp(b.h,'Height');
  const go=()=>{ const w=Number(wi.value), hh=Number(hi.value); if(!Number.isFinite(w) || !Number.isFinite(hh)) return; setGroupSize(id,w,hh); renderEdges(); save(); };
  wi.addEventListener('change',go); hi.addEventListener('change',go);
  const fitB=h('button',{type:'button',class:'btn sm',disabled:!g.size,title:'The frame fits its nodes again (or double-click the grip at its bottom right)',onclick:()=>{ const x=groupById(id); if(x && x.size){ delete x.size; renderEdges(); save(); } }},'Fit nodes');
  return row('Size',h('div',{class:'sizerow'},wi,h('span',{},'×'),hi,fitB),'Drag the edges or the bottom right corner of the frame to resize it.');
}

/* ---------- Duplicate a group (Ctrl/Cmd+D with a frame or a collapsed block selected, or Duplicate in the group panel) ----------
 * The copy has its nodes (new nodeIds, " (copy)" names, config, notes, sizes), the edges between them, and the group's settings
 * (name + " (copy)", colour, size, collapsed). Edges into / out of the group are not copied. References between its nodes
 * (nodes.<nodeId>), Loop bodies and Merge branches point at the copies (placeClip). It goes 40 px right and down of the group,
 * like a duplicated node. Start is not copied. One Undo step. Ctrl/Cmd+C on a selected group copies it the same way; Ctrl/Cmd+V pastes it at the pointer. */
/** The settings a copy of the group takes (Ctrl+C / Ctrl+D) */
const groupClip=g=>({name:g.name, ...(g.color?{color:g.color}:{}), ...(g.size?{size:{...g.size}}:{}), ...(g.collapsed?{collapsed:true}:{})});
/** A new group around the pasted / duplicated nodes, with the copied settings; name + " (copy)" */
function groupFromClip(gc,made){
  let k=groups().length+1; while(groups().some(x=>x.id===`group-${k}`)) k++;
  const ids=new Set(made.map(n=>n.id));
  const c={id:`group-${k}`, name:(gc.name+' (copy)').slice(0,80), nodeIds:made.map(n=>n.id)};
  if(gc.color) c.color=gc.color; if(gc.size) c.size={...gc.size}; if(gc.collapsed) c.collapsed=true;
  state.groups=[...groups().map(g=>({...g,nodeIds:g.nodeIds.filter(i=>!ids.has(i))})).filter(g=>g.nodeIds.length),c];
  picked.clear();
  return c;
}
function duplicateGroup(id){
  const g=groupById(id); if(!g) return;
  const ids=g.nodeIds.filter(byId), clip=clipOf(ids);
  if(!clip.nodes.length) return toast('This group only holds Start, which cannot be duplicated','err');
  const made=placeClip(clip,{x:40,y:40},{keep:true}); if(!made.length) return;      // right next to the group, like Ctrl+D on a node
  const c=groupFromClip(groupClip(g),made);
  picked.clear();
  if(typeof actTag==='function') actTag('user','group.duplicate',`Duplicate group "${g.name}"`);
  select({kind:'group',id:c.id},'keep'); if(!panel.hidden) renderPanel(true);
  save();
  const ne=state.edges.filter(e=>c.nodeIds.includes(e.from) && c.nodeIds.includes(e.to)).length;
  toast(`Duplicated group "${g.name}": ${made.length} node${made.length>1?'s':''}${ne?` and ${ne} edge${ne>1?'s':''}`:''}${clip.hadStart?' (Start is not copied)':''}`,'ok');
  return c;
}
