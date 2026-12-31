/* ===================== Node ===================== */
function addNode(type,x,y,opts={}){
  const cfg=TYPES[type];
  state.counters[type]=(state.counters[type]||0)+1;
  const c=state.counters[type], slug=cfg.slug || cfg.nt.replace(/_/g,'-');      // If/Else: if-1 (nodeType "if/else" has a slash)
  const n={
    id: opts.id || uniqueId(cfg.fixed ? `${slug}-node` : `${slug}-${c}`),
    type, name: (cfg.fixed && !(type==='end' && c>1)) ? cfg.label : `${cfg.label} ${c}`,
    x:Math.round(x), y:Math.round(y), meta:defaultMeta(type)
  };
  if(type==='agent') setSchemaEmpty(n.meta,true);      // a new Agent node starts with "Include outputSchema" and "Empty schema" both checked (25 Dec 2026); copies / pastes keep their own meta
  state.nodes.push(n);
  mountNode(n);
  return n;
}

function mountNode(n){
  const cfg=TYPES[n.type];
  const el=document.createElement('div');
  el.className='node'+(cfg.fixed?' fixed':'')+(cfg.fixed?' t-'+n.type:'')+(n.type==='loop'?' loop':'');
  el.dataset.id=n.id;
  el.style.setProperty('--c',cfg.color);
  if(n.type==='loop'){
    el.innerHTML =
      '<div class="port in" data-side="in"></div>' +
      `<div class="ic">${cfg.icon}</div>` +
      `<div class="lbl"><b></b><small>${cfg.sub}</small></div>` +
      '<button class="del" title="Delete node">×</button>' +
      '<div class="port out" data-side="out" title="completed — continues here after the loop finishes"></div><span class="plabel pl-done">completed</span>' +
      '<div class="port loopout" data-side="loop" title="body — connect to the node that runs on every iteration"></div><span class="plabel pl-loop">body</span>';
  } else el.innerHTML =
    (n.type!=='start' && !hasInputs(n) ? '<div class="port in" data-side="in"></div>' : '') +      // Merge: input dots are built dynamically (syncInputs)
    `<div class="ic">${cfg.icon}</div>` +
    `<div class="lbl"><b></b><small>${cfg.sub}</small></div>` +
    (n.type!=='start' ? '<button class="del" title="Delete node">×</button>' : '') +
    (n.type!=='end' && !hasCases(n) ? '<div class="port out" data-side="out"></div>' : '');   // Switch / Conditional Split: output dots are built dynamically (syncSwitch)
  el.querySelector('b').textContent = n.name || cfg.label;
  el.append(h('div',{class:'rsz',title:'Drag to resize · double-click: default size'}));      // js/node-size.js
  layer.appendChild(el);
  els.set(n.id,el);
  placeNode(n); applySize(n); applyNote(n);      // the 🗒 mark of a note (js/node-note.js)
  if(hasCases(n)) syncSwitch(n);
  if(hasInputs(n)) syncInputs(n);
}
function placeNode(n){ const el=els.get(n.id); el.style.left=n.x+'px'; el.style.top=n.y+'px'; }

/* ---------- Loop (ForEach): small node with 2 outputs — completed (top) and body (bottom → nodes that run each iteration) ---------- */
const loopKids = l => l.meta.bodyNodeIds.map(byId).filter(c=>c && c.type!=='loop' && !TYPES[c.type].fixed);
const loopOf = c => state.nodes.find(l=>l.type==='loop' && l.meta.bodyNodeIds.includes(c.id));

/** Multi-node loop body: every node chained after the first body node (body port) until the path returns to the Loop belongs to bodyNodeIds. */
function expandBodies(){
  const regular=n=>n && n.type!=='loop' && !TYPES[n.type].fixed;
  for(const l of state.nodes.filter(n=>n.type==='loop')){
    const known=[...new Set(l.meta.bodyNodeIds.filter(b=>byId(b)))];
    const exits=new Set(state.edges.filter(e=>e.from===l.id && !known.includes(e.to)).map(e=>e.to));   // targets of the completed port
    const first=state.edges.filter(e=>e.from===l.id && known.includes(e.to)).map(e=>e.to);
    const order=[], q=[...first, ...known];     // in execution order: first body node → the nodes chained after it
    while(q.length){
      const c=q.shift(); if(order.includes(c)) continue;
      order.push(c);
      for(const e of state.edges) if(e.from===c){
        const t=byId(e.to);
        if(regular(t) && !exits.has(t.id) && !order.includes(t.id) && (!loopOf(t) || loopOf(t)===l)) q.unshift(t.id);   // follow the chain depth-first
      }
    }
    l.meta.bodyNodeIds=order;
  }
}

