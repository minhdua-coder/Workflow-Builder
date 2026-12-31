/* ===================== Canvas interaction ===================== */
let drag=null, conn=null, pan=null;
let pendingFocus=null;      // {id, idx}: after connecting from a Switch, the panel focuses the label of the new case

let spaceDown=false;         // Space held: a left drag anywhere on the canvas pans (docs/selection.md)
let touchBox=0;              // touch: timer of the long press that turns a one-finger pan into a selection box
function startPan(ev){
  pan={sx:ev.clientX, sy:ev.clientY, vx:state.view.x, vy:state.view.y, btn:ev.button, moved:false};
  canvas.classList.add('panning'); ev.preventDefault();
}

canvas.addEventListener('pointerdown', ev=>{
  if(ed || drag || conn || pan || mq || rz) return;     // ed: a second finger must not start anything while an edge is being dragged
  const t=ev.target;
  if(t.closest('#edgeBar') || t.closest('#tools')) return;      // the buttons at the bottom right (Group, Fit, …) keep the selection
  if(t.closest('input,textarea,select')) return;                // typing a group name
  // 0) pan: middle or right button anywhere, or Space + left button (like draw.io). The selection stays.
  if(ev.button===1 || ev.button===2 || (ev.button===0 && spaceDown)){ startPan(ev); return; }
  if(ev.button!==0) return;

  // 0b) the grip at the bottom right corner of a node: resize it (js/node-size.js)
  const grip=t.closest('.rsz');
  if(grip && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey){ resizeStart(ev,byId(grip.closest('.node').dataset.id)); return; }
  // 0c) the 🗒 mark of a node with a note: open the node at its Note box (js/node-note.js)
  const nm=t.closest('.nnote');
  if(nm && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey){ openNote(nm.closest('.node').dataset.id); ev.preventDefault(); return; }
  // 1) start connecting from a dot
  const port=t.closest('.port');
  if(port){
    const node=byId(port.closest('.node').dataset.id);
    const side=port.dataset.side;       // 'in' | 'out' (done) | 'loop'
    if(hasCases(node) && side==='out' && port.classList.contains('used')){   // each dot connects to only 1 node
      toast(isIf(node) ? `The ${port.dataset.port==='default' ? 'false' : 'true'} output is already connected to a node.\nEach output of If/Else connects to one node.` : port.dataset.port==='default' ? 'The default output is already connected to a node.' : 'This output is already connected to a node.\nDrag from the empty dot below to add another.','err');
      select({kind:'node',id:node.id},'hide'); ev.preventDefault(); return;
    }
    if(hasInputs(node) && side==='in' && port.classList.contains('used')){
      toast('This input is already connected to a node.\nDrag from the empty dot to add another branch.','err');
      select({kind:'node',id:node.id},'hide'); ev.preventDefault(); return;
    }
    const pnum=port.dataset.port==='default' ? 'default' : port.dataset.port!=null ? Number(port.dataset.port) : undefined;
    const p=portPos(node,side,pnum);
    conn={from:node.id, side, port:pnum, p};
    document.body.classList.add('connecting');
    select({kind:'node',id:node.id},'hide');      // dragging from a dot: do not open / close the panel so it doesn't cover the canvas
    updatePreview(ev);
    ev.preventDefault(); return;
  }
  // 2) delete a node
  if(t.closest('.del')){ removeNode(t.closest('.node').dataset.id); return; }
  // 3) drag a node
  const nodeEl=t.closest('.node');
  if(nodeEl){
    const n=byId(nodeEl.dataset.id), w=toWorld(ev.clientX,ev.clientY);
    if(ev.shiftKey||ev.ctrlKey||ev.metaKey){ togglePick(n.id); ev.preventDefault(); return; }     // Shift / Ctrl / Cmd + click: select several nodes (groups.js)
    const many=picked.has(n.id) && picked.size>1;     // dragging one of several picked nodes moves them all
    if(!many) picked.clear();
    drag={id:n.id, ox:w.x-n.x, oy:w.y-n.y, sx:ev.clientX, sy:ev.clientY, moved:false};
    if(many) Object.assign(drag,{wx:w.x, wy:w.y, multi:[...picked].map(byId).filter(Boolean).map(m=>({n:m,x:m.x,y:m.y}))});
    nodeEl.classList.add('dragging');
    select({kind:'node',id:n.id},'keep');          // the panel only changes on release without dragging (see pointerup)
    ev.preventDefault(); return;
  }
  // 4) handles of the selected edge / select an edge / drag the line to bend it
  const eh=t.closest('[data-eh]'), se=selEdge();
  if(eh || t.closest('[data-case-edge]') || t.closest('[data-edge]')) picked.clear();      // an edge is clicked: the picked nodes are let go
  if(eh && se){ const i=eh.getAttribute('data-i'); edgeDragStart(ev,se.id,eh.getAttribute('data-eh'), eh.getAttribute('data-eh')==='end' ? i : Number(i)); ev.preventDefault(); return; }
  const pill=t.closest('[data-case-edge]');
  if(pill){ edgeDragStart(ev,pill.getAttribute('data-case-edge'),'label',0,true); ev.preventDefault(); return; }
  const hit=t.closest('[data-edge]');
  if(hit){
    const id=hit.getAttribute('data-edge'), was=!!se && se.id===id;
    if(!was){ select({kind:'edge',id}); placeEdgeBar(ev.clientY); }
    if(was || ev.pointerType!=='touch') edgeDragStart(ev,id,'line',0);       // touch: the first tap only selects, so a finger that slips does not bend the edge
    ev.preventDefault(); return;
  }

  // 5) a group frame: select it and drag it with its nodes (groups.js) · Shift / Ctrl / Cmd + drag on the background or a frame: a box that picks nodes
  const gel=t.closest('.ngroup');
  if(gel && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && groupPointerDown(ev,gel)) return;
  const add=ev.shiftKey||ev.ctrlKey||ev.metaKey;
  if(ev.pointerType!=='touch' || add){ startMarquee(ev,add); return; }    // 6) mouse / pen on the background: drag a box to select (Shift / Ctrl / Cmd: add to the selection)

  // 7) touch on the background: deselect + one-finger pan; a long press (still finger) then drag draws a selection box instead
  picked.clear();
  select(null);
  startPan(ev);
  clearTimeout(touchBox);
  touchBox=setTimeout(()=>{
    if(!pan || pan.moved) return;
    const p={clientX:pan.sx, clientY:pan.sy, preventDefault(){}};
    pan=null; canvas.classList.remove('panning');
    if(navigator.vibrate) try{ navigator.vibrate(15); }catch(e){}
    startMarquee(p,false);
  },450);
});
canvas.addEventListener('dblclick', ev=>{ const g=ev.target.closest && ev.target.closest('.rsz'); if(g){ ev.preventDefault(); ev.stopPropagation(); resizeReset(byId(g.closest('.node').dataset.id)); } });
canvas.addEventListener('mousedown', ev=>{ if(ev.button===1) ev.preventDefault(); });      // middle button: no autoscroll, it pans
canvas.addEventListener('contextmenu', ev=>{ if(!ev.target.closest('input,textarea,select')) ev.preventDefault(); });   // right drag pans, so no browser menu on the canvas

