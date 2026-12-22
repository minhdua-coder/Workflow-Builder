/* ===================== Node ===================== */
function addNode(type,x,y,opts={}){
  const cfg=TYPES[type];
  state.counters[type]=(state.counters[type]||0)+1;
  const c=state.counters[type], slug=cfg.nt.replace(/_/g,'-');
  const n={
    id: opts.id || uniqueId(cfg.fixed ? `${slug}-node` : `${slug}-${c}`),
    type, name: (cfg.fixed && !(type==='end' && c>1)) ? cfg.label : `${cfg.label} ${c}`,
    x:Math.round(x), y:Math.round(y), meta:defaultMeta(type)
  };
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
  layer.appendChild(el);
  els.set(n.id,el);
  placeNode(n);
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
