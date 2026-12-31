/* ===================== Arrange =====================
 * Columns, order and heights come from ELK "layered" (elkjs, the algorithm of Sugiyama): it keeps crossings low, respects the order of the output dots and
 * leaves a lane for every edge that skips columns. This part prepares the graph and reads the result back:
 *   · a Loop body is arranged on its own first; Loop + body then take part as one box, so nothing else runs through it
 *   · edges that go backwards are left out while arranging and drawn as a return path underneath
 * The library is loaded on the first use only. See docs/arrange.md. */
const ELK_SRC=[{src:'vendor/elkjs/elk.bundled.js'},      // the copy next to index.html works offline; the CDN serves the same file when index.html was copied alone
  {src:'https://cdn.jsdelivr.net/npm/elkjs@0.12.2/lib/elk.bundled.js', integrity:'sha384-G7RH8ez7kpffN3O+tRxwnt/61VCdW5K2Ul6vdYDqeTaTn4qE2hfnIQhqVgjN6eXJ', crossOrigin:'anonymous'}];
let elkReady=null;
/** Resolves to an ELK instance; rejects when the library cannot be loaded (tried again next time). */
function loadElk(){
  const add=i=>new Promise((ok,no)=>{
    const s=Object.assign(document.createElement('script'),ELK_SRC[i]);
    s.onload=()=>window.ELK ? ok(new window.ELK()) : no(new Error('ELK is missing'));
    s.onerror=()=>{ s.remove(); i+1<ELK_SRC.length ? add(i+1).then(ok,no) : no(new Error('ELK could not be loaded')); };
    document.head.append(s);
  });
  return elkReady ||= add(0).catch(e=>{ elkReady=null; throw e; });
}
const RUN_ROOM=24;      // RUN_ROOM: height kept free under a Loop body for its return path
/** Width of a column: the widest node Arrange works on (nodes made wider by hand, js/node-size.js); every column is that wide, the nodes stand at its left. */
let ARR_W=NODE_W, COL=NODE_W+GAP_X;
function arrangeCell(ns){ ARR_W=Math.max(NODE_W,...ns.map(widthOf)); COL=ARR_W+GAP_X; }

/** One ELK run. nodes: [{id, h, first, last, box}] · box = columns a Loop + body takes · edges: [{e, a, b, ao, bo, sa, sb, out}] ao / bo = height of the dot, sa / sb = column
 *  inside a box, out = way back to the Loop (only keeps the way to the right free). Returns {pos: Map id → {x,y}, lanes: [{e, back, pts}], w, top, bottom}, in world distances. */