window.addEventListener('pointermove', ev=>{
  if(ed){ if(ev.pointerId===ed.pid) edgeDragMove(ev); return; }
  if(rz){ resizeMove(ev); return; }
  if(drag){
    if(!drag.moved){
      if(Math.hypot(ev.clientX-drag.sx,ev.clientY-drag.sy)<4) return;   // threshold: a small hand tremor while clicking does not count as a drag
      drag.moved=true; hidePanel();                                     // started dragging a node → hide the panel so it stays out of the way
    }
    if(drag.gres){ groupResizeMove(ev); return; }      // a grip of a group frame (groups.js)
    if(drag.multi){ dragMany(ev); return; }
    const n=byId(drag.id), w=toWorld(ev.clientX,ev.clientY);
    n.x=Math.round(w.x-drag.ox); n.y=Math.round(w.y-drag.oy);
    placeNode(n); renderEdges();
  } else if(mq){
    moveMarquee(ev);
  } else if(conn){
    updatePreview(ev);
  } else if(pan){
    if(!pan.moved && Math.hypot(ev.clientX-pan.sx,ev.clientY-pan.sy)>=6) pan.moved=true;
    state.view.x=pan.vx+(ev.clientX-pan.sx); state.view.y=pan.vy+(ev.clientY-pan.sy); applyView();
  } else hoverSeg(ev);
});