/** Duplicate a node (config is kept, edges are not copied). Ctrl/Cmd+D or the panel button. */
function duplicateNode(id){
  const n=byId(id); if(!n) return;
  if(n.type==='start') return toast('There is only one Start — it cannot be duplicated','err');
  const c=addNode(n.type, n.x+40, n.y+40);
  c.name=n.name+' (copy)';
  c.meta=JSON.parse(JSON.stringify(n.meta));
  if(n.sides) c.sides={...n.sides};                   // dot sides chosen in the panel (js/port-sides.js)
  if(n.size){ c.size={...n.size}; applySize(c); }      // size changed by hand (js/node-size.js)
  if(noteOf(n)) setNote(c,n.note);                     // the note goes with the copy (js/node-note.js)
  if(c.type==='loop') c.meta.bodyNodeIds=[];          // the nodes in the loop body are not copied along
  if(hasInputs(c)) c.meta.inputs=[];                  // branches belong to edges, which are not copied
  els.get(c.id).querySelector('b').textContent=c.name;
  select({kind:'node',id:c.id},'keep'); renderPanel(true); save();
  toast(`Duplicated "${n.name}"`,'ok');
  return c;
}

function removeNode(id){
  const n=byId(id); if(!n||n.type==='start') return;
  const sws=[...new Set(state.edges.filter(e=>e.to===id).map(e=>byId(e.from)).filter(hasCases))];
  state.edges.filter(e=>e.from===id).forEach(releaseInput);
  state.nodes=state.nodes.filter(x=>x.id!==id);
  state.edges=state.edges.filter(e=>e.from!==id&&e.to!==id);
  sws.forEach(trimCases);
  els.get(id).remove(); els.delete(id);
  state.nodes.forEach(x=>{ if(x.type==='loop') x.meta.bodyNodeIds=x.meta.bodyNodeIds.filter(b=>b!==id); });
  dropFromGroups(id);                       // it leaves its group; a group left empty goes
  if(selected && selected.id===id) selected=null;
  renderPanel(); renderEdges(); save();
}

/* ---------- several nodes at once: delete, copy / paste, duplicate (docs/selection.md) ---------- */
/** The nodes Copy / Cut work on: the picked ones, or else the selected node */
const selIds=()=>picked.size ? state.nodes.filter(n=>picked.has(n.id)).map(n=>n.id) : selected && selected.kind==='node' && byId(selected.id) ? [selected.id] : [];
/** Delete nodes and their edges as one undo step. Start stays. */
function deleteNodes(ids){
  const keepStart=ids.some(i=>byId(i)?.type==='start');
  picked.clear(); ids.forEach(removeNode);
  if(keepStart) toast('Start cannot be deleted');
  renderEdges();
}
let nodeClip=null, clipPastes=0;      // the nodes copied with Ctrl/Cmd+C, kept while the page is open (also for another workflow of the library)
/** A copy of nodes + the edges between them. Start is left out (there is only one). */
function clipOf(ids){
  const set=new Set(ids.filter(i=>byId(i)?.type!=='start'));
  return {
    nodes: state.nodes.filter(n=>set.has(n.id)).map(n=>JSON.parse(JSON.stringify(n))),
    edges: state.edges.filter(e=>set.has(e.from) && set.has(e.to)).map(e=>JSON.parse(JSON.stringify(e))),
    hadStart: ids.some(i=>byId(i)?.type==='start')
  };
}
function copyNodes(ids,grp){      // grp: a selected group is copied with its settings (groups.js groupClip)
  const c=clipOf(ids); if(grp) c.group=grp;
  if(!c.nodes.length) return toast('Start cannot be copied — there is only one Start','err');
  nodeClip=c; clipPastes=0;
  toast(`Copied ${c.nodes.length} node${c.nodes.length>1?'s':''}${c.edges.length?` and ${c.edges.length} edge${c.edges.length>1?'s':''}`:''}${c.hadStart?' (not Start)':''}`,'ok');
}
/** Ctrl/Cmd+V: the copies go where the mouse is on the canvas: the middle of the copied nodes (their frame, for one node the node
 *  itself) right under the pointer, their layout kept; with no pointer on the canvas (touch, keyboard only): the middle of the view.
 *  Pasting again without moving the mouse steps 40 px. Nodes copied in another workflow of this page paste the same way. */