async function runElk(elk,nodes,edges,wide){
  const kids=[], ports=new Map(), size=new Map(nodes.map(n=>[n.id,n])), seg=(id,k)=>wide || !k ? id : `${id}#${k}`;
  const add=(id,h,o={},width=ARR_W)=>{ const p=[]; ports.set(id,p); kids.push({id,width,height:h,ports:p,layoutOptions:{'elk.portConstraints':'FIXED_POS',...o}}); };
  const port=(id,side,y)=>{ const k=`${id}|${side}|${y}`, l=ports.get(id); if(!l.some(p=>p.id===k)) l.push({id:k,x:side==='WEST'?0:kids.find(c=>c.id===id).width,y,width:0,height:0,layoutOptions:{'elk.port.side':side}}); return k; };
  const lines=[], line=(id,a,ao,b,bo,o)=>lines.push({id,sources:[port(a,'EAST',ao)],targets:[port(b,'WEST',bo)],...(o?{layoutOptions:o}:{})});
  for(const n of nodes){
    const where=n.first ? {'elk.layered.layering.layerConstraint':'FIRST'} : n.last ? {'elk.layered.layering.layerConstraint':'LAST'} : {};
    add(n.id,n.h,where,wide && n.box ? n.box*COL+ARR_W : ARR_W);
    if(n.box && !wide) for(let k=1;k<=n.box;k++){      // a box is a row of equal parts, one per column, held together by strong edges
      add(seg(n.id,k),n.h);
      for(const y of [n.keep,n.h-1]) line(`${n.id}#${k}|${y}`,seg(n.id,k-1),y,seg(n.id,k),y,{'elk.layered.priority.straightness':'100','elk.layered.priority.shortness':'100'});
    }
  }
  // edges that close a ring
  const outs=new Map(nodes.map(n=>[n.id,[]])), seen=new Map(); edges.forEach(x=>{ x.back=false; if(!x.out) outs.get(x.a).push(x); }); outs.forEach(o=>o.sort((p,q)=>p.ao-q.ao));
  const walk=i=>{ seen.set(i,1); for(const x of outs.get(i)){ if(seen.get(x.b)===1) x.back=true; else if(!seen.has(x.b)) walk(x.b); } seen.set(i,2); };
  [...nodes].sort((p,q)=>!!q.first-!!p.first).forEach(n=>{ if(!seen.has(n.id)) walk(n.id); });
  edges.forEach((x,i)=>{
    if(x.back) return;
    if(x.out){ add('out'+i,2,{'elk.layered.layering.layerConstraint':'LAST'}); return line('e'+i,x.a,x.ao,'out'+i,1,{'elk.layered.priority.straightness':'20'}); }
    line('e'+i,seg(x.a,x.sa),x.ao,seg(x.b,x.sb),x.bo);
  });
  const r=await elk.layout({id:'root',children:kids,edges:lines,layoutOptions:{'elk.algorithm':'layered','elk.direction':'RIGHT','elk.edgeRouting':'POLYLINE','elk.separateConnectedComponents':'false',
    'elk.layered.spacing.nodeNodeBetweenLayers':String(GAP_X),'elk.spacing.nodeNode':'20','elk.spacing.edgeNode':'16','elk.spacing.edgeEdge':String(PORT_STEP),
    'elk.layered.thoroughness':'40'}});
  const at=new Map(r.children.map(c=>[c.id,c])), sec=new Map(r.edges.map(e=>[e.id,e.sections?.[0]?.bendPoints||[]]));
  // ELK widens some gaps by a few pixels: put the columns back on an even grid
  const xs=[...r.children.map(c=>c.x),...r.edges.flatMap(e=>(sec.get(e.id)).map(p=>p.x))].sort((p,q)=>p-q), left=[]; xs.forEach(x=>{ if(!left.length || x>left[left.length-1]+ARR_W+20) left.push(x); });
  const col=x=>{ let k=0; while(k+1<left.length && left[k+1]<=x+1) k++; return k; }, X=x=>wide ? x : col(x)*COL+(x-left[col(x)]>ARR_W/2 ? ARR_W : 0);
  if(!wide) for(const n of nodes) if(n.box) for(let k=1;k<=n.box;k++){ const p=at.get(n.id), q=at.get(seg(n.id,k)); if(Math.abs(p.y-q.y)>1 || col(q.x)!==col(p.x)+k) return runElk(elk,nodes,edges,true); }      // the parts of a box came apart: once more with solid boxes
  const res={pos:new Map(),lanes:[],w:1,top:Infinity,bottom:-Infinity};
  for(const n of nodes){ const c=at.get(n.id), p={x:X(c.x),y:Math.round(c.y)}; res.pos.set(n.id,p); res.top=Math.min(res.top,p.y); res.bottom=Math.max(res.bottom,p.y+n.h); res.w=Math.max(res.w,Math.round(p.x/COL)+(n.box||0)+1); }
  edges.forEach((x,i)=>{
    if(x.back || x.out) return;
    const pts=sec.get('e'+i).map(p=>({x:X(p.x),y:Math.round(p.y)})), A=res.pos.get(x.a); pts.forEach(p=>{ res.top=Math.min(res.top,p.y); res.bottom=Math.max(res.bottom,p.y); });
    if(size.get(x.a).box && !x.sa_body) pts.unshift({x:A.x+size.get(x.a).box*COL+ARR_W,y:A.y+x.ao});      // "completed" runs level above the body first
    if(pts.length) res.lanes.push({e:x.e,pts});
  });
  for(const x of edges) if(x.back){
    const a=res.pos.get(x.a), b=res.pos.get(x.b), x0=b.x+x.sb*COL-30, x1=a.x+x.sa*COL+ARR_W+30;
    const span=nodes.filter(n=>{ const p=res.pos.get(n.id); return p.x<x1 && p.x+(n.box||0)*COL+ARR_W>x0; }), runs=res.lanes.flatMap(l=>l.pts.filter(p=>p.x>=x0 && p.x<=x1).map(p=>p.y));
    const beside=nodes.filter(n=>n.id!==x.a && res.pos.get(n.id).x===a.x), over=beside.filter(n=>res.pos.get(n.id).y<a.y).length*2<beside.length;      // above when the edge starts near the top of its column
    const y=over ? Math.min(...span.map(n=>res.pos.get(n.id).y),...runs)-16 : Math.max(...span.map(n=>res.pos.get(n.id).y+n.h),...runs)+16;
    res.lanes.push({e:x.e,back:true,pts:[{x:(x0+x1)/2,y}]}); res.top=Math.min(res.top,y-8); res.bottom=Math.max(res.bottom,y+8);
  }
  return res;
}

/** The whole workflow, or with scope ({ids, root}, see arrangeScope) only the nodes in scope.ids and the edges between them.
 *  Depends only on nodes and edges, not on where the nodes stand, so the same workflow always gets the same picture. Changes nothing;
 *  resolves to {pos: Map id → {x,y}, lanes: [{e, back, pts}]}. With a scope, pos holds the scope's nodes only, placed so that
 *  scope.root keeps its place (no root: the top left corner of the scope's nodes keeps its place). */