window.addEventListener('pointercancel', ev=>{ if(ed && ev.pointerId===ed.pid) edgeDragEnd(ev,true); });
window.addEventListener('pointerup', ev=>{
  if(ed){ if(ev.pointerId===ed.pid) edgeDragEnd(ev); return; }
  if(rz){ resizeEnd(); return; }
  if(drag){
    els.get(drag.id)?.classList.remove('dragging'); groupEls.get(drag.group)?.classList.remove('dragging','resizing');
    if(drag.moved) save();
    else if(drag.group) renderPanel();      // click on a frame / a collapsed block: the group panel (groups.js)
    else if(!drag.group){ if(drag.multi){ picked.clear(); renderGroups(); } renderPanel(); }     // click (no drag) on a node → open the config panel
    drag=null;
  }
  if(mq) endMarquee();
  if(conn){ finishConnect(ev); }
  if(pan){ pan=null; canvas.classList.remove('panning'); save(true); }
  clearTimeout(touchBox);
});
window.addEventListener('pointercancel', ev=>{ if(rz) resizeEnd(); if(pan){ pan=null; canvas.classList.remove('panning'); } if(mq) endMarquee(); clearTimeout(touchBox); });

/* The empty dot and an unconnected default / false output show only while the mouse is over the node (docs/port-dots.md).
 * A short wait before they show, so a pointer that only passes over a node does not make its dots move; a longer one before they go,
 * so the dot can be reached from just outside the node. Touch has no hover: the node shows them while it is selected. */
let dotsTimer=0;
function setDotsHover(id){
  if(dotsHover===id) return;
  const was=byId(dotsHover), now=byId(id); dotsHover=id;
  if(multiDot(was) || multiDot(now)) renderEdges();
}
canvas.addEventListener('pointerover', ev=>{
  if(ev.pointerType==='touch') return;
  const el=ev.target.closest && ev.target.closest('.node'), id=el ? el.dataset.id : null;
  clearTimeout(dotsTimer);
  if(id===dotsHover) return;
  dotsTimer=setTimeout(()=>setDotsHover(id), id ? 90 : 260);
});
canvas.addEventListener('pointerleave', ev=>{ if(ev.pointerType==='touch') return; clearTimeout(dotsTimer); dotsTimer=setTimeout(()=>setDotsHover(null),260); });

function nodeUnder(ev){
  const el=document.elementFromPoint(ev.clientX,ev.clientY);
  const nel=el && el.closest && el.closest('.node');
  return nel ? nel.dataset.id : null;
}
/** Dragging from an "out" dot: source = the origin node. Dragging from an "in" dot: reverse so the edge always goes source → target. */
const orient=(otherId)=> conn.side==='in' ? [otherId,conn.from] : [conn.from,otherId];   // both 'out' (completed) and 'loop' (body) are outputs

function updatePreview(ev){
  const w=toWorld(ev.clientX,ev.clientY);
  const p=conn.p;
  preview.setAttribute('d', conn.side!=='in' ? bez(p.x,p.y,w.x,w.y) : bez(w.x,w.y,p.x,p.y));
  // highlight the node being hovered
  const drop=dropAt(ev), over=drop ? drop.over : null;
  if(conn.over!==over){ const was=byId(conn.over), now=byId(over); conn.over=over; if(multiDot(was) || multiDot(now)) renderEdges(); }      // the node under the pointer shows its empty dot (docs/port-dots.md)
  let bad=false;
  els.forEach((el,id)=>el.classList.remove('drop-ok','drop-bad'));
  if(drop){ els.get(drop.over).classList.add(drop.err?'drop-bad':'drop-ok'); bad=!!drop.err; }
  preview.classList.toggle('bad',bad);
}