let pasteAt=null;
function pasteNodes(){
  if(!nodeClip || !nodeClip.nodes.length) return;
  const r=canvas.getBoundingClientRect(), p=ptrOnCanvas ? toWorld(ptrOnCanvas.x,ptrOnCanvas.y) : toWorld(r.left+r.width/2,r.top+r.height/2);
  const ns=nodeClip.nodes, sz=n=>sizeOf(n);
  const x0=Math.min(...ns.map(n=>n.x)), y0=Math.min(...ns.map(n=>n.y)), x1=Math.max(...ns.map(n=>n.x+sz(n).w)), y1=Math.max(...ns.map(n=>n.y+sz(n).h));
  const same=pasteAt && Math.abs(pasteAt.x-p.x)<4 && Math.abs(pasteAt.y-p.y)<4;
  clipPastes=same ? clipPastes+1 : 0; pasteAt=p;
  const step=40*clipPastes;
  placeClip(nodeClip,{x:Math.round(p.x-(x0+x1)/2+step), y:Math.round(p.y-(y0+y1)/2+step)});
}
/** Duplicate several nodes with the edges between them (Ctrl/Cmd+D with several picked) */
function duplicateMany(ids){ const c=clipOf(ids); if(!c.nodes.length) return toast('There is only one Start — it cannot be duplicated','err'); placeClip(c,40); }
/** Add copies of clip's nodes (moved by d px) and of the edges between them. The copies get new nodeIds; references between them
 *  (nodes.<nodeId>), Loop bodies and Merge branches follow the new ids. The copies end up picked. One undo step. */
function placeClip(clip,d,opts={}){      // d: px, or {x,y}; opts.keep: no selection / save / message (the caller does them: duplicateGroup)
  const map=new Map(), made=[], dx=typeof d==='object' ? d.x : d, dy=typeof d==='object' ? d.y : d;
  for(const o of clip.nodes){
    if(!TYPES[o.type]) continue;
    const c=addNode(o.type, o.x+dx, o.y+dy);
    c.name=o.name+' (copy)'; c.meta=JSON.parse(JSON.stringify(o.meta)); if(o.sides) c.sides={...o.sides}; if(o.size){ c.size={...o.size}; applySize(c); } if(noteOf(o)) setNote(c,o.note);
    els.get(c.id).querySelector('b').textContent=c.name;
    map.set(o.id,c.id); made.push(c);
  }
  const edges=[];
  for(const o of clip.edges){
    if(!map.has(o.from) || !map.has(o.to)) continue;
    const e=JSON.parse(JSON.stringify(o)); e.from=map.get(o.from); e.to=map.get(o.to);
    let id=`edge-${e.from}-${e.to}`; while(state.edges.some(x=>x.id===id) || edges.some(x=>x.id===id)) id+='-2';
    e.id=id; edges.push(e);
  }
  for(const c of made){
    let j=JSON.stringify(c.meta);       // references to a copied node point at its copy
    j=j.replace(NODE_REF_RE,(m,head,id,rest)=>map.has(id) ? head+map.get(id)+rest : m);
    c.meta=JSON.parse(j);
    if(c.type==='loop') c.meta.bodyNodeIds=(c.meta.bodyNodeIds||[]).filter(b=>map.has(b)).map(b=>map.get(b));
    if(hasInputs(c)){                   // Merge: keep the branches whose edge was copied, in their order
      const old=c.meta.inputs||[], ins=edges.filter(e=>e.to===c.id && Number.isInteger(e.inPort)).sort((a,b)=>a.inPort-b.inPort);
      c.meta.inputs=ins.map((e,i)=>{ const x=old[e.inPort]; e.inPort=i; return x ? {...x} : null; });
    }
  }
  state.edges.push(...edges);
  for(const c of made){ if(hasInputs(c)) ensureInputs(c); if(hasCases(c)){ ensureCases(c); trimCases(c); } }
  made.idMap=map;      // old nodeId → new nodeId
  if(opts.keep) return made;
  if(clip.group){ const g=groupFromClip(clip.group,made); select({kind:'group',id:g.id},'hide'); save(); toast(`Pasted group "${g.name}": ${made.length} node${made.length>1?'s':''}${edges.length?` and ${edges.length} edge${edges.length>1?'s':''}`:''}`,'ok'); return made; }
  picked.clear(); made.forEach(c=>picked.add(c.id));
  select(null,'hide'); save();
  toast(`Pasted ${made.length} node${made.length>1?'s':''}${edges.length?` and ${edges.length} edge${edges.length>1?'s':''}`:''}${clip.hadStart?' (Start is not copied)':''}`,'ok');
  return made;
}