async function planLayout(elk,scope0){
  const G=layoutGraph(scope0), scope=G.scope, byId=G.byId;      // a collapsed group is one node here (groups.js)
  const inS=id=>!scope || scope.ids.has(id), mine=G.nodes.filter(n=>inS(n.id));
  arrangeCell(mine);
  const start=scope ? (scope.root ? byId(scope.root) : null) : G.nodes.find(n=>n.type==='start'||n.hasStart), links=G.edges.filter(e=>byId(e.from)&&byId(e.to)&&inS(e.from)&&inS(e.to));
  const linked=new Set(links.flatMap(e=>[e.from,e.to])), flow=mine.filter(n=>linked.has(n.id)||(!scope && (n.fixed || (TYPES[n.type]||{}).fixed))), footOf=n=>sizeOf(n).h+LABEL_ROOM;
  const loopIn=new Map(); for(const l of G.nodes) if(l.type==='loop' && linked.has(l.id)) for(const c of loopKids(l)) if(linked.has(c.id) && !loopIn.has(c.id)) loopIn.set(c.id,l.id);
  const dots=e=>{ const s=byId(e.from), d=byId(e.to), g=edgeEnds(s,d,{port:e.port,inPort:e.inPort},true); return {ao:g.a.y-s.y,bo:g.b.y-d.y}; };
  const body=new Map();
  for(const l of flow) if(l.type==='loop'){
    const kids=flow.filter(n=>loopIn.get(n.id)===l.id); if(!kids.length) continue;
    const inner=links.filter(e=>loopIn.get(e.from)===l.id && (loopIn.get(e.to)===l.id || e.to===l.id)).map(e=>({e,a:e.from,b:e.to,sa:0,sb:0,...dots(e),out:e.to===l.id}));
    const r=await runElk(elk,kids.map(k=>({id:k.id,h:footOf(k)})),inner);
    const entry=links.find(e=>e.from===l.id && loopIn.get(e.to)===l.id), in1=entry ? r.pos.get(entry.to).y-r.top+dots(entry).bo : 0;
    const goesOn=links.some(e=>e.from===l.id && loopIn.get(e.to)!==l.id);
    const y0=goesOn ? sizeOf(l).h : sizeOf(l).h-18-in1, up=Math.max(0,-y0), H=r.bottom-r.top;      // below the "completed" line; without one: level with the "body" dot
    body.set(l.id,{r,w:r.w,dy:y0-r.top,up,h:up+Math.max(footOf(l),y0+H)+RUN_ROOM});
  }
  const rep=i=>loopIn.get(i)||i, place=(i,o)=>{ const l=loopIn.get(i), b=body.get(l||i); return !b ? {s:0,o} : !l ? {s:0,o:o+b.up} : {s:1+Math.round(b.r.pos.get(i).x/COL),o:o+b.up+b.dy+b.r.pos.get(i).y}; };
  const outer=links.filter(e=>rep(e.from)!==rep(e.to)).map(e=>{ const d=dots(e), p=place(e.from,d.ao), q=place(e.to,d.bo), box=body.get(e.from); return {e,a:rep(e.from),b:rep(e.to),ao:p.o,bo:q.o,sa:box?box.w:p.s,sb:q.s,sa_body:loopIn.has(e.from)}; });
  const top=flow.filter(n=>!loopIn.has(n.id)), r=top.length ? await runElk(elk,top.map(n=>{ const b=body.get(n.id); return {id:n.id,h:b?b.h:footOf(n),first:n===start,last:n.type==='end'||!!n.hasEnd,box:b?b.w:0,keep:b?b.up+18:0}; }),outer) : {pos:new Map(),lanes:[],bottom:-60};

  const s0=!scope && r.pos.get(start.id), X0=s0 ? 60-s0.x : 0, Y0=s0 ? 260-NODE_H/2-s0.y : 0, pos=new Map(), shift=(ls,x,y)=>ls.map(g=>({...g,pts:g.pts.map(p=>({x:p.x+x,y:p.y+y}))}));
  let lanes=shift(r.lanes,X0,Y0);
  for(const n of top){
    const p=r.pos.get(n.id), b=body.get(n.id), x=p.x+X0, y=p.y+Y0+(b?b.up:0); pos.set(n.id,{x,y}); if(!b) continue;
    b.r.pos.forEach((q,k)=>pos.set(k,{x:x+COL+q.x,y:y+b.dy+q.y})); lanes.push(...shift(b.r.lanes,x+COL,y+b.dy));
  }
  const x00=scope && pos.size ? Math.min(...[...pos.values()].map(p=>p.x)) : 60;
  let i=0; for(const n of mine) if(!pos.has(n.id)) pos.set(n.id,{x:x00+i++*COL,y:Math.round(r.bottom+Y0+60)});      // unconnected nodes: a row of their own below
  if(scope){      // the part keeps its place: the root node stays where it is, or else the top left corner of the part
    const box=ps=>[Math.min(...ps.map(p=>p.x)),Math.min(...ps.map(p=>p.y))];
    const [ox,oy]=scope.root ? [byId(scope.root).x,byId(scope.root).y] : box(mine), [nx,ny]=scope.root ? [pos.get(scope.root).x,pos.get(scope.root).y] : box([...pos.values()]);
    const dx=Math.round(ox-nx), dy=Math.round(oy-ny); pos.forEach(p=>{ p.x+=dx; p.y+=dy; }); lanes=shift(lanes,dx,dy);
  }
  layoutUnfold(G,pos);      // the block's place → its nodes' places
  return {pos,lanes};
}

/* ---------- Arrange a part (docs/arrange.md) ----------
 * Several nodes picked (box, Shift+click, Ctrl+A) or a group frame selected: only those nodes.
 * One node selected: that node and everything after it. An edge selected: its target node and everything after it.
 * Nothing selected: the whole workflow, as before. Nodes outside the part do not move. */