/** Merge: the input dot a drop at the pointer connects to. Exactly the dot under the pointer when it is free, otherwise the next free one. */
function inPortAt(ev,d){
  const n=byId(d), re=conn.re; if(!hasInputs(n)) return undefined;
  if(conn.side==='in') return re ? re.inPort : conn.port;
  const pe=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.port.in'), i=pe && pe.closest('.node').dataset.id===d ? Number(pe.dataset.port) : NaN;
  return Number.isInteger(i) && !inEdge(n,i) ? i : re && re.to===d ? re.inPort : nextInput(n);
}
/** What a drop at the pointer would connect: {over, s, d, side, port, inPort, err, same}, or null when it is not over another node. */
function dropAt(ev){
  const over=nodeUnder(ev); if(!over || over===conn.from) return null;
  const [s,d]=orient(over), re=conn.re, inPort=inPortAt(ev,d);
  if(!re) return {over,s,d,side:conn.side,port:conn.port,inPort,err:connectError(s,d)};
  // moving an end of an existing edge: same rules, checked as if that edge were not there
  let side=conn.side, port=conn.port;
  if(conn.side==='in'){                      // the start of the edge moves: use the exact output dot under the pointer, if any
    const src=byId(s), pe=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.port'), ps=pe && pe.dataset.side!=='in' ? pe.dataset : null;
    if(src.type==='loop') side = ps ? ps.side : inBody(src,byId(d)) ? 'loop' : 'out';
    if(hasCases(src)) port = ps ? (ps.port==='default'?'default':Number(ps.port)) : s===re.from ? re.port : undefined;
  }
  const all=state.edges; state.edges=all.filter(e=>e!==re);
  let err=null;
  try{
    if(hasCases(byId(s)) && port!=null && state.edges.some(e=>e.from===s && e.port===port)) err='This output is already connected to a node';
    err=err || connectError(s,d,side);
  } finally{ state.edges=all; }
  const same = s===re.from && d===re.to && port===re.port && inPort===re.inPort && (byId(s).type!=='loop' || side===(inBody(byId(s),byId(d))?'loop':'out'));
  return {over,s,d,side,port,inPort,err:same?null:err,same};
}

/** Dragging from the "body" port to a regular node inside the frame → that node becomes part of the body (recorded on drop). */
function connectError(s,d,side=conn&&conn.side){
  const l=byId(s), c=byId(d);
  if(side==='out' && l && c && l.type==='loop' && inBody(l,c)) return 'This node is inside the loop — connect it from the body port (lower dot)';
  if(side==='loop' && l && c && l.type==='loop' && loopOutCount(l,'loop')>=1) return 'The body port connects only to the FIRST node of the body — later nodes chain from that node';
  if(side==='loop' && l && c && l.type==='loop' && !inBody(l,c)){
    if(c.type==='loop'||TYPES[c.type].fixed) return 'The body port connects only to regular nodes (not Start / End / Loop)';
    if(loopOf(c)) return 'This node already belongs to another Loop';
    if(state.edges.some(e=>e.from===s&&e.to===d)) return 'These two nodes are already connected';
    return null;
  }
  const sl=l ? loopOf(l) : null;      // the source is a node in the loop body: it may only continue within the body or go back to the Loop
  if(sl && c && c.id!==sl.id){
    if(c.type==='loop' || TYPES[c.type].fixed) return 'A node inside a loop can only continue to another node in the body, or go back to the Loop (continue)';
    const dl=loopOf(c); if(dl && dl!==sl) return 'This node already belongs to another Loop';
  }
  return canConnect(s,d);
}