/** What the Arrange button works on now, without working out the nodes: {kind:'all'|'node'|'edge'|'sel'|'group', n} */
function arrangeKind(){
  const t=groupTargets(), g=selGroup();
  if(t.length>1) return {kind:'sel',n:t.length};
  if(selected && selected.kind==='edge' && state.edges.some(e=>e.id===selected.id)) return {kind:'edge'};
  if(t.length===1) return {kind:'node'};
  if(g && !g.collapsed && g.nodeIds.some(byId)) return {kind:'group',n:g.nodeIds.filter(byId).length};      // a collapsed group moves as one block
  return {kind:'all'};
}
/** Nodes after `root`: along the edges, without the way back from a Loop body to its Loop and without edges that close a ring. */
function downstream(root){
  const fwd=state.edges.filter(e=>byId(e.from) && byId(e.to) && !isRet(e)), outs=new Map(state.nodes.map(n=>[n.id,[]]));
  fwd.forEach(e=>outs.get(e.from).push(e)); outs.forEach(o=>o.sort((p,q)=>(p.port==='default'?1e6:p.port??0)-(q.port==='default'?1e6:q.port??0)));
  const back=new Set(), seen=new Map(), walk=i=>{ seen.set(i,1); for(const e of outs.get(i)){ if(seen.get(e.to)===1) back.add(e); else if(!seen.has(e.to)) walk(e.to); } seen.set(i,2); };
  [...state.nodes].sort((p,q)=>(q.type==='start')-(p.type==='start')).forEach(n=>{ if(!seen.has(n.id)) walk(n.id); });      // the same rings as Arrange finds: walked from Start
  const got=new Set([root]), q=[root];
  while(q.length){ for(const e of outs.get(q.shift())) if(!back.has(e) && !got.has(e.to)){ got.add(e.to); q.push(e.to); } }
  return got;
}
/** The part Arrange works on: null = the whole workflow; else {ids: Set, root: id|null, kind, label}. Loops stay whole (see docs/arrange.md). */
function arrangeScope(){
  const k=arrangeKind(); let ids, root=null, label;
  if(k.kind==='all') return null;
  if(k.kind==='sel'){ ids=new Set(groupTargets()); label=`the ${ids.size} selected nodes`; }
  else if(k.kind==='group'){ const g=selGroup(); ids=new Set(g.nodeIds.filter(byId)); label=`the group "${g.name}"`; }
  else { root=k.kind==='edge' ? state.edges.find(e=>e.id===selected.id).to : groupTargets()[0]; ids=downstream(root); label=`"${byId(root).name}" and the ${ids.size-1} node${ids.size===2?'':'s'} after it`; }
  // a Loop is arranged with its whole body; a part that is only (some) body nodes of one Loop stays inside that body,
  // a part that has body nodes and nodes outside the body takes the Loop and its whole body
  for(let more=true;more;){
    more=false;
    for(const l of state.nodes) if(l.type==='loop'){
      const kids=loopKids(l), inside=kids.filter(c=>ids.has(c.id));
      const grow=ids.has(l.id) ? kids.some(c=>!ids.has(c.id)) : inside.length && [...ids].some(i=>!kids.some(c=>c.id===i));
      if(grow){ ids.add(l.id); kids.forEach(c=>ids.add(c.id)); more=true; }
    }
  }
  if(root && !ids.has(root)) root=null;
  return {ids,root,kind:k.kind,label};
}
/** The Arrange button says what it will arrange */
function syncLayoutBtn(){
  if(typeof syncAlignMenu==='function') syncAlignMenu();      // the Align button follows the same selection (js/align.js)
  const b=$('#btnLayout'); if(!b) return; const k=arrangeKind();
  const txt={all:'Arrange',node:'Arrange from here',edge:'Arrange from here',sel:`Arrange selection (${k.n})`,group:'Arrange group'}[k.kind];
  if(b.textContent!==txt) b.textContent=txt;
  b.title={all:'Auto-arrange the whole workflow. Select a node, an edge or several nodes to arrange only that part',
    node:'Arrange the selected node and everything after it. The rest does not move. (Esc, then Arrange: the whole workflow)',
    edge:'Arrange the node this edge goes to and everything after it. The rest does not move. (Esc, then Arrange: the whole workflow)',
    sel:'Arrange only the selected nodes. The rest does not move. (Esc, then Arrange: the whole workflow)',
    group:'Arrange only the nodes of this group. The rest does not move. (Esc, then Arrange: the whole workflow)'}[k.kind];
}
/** Give the long edges their lanes; needs the nodes at their planned places. */
function setLanes(lanes,scope){
  state.edges.forEach(e=>{ if(!scope || scope.ids.has(e.from) || scope.ids.has(e.to)) delete e.lane; });      // a lane of an edge into or out of the part belongs to the old places
  for(const g of lanes){
    const {a,b}=edgeEnds(byId(g.e.from),byId(g.e.to),{port:g.e.port,inPort:g.e.inPort,lane:g},true);      // lanes are kept for the usual sides only (docs/port-sides.md)
    if(g.back || g.pts.some(p=>p.y!==a.y || p.y!==b.y)) g.e.lane={...(g.back?{back:true}:{}),pts:g.pts.map(p=>toRel(a,b,p.x,p.y))};
  }
}
/** Lanes are not part of the JSON. An imported workflow whose nodes stand exactly where Arrange puts them gets its lanes back. */
async function lanesFromPositions(){
  arrangeCell(state.nodes);
  const st=state, long=e=>{ const s=byId(e.from), d=byId(e.to); return s && d && !isRet(e) && (d.x<=s.x || d.x-s.x>COL*1.5); };
  if(!st.edges.some(long)) return;
  let plan; try{ plan=await planLayout(await loadElk()); }catch(e){ return; }
  if(state!==st || st.nodes.some(n=>!plan.pos.has(n.id))) return;
  const {pos,lanes}=plan, s=st.nodes[0], dx=s.x-pos.get(s.id).x, dy=s.y-pos.get(s.id).y;
  if(!st.nodes.every(n=>Math.abs(n.x-pos.get(n.id).x-dx)<=1 && Math.abs(n.y-pos.get(n.id).y-dy)<=1)) return;
  setLanes(lanes.filter(g=>st.edges.includes(g.e)).map(g=>({...g,pts:g.pts.map(p=>({x:p.x+dx,y:p.y+dy}))}))); renderEdges(); fit(); save(true);
}
/** How often edge e, as drawn now, crosses other edges and runs over nodes. */
function tangle(e){
  const line=x=>{ const p=svgEl('path',{d:edgeGeom(x,byId(x.from),byId(x.to)).path}), l=p.getTotalLength(), n=Math.max(2,Math.ceil(l/10)); return Array.from({length:n+1},(_,i)=>{ const q=p.getPointAtLength(l*i/n); return [q.x,q.y]; }); };
  const side=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]), me=line(e); let c=0;
  for(const x of state.edges) if(x!==e && byId(x.from) && byId(x.to)){
    const o=line(x), skip=[x.from===e.from&&me[0], x.to===e.to&&me[me.length-1], x.from===e.to&&me[me.length-1], x.to===e.from&&me[0]].filter(Boolean);      // next to a node they share, two edges may touch
    for(let i=1;i<me.length;i++) if(!skip.some(p=>Math.hypot(p[0]-me[i][0],p[1]-me[i][1])<40)) for(let j=1;j<o.length;j++)
      if(side(me[i-1],me[i],o[j-1])*side(me[i-1],me[i],o[j])<0 && side(o[j-1],o[j],me[i-1])*side(o[j-1],o[j],me[i])<0) c++;
  }
  for(const n of state.nodes) if(n.id!==e.from && n.id!==e.to && me.some(([x,y])=>x>n.x && x<n.x+widthOf(n) && y>n.y && y<n.y+sizeOf(n).h)) c+=2;
  return c;
}

/** Plain columns (longest way from Start, one below the other): shown while ELK loads, and what remains when it cannot be loaded. */
function columnLayout(){
  const ns=state.nodes, L={}, linked=new Set(state.edges.flatMap(e=>[e.from,e.to])), rowH=NODE_H+LABEL_ROOM+20;
  arrangeCell(ns);
  ns.forEach(n=>L[n.id]=0);
  for(let i=0;i<ns.length;i++) for(const e of state.edges){ const f=byId(e.from), t=byId(e.to); if(f && t && !inBody(t,f)) L[t.id]=Math.min(ns.length,Math.max(L[t.id],L[f.id]+1)); }
  const loose=ns.filter(n=>!linked.has(n.id)&&!TYPES[n.type].fixed), last=1+Math.max(0,...ns.filter(n=>n.type!=='end').map(n=>L[n.id]));
  ns.forEach(n=>{ if(n.type==='start') L[n.id]=0; if(n.type==='end') L[n.id]=last; });
  const cols={}; ns.forEach(n=>{ if(!loose.includes(n)) (cols[L[n.id]]??=[]).push(n); });
  const dot=n=>{ const e=state.edges.find(e=>e.port!=null && e.to===n.id); return e ? [e.from,e.port==='default' ? 1e6 : e.port] : null; }; let foot=260;
  for(const c in cols){
    cols[c].sort((p,q)=>{ const a=dot(p), b=dot(q); return a && b && a[0]===b[0] ? a[1]-b[1] : (loopOf(p)?1:0)-(loopOf(q)?1:0) || p.y-q.y; });
    let y=260-(cols[c].reduce((t,n)=>t+sizeOf(n).h+rowH-NODE_H,0)-rowH+NODE_H)/2;
    for(const n of cols[c]){ n.x=60+c*COL; n.y=Math.round(y); y+=sizeOf(n).h+rowH-NODE_H; } foot=Math.max(foot,y);
  }
  loose.forEach((n,i)=>{ n.x=60+i*COL; n.y=Math.round(foot+20); });
  state.edges.forEach(e=>delete e.lane);
}

/** whole: true = the whole workflow whatever is selected (an imported workflow without positions) */
async function autoLayout(whole){
  const st=state, btn=$('#btnLayout'), scope=whole===true ? null : arrangeScope();
  if(scope && scope.ids.size<2) return toast(`Nothing to arrange: no node comes after "${byId(scope.root)?.name}".\nPress Esc (nothing selected), then Arrange, to arrange the whole workflow.`);
  btn.disabled=true;
  const inS=id=>!scope || scope.ids.has(id);
  try{
    let plan=null;
    try{ const elk=await loadElk(); plan=await planLayout(elk,scope); if(state===st && st.nodes.some(n=>inS(n.id) && !plan.pos.has(n.id))) plan=await planLayout(elk,scope); }      // a node was added meanwhile
    catch(e){ console.warn('Arrange:',e); }
    if(state!==st) return;                          // another workflow was opened meanwhile
    if(plan){ st.nodes.forEach(n=>{ if(plan.pos.has(n.id)) Object.assign(n,plan.pos.get(n.id)); }); setLanes(plan.lanes.filter(g=>st.edges.includes(g.e)),scope); }
    else if(scope){ toast('The layout engine (vendor/elkjs) could not be loaded, so nothing was moved.\nKeep the vendor folder next to index.html, or go online, and press Arrange again.','err'); return; }
    else { columnLayout(); toast('The layout engine (vendor/elkjs) could not be loaded, so the nodes were only put into columns.\nKeep the vendor folder next to index.html, or go online, and press Arrange again.','err'); }
  } finally{ btn.disabled=false; }
  // bends made by hand belong to the old places: they stay unless the edge would now cross more than its automatic path
  let undone=0;
  for(const e of state.edges) if(byId(e.from) && byId(e.to) && (inS(e.from) || inS(e.to)) && hasOwnPath(e)){
    const old={points:e.points,route:e.route,run:e.run}, was=tangle(e); for(const k in old) delete e[k];
    if(was>tangle(e)) undone++; else for(const k in old) if(old[k]!==undefined) e[k]=old[k];
  }
  const notes=[];
  if(undone) notes.push(`${undone} edge${undone>1?'s':''} bent by hand went back to the automatic path, because the bends would cross other edges or nodes.`);
  if(scope){      // the rest stays where it is, so the part may now lie on top of a node outside it: say so, move nothing
    const box=n=>({x0:n.x-12,y0:n.y-12,x1:n.x+widthOf(n)+12,y1:n.y+sizeOf(n).h+LABEL_ROOM+12}), part=state.nodes.filter(n=>scope.ids.has(n.id)).map(box);
    const hit=state.nodes.filter(n=>{ if(scope.ids.has(n.id)) return false; const b=box(n); return part.some(p=>p.x0<b.x1 && b.x0<p.x1 && p.y0<b.y1 && b.y0<p.y1); });
    notes.unshift(`Arranged ${scope.label}. The rest did not move.`);
    if(hit.length) notes.push(`⚠ The arranged part now overlaps ${hit.length} node${hit.length>1?'s':''} outside it (${hit.slice(0,3).map(n=>`"${n.name}"`).join(', ')}${hit.length>3?', …':''}). Move ${hit.length>1?'them':'it'} or press Undo (Ctrl+Z).`);
  }
  if(notes.length) toast(notes.join('\n'),scope && notes.some(t=>t.startsWith('⚠')) ? 'err' : undefined);
  els.forEach(el=>el.classList.add('animating')); $('#groups').classList.add('animating');      // group frames glide along with their nodes
  state.nodes.forEach(placeNode);
  // redraw edges while the nodes move
  actTag('user','arrange',scope?`Arrange ${scope.label}`:'Arrange');      // js/activity-log.js
  const t0=performance.now(); (function tick(){ if(state!==st) return; renderEdges(); if(performance.now()-t0<520) requestAnimationFrame(tick); else { els.forEach(el=>el.classList.remove('animating')); $('#groups').classList.remove('animating'); scope ? showPart(scope.ids) : fit(); } })();
  save();
}
/** After arranging a part: keep the zoom and, where the part is already in view, the view too, so the change can be seen in place.
 *  Only when part of it lies outside the canvas, pan the least needed to bring it in (a part wider or taller than the canvas: its left / top edge). */