function finishConnect(ev){
  const drop=dropAt(ev), re=conn.re;
  if(!drop && document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.ngroup.collapsed')) toast('This group is collapsed. Expand it (▸ or double-click the block), then connect to a node inside it');
  if(drop && drop.err) toast(drop.err,'err');
  else if(drop && !drop.same){
    const {s,d}=drop, sn=byId(s), dn=byId(d);
    const at=re ? state.edges.indexOf(re) : state.edges.length;
    if(re && re.to!==d) releaseInput(re);
    if(re) state.edges.splice(at,1);
    if(drop.side==='loop' && sn.type==='loop' && !inBody(sn,dn)) sn.meta.bodyNodeIds=[...sn.meta.bodyNodeIds,d];   // connecting from the body port: the target becomes a child node
    let id=re && !/^edge-/.test(re.id) ? re.id : `edge-${s}-${d}`; while(state.edges.some(e=>e.id===id)) id+='-2';
    const edge={id, from:s, to:d};
    if(hasCases(sn)) edge.port = drop.side!=='in' && conn.from===s && conn.port!=null ? conn.port : re && drop.port!=null ? drop.port : nextPort(sn);   // the output dot this edge starts from
    if(hasInputs(dn)) edge.inPort=drop.inPort;
    if(re){
      if(re.style) edge.style=re.style;
      if(re.blocked) edge.blocked=true;      // a blocked edge stays blocked when one of its ends is moved (js/branches.js)
      if(re.from===s && re.to===d) for(const k of ['points','route','lane','lbl']) if(re[k]) edge[k]=re[k];      // only the output dot changed: keep the bends; a new node gets the automatic path
    }
    state.edges.splice(at,0,edge);
    if(hasCases(sn)) ensureCases(sn);      // dragged to a new node → a new case is added automatically (the user fills in label + value)
    if(hasInputs(dn)){
      const ins=dn.meta.inputs, i=edge.inPort, was=re && re.to===d ? re.inPort : i;
      if(i!==was){ while(ins.length<=i) ins.push({alias:''}); [ins[i],ins[was]]=[ins[was],ins[i]]; if(!ins[was].alias.trim()) cutInput(dn,was); }      // moved to another dot of the same Merge: the name moves along
      ensureInputs(dn);
    }
    // chained from a node in the loop body to a regular node → the target joins the body too (multi-node body)
    const sl=loopOf(sn);
    if(sl && dn.type!=='loop' && !TYPES[dn.type].fixed && !loopOf(dn)) sl.meta.bodyNodeIds=[...sl.meta.bodyNodeIds,d];
    if(re){
      const os=byId(re.from); if(hasCases(os)) trimCases(os);
      for(const x of [re.from,re.to]) if(!state.edges.some(e=>e.from===x||e.to===x))      // left without any edge: no longer part of a loop body
        state.nodes.forEach(l=>{ if(l.type==='loop' && l.meta.bodyNodeIds.includes(x)) l.meta.bodyNodeIds=l.meta.bodyNodeIds.filter(b=>b!==x); });
    }
    if(hasCases(sn) && !re){ pendingFocus={id:s, idx:edge.port}; select({kind:'node',id:s},'keep'); renderPanel(true); save(); }   // open the Switch panel with the cursor already in the new case's label
    else { select({kind:'edge',id:edge.id}); placeEdgeBar(ev.clientY); save(); }
  }
  endConnect();
}
function endConnect(){
  conn=null; preview.setAttribute('d','');
  document.body.classList.remove('connecting');
  els.forEach(el=>el.classList.remove('drop-ok','drop-bad'));
  renderEdges();
}

/* zoom with the mouse wheel, keeping the point under the cursor fixed */
canvas.addEventListener('wheel', ev=>{
  ev.preventDefault();
  const v=state.view, r=canvas.getBoundingClientRect();
  const k=Math.min(1.8,Math.max(.15, v.k*Math.exp(-ev.deltaY*0.0015)));
  const px=ev.clientX-r.left, py=ev.clientY-r.top;
  v.x=px-(px-v.x)*(k/v.k); v.y=py-(py-v.y)*(k/v.k); v.k=k;
  applyView(); save(true);
},{passive:false});

/* keyboard shortcuts */
window.addEventListener('keydown', ev=>{
  if($('#crl') && !$('#crl').hidden) return;      // the curl dialog handles its own keys (js/curl-import.js)
  if(ev.key==='Escape' && !$('#exp').hidden){ closeExp(); return; }
  if(ev.key==='Escape' && !$('#imp').hidden){ $('#imp').hidden=true; return; }
  if(ev.key==='Escape' && !$('#lib').hidden){ closeLib(); return; }
  if(document.body.classList.contains('tab-agents') || document.body.classList.contains('tab-envs')) return;   // workflow shortcuts are off in the Agents and Environments tabs
  if((ev.ctrlKey||ev.metaKey) && !ev.altKey && !histTyping(ev.target) && $('#exp').hidden && $('#imp').hidden && $('#lib').hidden){   // Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo (inside a text field the browser's own text undo runs)
    const k=ev.key.toLowerCase();
    if(k==='z' || (k==='y' && !ev.shiftKey)){ ev.preventDefault(); if(!histBusy()) (k==='y'||ev.shiftKey) ? redo() : undo(); return; }
  }
  const typing = ev.target.closest && ev.target.closest('input,textarea,select,[contenteditable]');
  if(typing){ if(ev.key==='Escape') ev.target.blur(); return; }   // typing in the panel: do not delete the node
  if(ev.key===' ' && $('#exp').hidden && $('#imp').hidden && $('#lib').hidden){      // hold Space: drag to pan
    ev.preventDefault(); if(ev.target.closest && ev.target.closest('button')) ev.target.blur();
    if(!spaceDown){ spaceDown=true; canvas.classList.add('space-pan'); }
    return;
  }
  if(groupKeys(ev)) return;                                       // Ctrl+G, Ctrl+Shift+G, Ctrl+A (groups.js)
  if((ev.key==='Delete'||ev.key==='Backspace') && picked.size && !ed && !drag){      // several picked nodes: delete them all (and their edges), as one undo step
    deleteNodes([...picked]);
    return;
  }
  if((ev.key==='Delete'||ev.key==='Backspace') && selected && !ed){      // not while an edge is being dragged
    if(selected.kind==='group') return ungroup(selected.id);       // a frame: only the frame goes, the nodes stay
    if(selected.kind==='node'){
      const n=byId(selected.id);
      if(n && n.type==='start') return toast('Start cannot be deleted');
      removeNode(selected.id);
    } else removeEdge(selected.id);
  }
  if((ev.ctrlKey||ev.metaKey) && !ev.altKey && ev.key.toLowerCase()==='d'){   // Ctrl/Cmd+D: duplicate the selected node, or the picked nodes with the edges between them
    ev.preventDefault();
    if(drag||conn||pan||ed||mq) return;
    if(picked.size>1) duplicateMany([...picked]);
    else if(selected && selected.kind==='node') duplicateNode(selected.id);
    else if(picked.size) duplicateNode([...picked][0]);
    return;
  }
  if((ev.ctrlKey||ev.metaKey) && !ev.altKey && !ev.shiftKey && ['c','x','v'].includes(ev.key.toLowerCase()) && !String(getSelection()||'') && $('#exp').hidden && $('#imp').hidden && $('#lib').hidden){   // Ctrl/Cmd+C / X / V: copy, cut, paste nodes (clipboard of this page)
    if(drag||conn||pan||ed||mq) return;
    const k=ev.key.toLowerCase();
    if(k==='v'){      // copied nodes are pasted a moment later, unless the paste event brings curl text (js/curl-import.js)
      if(nodeClip){ clearTimeout(nodePasteTimer); nodePasteTimer=setTimeout(()=>{ nodePasteTimer=null; pasteNodes(); },80); }
      return;
    }
    const ids=selIds(); if(!ids.length) return;
    ev.preventDefault(); copyNodes(ids);
    if(k==='x') deleteNodes(ids);
    return;
  }
  if(ev.key==='Escape'){ picked.clear(); select(null); }
});
window.addEventListener('keyup', ev=>{ if(ev.key===' ' && spaceDown){ spaceDown=false; canvas.classList.remove('space-pan'); } });
window.addEventListener('blur', ()=>{ spaceDown=false; canvas.classList.remove('space-pan'); });

/* Ctrl/Cmd+V: the node paste waits 80 ms so that a paste event with a curl command can take it instead (js/curl-import.js) */
let nodePasteTimer=null;
function curlPasteTaken(){ clearTimeout(nodePasteTimer); nodePasteTimer=null; }