function showPart(ids){
  const ns=state.nodes.filter(n=>ids.has(n.id)); if(!ns.length) return;
  const {k,x,y}=state.view, r=canvas.getBoundingClientRect(), pad=40;
  const x0=Math.min(...ns.map(n=>n.x))*k+x, x1=Math.max(...ns.map(n=>n.x+widthOf(n)))*k+x;
  const y0=Math.min(...ns.map(n=>n.y))*k+y, y1=Math.max(...ns.map(n=>n.y+sizeOf(n).h+LABEL_ROOM))*k+y;
  const move=(a,b,size)=>b-a>size-2*pad ? (a<pad || a>size-pad ? pad-a : 0) : a<pad ? pad-a : b>size-pad ? size-pad-b : 0;
  const dx=move(x0,x1,r.width), dy=move(y0,y1,r.height); if(!dx && !dy) return;
  state.view={k,x:x+dx,y:y+dy}; applyView(); save(true);
}

function validate(){
  // a switched-off branch does not count: Validate checks the workflow as it is exported (js/branches.js)
  const ns=state.nodes.filter(n=>!nodeOff(n)), start=ns.find(n=>n.type==='start'), ends=ns.filter(n=>n.type==='end');
  // real edges + implicit Loop ↔ node links from bodyNodeIds (body nodes count as lying on the Loop's path)
  const pairs=state.edges.filter(e=>!edgeOff(e)).map(e=>[e.from,e.to]);
  ns.filter(n=>n.type==='loop').forEach(l=>l.meta.bodyNodeIds.forEach(b=>{ if(byId(b) && !nodeOff(byId(b))) pairs.push([l.id,b],[b,l.id]); }));
  const walk=(from,rev)=>{const seen=new Set([from]),q=[from];while(q.length){const c=q.shift();for(const [p,r] of pairs){const [a,b]=rev?[r,p]:[p,r];if(a===c&&!seen.has(b)){seen.add(b);q.push(b)}}}return seen};
  // a blocked edge ends the flow on purpose: the node right before the block counts as an end of the path (docs/disabled-branches.md)
  const fromStart=walk(start.id,false), toEnd=new Set([...ends,...blockStops().map(byId)].flatMap(e=>[...walk(e.id,true)]));   // path to ANY End node or block
  // End is optional: without an End, every node only needs to be reachable from Start
  const bad=ns.filter(n=>!fromStart.has(n.id)||(ends.length>0&&!toEnd.has(n.id)));
  els.forEach(el=>el.classList.remove('warn'));
  const issues=allIssues().filter(i=>!nodeOff(i.n)), off=offSummary(), offTxt=off.outs ? `\n${offText(off)} — not checked, left out of the export` : '';
  if(ends.length && !ends.some(e=>fromStart.has(e.id))){
    bad.forEach(n=>els.get(n.id).classList.add('warn'));
    toast('✗ There is no path from Start to any End node','err');
  } else if(bad.length){
    bad.forEach(n=>els.get(n.id).classList.add('warn'));
    toast(ends.length ? `✗ ${bad.length} node(s) are not on a Start → End path (orange outline)` : `✗ ${bad.length} node(s) are not connected from Start (orange outline)`,'err');
  } else if(issues.length){
    issues.forEach(i=>els.get(i.n.id).classList.add('warn'));
    toast(`✗ ${issues.length} problem(s) in node settings (orange outline)\n${issues.slice(0,3).map(i=>`• "${i.n.name}": ${i.msg}`).join('\n')}`+(issues.length>3?'\n…':''),'err');
  } else toast(`✓ Workflow is valid — ${ns.length} nodes, ${state.edges.filter(e=>!edgeOff(e)).length} edges`+offTxt,'ok');
  setTimeout(()=>els.forEach(el=>el.classList.remove('warn')),3500);
}

const slugify=(t,fb)=>(t||fb).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-+|-+$/g,'').toLowerCase()||fb;
const fileSlug=()=>slugify(curItem()?.name,'workflow');
/** Copy text to the clipboard; falls back to selecting the given textarea + execCommand when the Clipboard API is unavailable. */
async function copyText(text, fallbackEl){
  try{ await navigator.clipboard.writeText(text); return true; }
  catch(e){
    try{ const ta=fallbackEl||h('textarea',{}); if(!fallbackEl) document.body.append(ta); ta.value=text; ta.focus(); ta.select();
      const ok=document.execCommand('copy'); if(!fallbackEl) ta.remove(); return ok; }
    catch(_){ return false; }
  }
}
let expFile='workflow';
/** Show the export dialog with arbitrary JSON text */
function showExp(title,text,msg,file){
  expFile=file; $('#expHead b').textContent=title;
  $('#expOpts').hidden=!expIsWf; expIsWf=false; $('#expMsg').classList.remove('warn');      // the options belong to the workflow export only
  $('#expText').value=text; $('#expMsg').textContent=msg;
  $('#exp').hidden=false; $('#expText').focus(); $('#expText').select();
}
/* Export options, shared by Copy JSON and Download .json, remembered in this browser:
   wrap = put the JSON inside { "workflowDefinition": … } (default off), min = minified, one line (default on). */
const EXP_OPTS_KEY='wf-export-opts';
let expOpts={wrap:false, min:true, env:true};
try{ const o=JSON.parse(localStorage.getItem(EXP_OPTS_KEY)); if(o) expOpts={wrap:o.wrap===true, min:o.min!==false, env:o.env!==false}; }catch(e){}
let expEnv=null;      // what the last exportText did with {{$…}}: {used, missing, kept} (js/environments.js)
/** The workflow JSON text as Export shows, copies and downloads it. env on: {{$key}} filled in from the workflow's environment (docs/environments.md) */
function exportText(data){
  let out=expOpts.wrap ? data : data.workflowDefinition;
  if(expOpts.env){ const r=resolveEnv(out,curEnv()); out=r.value; expEnv=r; }
  else expEnv={used:new Set(), missing:envKeysIn(JSON.stringify(out)), kept:true};
  return expOpts.min ? JSON.stringify(out) : JSON.stringify(out,null,2);
}
/** One line about {{$…}} for the dialog: what was filled in, what was left */
function expEnvNote(){
  const r=expEnv, env=curEnv(); if(!r || (!r.used.size && !r.missing.size)) return '';
  const miss=[...r.missing].map(k=>`{{$${k}}}`), few=miss.slice(0,4).join(', ')+(miss.length>4?` +${miss.length-4}`:'');
  if(r.kept) return ` · ${miss.length} {{$…}} kept as they are (fill-in is off)`;
  return (r.used.size ? ` · ${r.used.size} {{$…}} filled in from "${env.name}"` : '')
    + (miss.length ? ` · ⚠ not filled: ${few} — ${!env ? (state.envId ? 'the picked environment was deleted' : 'no environment picked (top bar)') : `not defined in "${env.name}"`}` : '');
}
function openExp(){
  let data;
  try{ data=buildDefinition(); }catch(e){ return toast('Cannot export: '+e.message,'err'); }
  const bad=allIssues().filter(i=>!nodeOff(i.n)).length, d=data.workflowDefinition, off=offSummary();
  $('#expWrap').checked=expOpts.wrap; $('#expMin').checked=expOpts.min; $('#expEnv').checked=expOpts.env; $('#expText').classList.toggle('min',expOpts.min);
  const text=exportText(data);
  expIsWf=true; showExp('Export workflow JSON',text,expWfMsg(d,bad,off),fileSlug());
  expShowEnv();
}
let expIsWf=false;      // the dialog shows the workflow (not an agent or an environment): the options apply
const expWfMsg=(d,bad,off)=>`${d.nodes.length} nodes · ${d.edges.length} edges`
    +(off.outs?` · ${offText(off)} — left out`:'')+expEnvNote()+(bad?` · ⚠ ${bad} validation problem(s) — click Validate to see them`:'');
const expShowEnv=()=>{ const env=curEnv(); $('#expEnvName').textContent=env ? `"${env.name}"` : '(no environment picked)'; $('#expMsg').classList.toggle('warn',!!(expEnv && expEnv.missing.size)); };
const setExpOpt=(k,v)=>{
  expOpts[k]=v; try{ localStorage.setItem(EXP_OPTS_KEY,JSON.stringify(expOpts)); }catch(e){}
  try{ const data=buildDefinition(); $('#expText').value=exportText(data); $('#expText').classList.toggle('min',expOpts.min);
    $('#expMsg').textContent=expWfMsg(data.workflowDefinition,allIssues().filter(i=>!nodeOff(i.n)).length,offSummary()); expShowEnv(); }
  catch(e){ toast('Cannot export: '+e.message,'err'); }
};
$('#expWrap').onchange=e=>setExpOpt('wrap',e.target.checked);
$('#expMin').onchange=e=>setExpOpt('min',e.target.checked);
$('#expEnv').onchange=e=>setExpOpt('env',e.target.checked);
const closeExp=()=>{ $('#exp').hidden=true; };
$('#expClose').onclick=closeExp; $('#expDone').onclick=closeExp;
$('#exp').addEventListener('pointerdown',e=>{ if(e.target.id==='exp') closeExp(); });   // click the backdrop to close
$('#expCopy').onclick=async()=>{
  const ok=await copyText($('#expText').value,$('#expText'));
  $('#expMsg').textContent = ok ? '✓ Copied to clipboard' : 'Copy failed — select the text and press Ctrl/Cmd+C';
  if(ok) toast('✓ JSON copied to clipboard'+(!$('#expOpts').hidden && expEnv && expEnv.missing.size && !expEnv.kept ? `\n⚠ ${expEnv.missing.size} {{$…}} could not be filled in and stay as they are` : ''),'ok');
};
$('#expDownload').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([$('#expText').value],{type:'application/json'}));
  a.download=expFile+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};

function reset(){
  const env=curItem()?.state?.envId;      // Reset keeps the workflow's environment (like its name); a new workflow has none
  state={nodes:[],edges:[],view:{x:0,y:0,k:1},seq:1,counters:{}};
  if(env) state.envId=env;
  layer.textContent=''; els.clear(); selected=null;
  const r=canvas.getBoundingClientRect(), cy=Math.max(200,r.height/2-NODE_H/2);
  addNode('start',70,cy);      // a new workflow only needs Start; End is optional
  renderPanel(); applyView(); renderEdges(); renderEnvPick(); save(); fit();
}

/** Import from a parsed JSON object — always creates a new workflow, never overwrites the open one */
function importFromObject(obj, name){
  if(!obj || !Array.isArray((obj.workflowDefinition||obj).nodes)) throw new Error('no "nodes" array found');
  newWorkflow(name || undefined);
  const r=importWorkflow(obj); histReset();      // the import opens as a new workflow, so its history starts here
  toast(`✓ Imported as new workflow "${curItem().name}"\n${state.nodes.length} nodes, ${state.edges.length} edges`+(r.unknown?`\n(${r.unknown} node(s) with an unknown nodeType → converted to Tool)`:'')+(r.synced?`\n(outputSchema of ${r.synced} Agent node(s) updated from the Agents tab)`:'')+(r.back?`\n(${backNote(r.back)})`:''),'ok');
}
let impMode='workflow';
const openImp=(mode)=>{
  impMode = mode==='agent' || mode==='env' ? mode : 'workflow';
  $('#impHead b').textContent = impMode==='agent' ? 'Import agents from JSON' : impMode==='env' ? 'Import environments from JSON' : 'Import workflow from JSON';
  $('#impText').placeholder = impMode==='agent'
    ? 'Paste agent JSON here (Ctrl/Cmd+V) — one agent object or an array of agents. An "AgentId" GUID is optional; one is generated when it is missing.'
    : impMode==='env'
    ? 'Paste environment JSON here (Ctrl/Cmd+V) — a Postman environment export { "name", "values": [ { "key", "value", "enabled" } ] }, an array of them, or { "name", "values": { "key": "value" } }.'
    : 'Paste workflow JSON here (Ctrl/Cmd+V) — workflowDefinition or { nodes, edges } format…';
  $('#impErr').textContent=''; $('#imp').hidden=false; $('#impText').focus();
};
const closeImp=()=>{ $('#imp').hidden=true; };
function submitImp(){
  const txt=$('#impText').value.trim();
  if(!txt){ $('#impErr').textContent='Nothing to import — paste JSON or choose a file.'; return; }
  if(impMode==='workflow' && typeof looksLikeCurl==='function' && looksLikeCurl(txt)){ $('#impText').value=''; closeImp(); openCurl(txt,null); return; }      // a curl command → HTTP node (js/curl-import.js)
  try{
    if(impMode==='agent') importAgents(JSON.parse(txt)); else if(impMode==='env') importEnvs(JSON.parse(txt)); else importFromObject(JSON.parse(txt));
    $('#impText').value=''; closeImp();
  }catch(e){ $('#impErr').textContent='Could not import: '+e.message; }
}
$('#btnImport').onclick=()=>openImp('workflow');
$('#impClose').onclick=closeImp; $('#impCancel').onclick=closeImp;
$('#imp').addEventListener('pointerdown',e=>{ if(e.target.id==='imp') closeImp(); });   // click the dimmed backdrop to close
$('#impGo').onclick=submitImp;
$('#impText').addEventListener('input',()=>{ $('#impErr').textContent=''; });
$('#impText').addEventListener('keydown',e=>{ if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){ e.preventDefault(); submitImp(); } });
$('#impFile').onclick=()=>$('#fileImport').click();
$('#fileImport').onchange=async ev=>{
  const f=ev.target.files[0]; ev.target.value=''; if(!f) return;
  try{
    const obj=JSON.parse(await f.text());
    if(impMode==='agent') importAgents(obj); else if(impMode==='env') importEnvs(obj); else importFromObject(obj, f.name.replace(/\.json$/i,'').trim());
    closeImp();
  }catch(e){ $('#impErr').textContent='Could not import: '+e.message; }
};
$('#panelClose').onclick=()=>select(null);
$('#panelDup').onclick=()=>{ if(selected && selected.kind==='node') duplicateNode(selected.id); };
$('#btnFit').onclick=fit;
$('#btnLayout').onclick=()=>autoLayout();
$('#btnLayout').onpointerenter=()=>loadElk().catch(()=>{});      // get the library while the pointer is on its way
$('#btnValidate').onclick=validate;
$('#btnExport').onclick=openExp;
$('#btnClear').onclick=()=>{ if(confirm('Clear everything in this workflow and start over?\n(The workflow name is kept)')){ actTag('user','workflow.reset','Reset'); reset(); } };
