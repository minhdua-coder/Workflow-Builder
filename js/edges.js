/* ===================== Edges ===================== */
/** Number of edges leaving a Loop output: 'loop' = to a child node (in the body) · 'done' = to any other node. */
const loopOutCount=(l,kind)=>state.edges.filter(e=>e.from===l.id && inBody(l,byId(e.to))===(kind==='loop')).length;
/** Returns an error string if the connection is not allowed, null if it is valid. */
function canConnect(srcId,dstId){
  if(srcId===dstId) return 'A node cannot be connected to itself';
  const s=byId(srcId), d=byId(dstId);
  if(!s||!d) return 'Node does not exist';
  if(s.type==='end')  return 'End has no output';
  if(d.type==='start')return 'Start has no input';
  if(state.edges.some(e=>e.from===srcId&&e.to===dstId) && !(hasInputs(d) && hasCases(s))) return 'These two nodes are already connected';      // several outputs of one Switch / Conditional Split may go into the same Merge
  const pair = inBody(s,d) || inBody(d,s);      // Loop ↔ child node: both directions are allowed
  if(!pair && state.edges.some(e=>e.from===dstId&&e.to===srcId)) return 'An edge in the opposite direction already exists';
  if(isIf(s) && ifBothUsed(s) && !inBody(d,s)) return 'Both outputs of this If/Else are already connected (true and false) — move or remove one of those edges first';
  if(s.type==='loop' && !inBody(d,s)){            // each Loop output connects to only 1 node: body (to the first child node) · completed (to the next node)
    const kind=inBody(s,d)?'loop':'done';
    if(loopOutCount(s,kind)>=1) return kind==='loop' ? 'The body port connects only to the FIRST node of the body — later nodes chain from that node' : 'The Loop\'s completed port can connect to only 1 node';
  }
  if(inBody(d,s)) return null;                    // child node → Loop = return path (going backwards is allowed)
  return null;
}

/** Edges leaving a Switch / Conditional Split need their own unique port numbers (old data / JSON without SourceHandle → assigned in order). */
function fixPorts(){
  for(const n of state.nodes){
    const own=state.edges.filter(e=>e.from===n.id);
    if(!hasCases(n)){ own.forEach(e=>{ delete e.port; }); continue; }
    if(isIf(n)){ fixIfPorts(n); continue; }      // If/Else: true (0) and false ('default') only
    if(isFork(n)) fixForkPorts(n);      // Fork: no default output
    const taken=new Set();
    let hasDefault=false;      // at most one edge can leave from the fixed "default" dot
    for(const e of own){
      if(e.port==='default' && !hasDefault){ hasDefault=true; continue; }
      if(Number.isInteger(e.port) && !taken.has(e.port)) taken.add(e.port); else delete e.port;
    }
    let p=0; for(const e of own) if(e.port!=='default' && !Number.isInteger(e.port)){ while(taken.has(p)) p++; e.port=p; taken.add(p); }
    ensureCases(n);
  }
  for(const n of state.nodes){      // the same for the input dots of a Merge
    const own=state.edges.filter(e=>e.to===n.id);
    if(!hasInputs(n)){ own.forEach(e=>{ delete e.inPort; }); continue; }
    const taken=new Set(), room=n.meta.inputs.length+own.length;
    for(const e of own) if(Number.isInteger(e.inPort) && e.inPort<room && !taken.has(e.inPort)) taken.add(e.inPort); else delete e.inPort;
    for(const e of own) if(!Number.isInteger(e.inPort)) e.inPort=nextInput(n);
    ensureInputs(n);
  }
}
/** Rebuild the input dots of a Merge: one per branch with its name + 1 empty dot. */
function syncInputs(n){
  const el=els.get(n.id); if(!el) return;
  const sl=dotSlots(n,'in'), nameOf=i=>n.meta.inputs[i] ? n.meta.inputs[i].alias.trim() : null;
  const offIn=i=>!nodeOff(n) && edgeOff(inEdge(n,i));      // the branch into input i is blocked (js/branches.js)
  const sig=sizeOf(n).h+JSON.stringify(sl.map(i=>[i,!!inEdge(n,i),nameOf(i),offIn(i)]));
  if(el._sig===sig) return; el._sig=sig;
  el.querySelectorAll('.port.in,.plabel').forEach(x=>x.remove());
  const hgt=sizeOf(n).h; el.style.height=hgt+'px';
  sl.forEach((i,at)=>{
    const used=!!inEdge(n,i), nm=nameOf(i), top=dotTop(n,at,sl.length);
    el.append(h('div',{class:'port in '+(used?'used':'free')+(spareDot(n,'in',i)?' spare':'')+(offIn(i)?' off':''),'data-side':'in','data-port':i,style:`top:${top}px`,
      title:nm==null ? 'Connect a node here to add a branch' : `Branch ${i+1}${nm?` "${nm}"`:''} — ${used?'connected':'not connected (left out of the exported JSON), drag from this dot to connect a node'}`}));
    if(nm!=null) el.append(h('div',{class:'plabel pl-in'+(nm&&used?'':' empty')+(offIn(i)?' off':''),style:`top:${top-14}px`},nm||'⚠ no name'));
  });
}
/** Rebuild the Switch output dots: one per edge + 1 empty dot; the node grows taller as dots are added. */
function syncSwitch(n){
  const el=els.get(n.id); if(!el) return;
  const sl=dotSlots(n,'out'), used=new Set(state.edges.filter(e=>e.from===n.id).map(e=>e.port));
  const split=n.type==='split', iff=isIf(n), fork=isFork(n), nameOf=p=>iff ? (p==='default' ? 'false' : 'true') : fork ? (n.meta.cases[p] ? forkName(n,p) : '') : split && n.meta.cases[p] ? `Case ${p+1}${n.meta.cases[p].label.trim() ? ` "${n.meta.cases[p].label.trim()}"` : ''}` : '';
  if(fork){ const sm=el.querySelector('.lbl small'); if(sm) sm.textContent=forkModeLabel(n); }      // the node shows how its branches run
  const sig=sizeOf(n).h+':'+sl.map(p=>p+(used.has(p)?'u':'f')+(caseOff(n,p)?'x':'')+nameOf(p)).join(',');
  if(el._sig===sig) return; el._sig=sig;
  el.querySelectorAll('.port.out,.plabel').forEach(x=>x.remove());
  const h=sizeOf(n).h; el.style.height=h+'px';
  sl.forEach((p,i)=>{
    const d=document.createElement('div');
    const dflt=p==='default', top=dotTop(n,i,sl.length);
    d.className='port out '+(used.has(p)?'used':'free')+(spareDot(n,'out',p)?' spare':'')+(dflt?' dflt':'')+(iff && !dflt?' iftrue':'')+(caseOff(n,p)?' off':''); d.dataset.side='out'; d.dataset.port=p;
    d.title=iff ? `${nameOf(p)} output — ${p==='default' ? 'taken when the conditions do not hold' : 'taken when the conditions hold'}. `+(used.has(p) ? 'Already connected' : 'Drag from this dot to connect a node')
      : dflt ? (used.has(p)?'Default output already connected':split ? 'Default output — gets the items that match no case. Drag from this dot to connect a node' : 'Default output — taken when no case matches. Drag from this dot to connect a node')
                 : (nameOf(p) ? nameOf(p)+' — ' : '')+(used.has(p)?'Output already connected':nameOf(p) ? 'drag from this dot to connect a node' : 'Drag from this dot to connect another node');
    if(caseOff(n,p)) d.title=`${dflt ? 'default' : nameOf(p)||`Case ${p+1}`} — blocked: greyed and left out of the exported JSON. Select its edge and press Unblock`;
    d.style.top=top+'px';
    el.appendChild(d);
    if(dflt || iff){ const lb=document.createElement('div'); lb.className='plabel pl-dflt'+(iff && !dflt ? ' pl-true' : '')+(spareDot(n,'out',p)?' spare':'')+(caseOff(n,p)?' off':''); lb.textContent=iff ? nameOf(p) : 'default'; lb.style.top=(top-7)+'px'; el.appendChild(lb); }
  });
}

/** Label shown on an edge leaving a Switch: "label = value" of the matching case. Conditional Split: the label, or the conditions when there is none. */
function edgeLabel(e){
  const s=byId(e.from);
  if(isIf(s)) return ifEdgeLabel(s,e);
  if(isFork(s)) return forkEdgeLabel(s,e);
  if(hasCases(s) && e.port==='default') return {text:'default', empty:false, dflt:true};
  if(!hasCases(s) || !Number.isInteger(e.port)) return null;
  const c=s.meta.cases[e.port], cut=(t,max=28)=>t.length>max ? t.slice(0,max-1)+'…' : t;
  if(s.type==='split'){
    const lab=String(c?.label??'').trim(), on=(c?.conditions||[]).some(filledCondition);
    return on ? {text:lab ? cut(lab) : cut(caseSummary(c,aliasOf(s.meta)),20), empty:false} : {text:cut(`⚠ ${lab ? lab+': ' : ''}no condition`), empty:true};
  }
  if(isNullCase(c)){ const lab=String(c.label??'').trim(); return {text:lab ? cut(lab,18)+': is null' : 'is null', empty:false}; }
  let t=c ? [c.label,c.value].map(x=>String(x??'').trim()).filter(Boolean).join(' = ') : '';
  const empty=!t; if(empty) t='⚠ label / value not set'; else t=cut(t);
  return {text:t, empty};
}

/** The label drawn on the canvas: the default edge has none, since its dot already says "default" (unless the Switch is hidden in a collapsed group). */
const canvasLabel=e=>{ const l=edgeLabel(e); return l && l.dflt && !isHidden(e.from) ? null : l; };

/** Moving dashes on the edges: a view setting of this browser, not part of the workflow. Off = still edges: plain lines, and still dashes on edges styled as dashed. */
const MOTION_KEY='workflow-builder-edge-motion';
let edgeMotion=true; try{ edgeMotion=localStorage.getItem(MOTION_KEY)!=='off'; }catch(e){}
function syncMotionBtn(){
  const b=$('#btnMotion'); b.setAttribute('aria-pressed',edgeMotion);
  b.title=edgeMotion ? 'Edge motion is on — click to stop the moving dashes' : 'Edge motion is off — click to show the moving dashes';
}
$('#btnMotion').onclick=()=>{ edgeMotion=!edgeMotion; try{ localStorage.setItem(MOTION_KEY,edgeMotion?'on':'off'); }catch(e){} syncMotionBtn(); renderEdges(); };
syncMotionBtn();

function renderEdges(){
  gEdges.textContent=''; showSeg(null);
  queueMicrotask(()=>{ try{ refreshScopes(); }catch(e){} });
  state.nodes.forEach(n=>{ if(hasCases(n)) syncSwitch(n); else if(hasInputs(n)) syncInputs(n); placeDots(n); });      // placeDots: input top / output bottom (js/port-sides.js)
  paintOff();      // nodes of a switched-off branch are grey (js/branches.js)
  const offE=offParts().edges;
  handles=null;
  const runs=new Set();      // return paths that share one run get one label
  const isSel=e=>!!selected && selected.kind==='edge' && selected.id===e.id;
  for(const e of [...state.edges.filter(e=>!isSel(e)),...state.edges.filter(isSel)]){      // the selected edge is drawn last, so it wins where edges overlap
    const de=drawnEnds(e); if(!de) continue;      // an edge inside a collapsed group is not drawn; one into / out of it ends on the block (groups.js)
    const {s,d,via}=de, s0=byId(e.from);
    const geo=edgeGeom(de.e,s,d), {ret,rg}=geo, dPath=geo.path, sel=isSel(e);
    const st=e.style||{}, w=st.width||EDGE_W, dashed=st.line==='dashed';
    const off=offE.has(e.id), g=svgEl('g',{class:'edge-g'+(conn && conn.re===e?' moving':'')+(off?' off':'')+(via?' via-group':'')});
    if(sel){ const halo=svgEl('path',{d:dPath,class:'edge-halo'}); halo.style.strokeWidth=w+9; g.append(halo); }
    const hit=svgEl('path',{d:dPath,class:'edge-hit','data-edge':e.id});
    const vis=svgEl('path',{d:dPath,class:'edge','marker-end': st.color||dashed||st.width ? markerFor(st.color||(dashed&&edgeMotion?'#e00842':'#adb1b5'),w) : 'url(#ar)'});
    g.append(hit,vis);
    const flow=svgEl('path',{d:dPath,class:'edge-flow'});   // conveyor belt: dashes run along the edge in the arrow direction (source → target)
    flow.style.animationDelay=`-${((performance.now()/1000)%FLOW_PERIOD).toFixed(3)}s`;  // keep the phase when redrawing
    if(st.width) vis.style.strokeWidth=flow.style.strokeWidth=w;
    if(st.color){ vis.style.stroke=`color-mix(in srgb, ${st.color} 42%, #fff)`; flow.style.stroke=st.color; }
    if(!edgeMotion){ flow.style.animation='none'; if(!st.color) flow.style.stroke='var(--ch-300)'; else vis.style.stroke=st.color; }
    if(dashed) vis.style.stroke='none';                      // dashed = no continuous line underneath, only the dashes
    if(edgeMotion || dashed) g.append(flow);
    gEdges.appendChild(g);
    const len=ret ? 0 : vis.getTotalLength();
    if(sel && !via) handles={e,geo,vis};      // an edge to a collapsed block cannot be bent: no handles
    if(e.blocked) g.append(blockMark(e,vis));      // barrier bar near the start of a blocked edge (js/branches.js)
    if(ret && !runs.has(e.to+rg.yb) && runs.add(e.to+rg.yb)){   // label for the Loop return path (TargetHandle = continue)
      const lt=svgEl('text',{class:'edge-lbl',x:(rg.xl+rg.xr)/2,y:rg.yb-(sel?14:6)}); lt.textContent='continue'; g.append(lt);
    }
    let lab=ret ? null : canvasLabel(e);
    if(lab && caseOff(s0,e.port)) lab={...lab, text:'blocked · '+lab.text, empty:false, off:true};
    else if(lab && off) lab={...lab, empty:false, off:true};      // a case of a Switch / Conditional Split that lies after a blocked edge: grey too
    if(lab){   // Switch / Conditional Split: the case label + value are shown on the edge (click to open the panel and edit)
      const pt=labelAt(e,geo,vis,len);
      const pill=svgEl('g',{class:'edge-pill'+(lab.empty?' empty':'')+(lab.off?' off':'')+(ed && (ed.kind==='label' || ed.kind==='rot') && ed.id===e.id && ed.moved?' dragging':''),'data-case-edge':e.id,
        transform:`translate(${pt.x},${pt.y})`+(e.lrot ? ` rotate(${e.lrot})` : '')});      // e.lrot = turned by hand (degrees, clockwise)
      const tip=svgEl('title'); tip.textContent='Click to edit this case · drag to move the label'+(e.lbl||e.lrot?' · double-click to put it back':'');
      const tx=svgEl('text',{y:0}); tx.textContent=lab.text; pill.append(tip,tx);
      g.append(pill);
      const bb=tx.getBBox();
      const rc=svgEl('rect',{x:bb.x-6,y:bb.y-3,width:bb.width+12,height:bb.height+6,rx:(bb.height+6)/2});
      pill.insertBefore(rc,tx);
      if(sel && handles) handles.lbl={x:pt.x, y:pt.y, h:bb.height+6};      // where the rotate handle goes (drawHandles)
    }
  }
  drawHandles(); syncEdgeBar(); renderGroups();      // group frames follow their nodes
}

/** The block mark: a red and white barrier bar across the edge (like a toll-gate barrier), near its start (after the case
 *  label of a Switch / Conditional Split). Clicking it selects the edge, so it can be unblocked in the edge toolbar. */
function blockMark(e,vis){
  const len=vis.getTotalLength(), L=Math.min(len/2, isCaseEdge(e) ? Math.max(26,len*.4-34) : 26);
  const p=vis.getPointAtLength(L), q=vis.getPointAtLength(Math.min(len,L+1)), a=Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI;
  const m=svgEl('g',{class:'block-mark','data-edge':e.id,transform:`translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`});
  const tip=svgEl('title'); tip.textContent='Blocked from here: this edge and everything after it do not run and are left out of the exported JSON · click to select the edge';
  const bar=svgEl('g',{transform:`rotate(${a.toFixed(1)})`});      // the bar stands across the edge
  bar.append(svgEl('rect',{class:'bm-hit',x:-8,y:-16,width:16,height:32}), svgEl('rect',{class:'bm-bar',x:-3.5,y:-13,width:7,height:26,rx:2}),
    ...[-6.5,0,6.5].map(y=>svgEl('rect',{class:'bm-stripe',x:-3.5,y:y-1.6,width:7,height:3.2})));
  m.append(tip,bar); return m;
}

/* ---------- Label of a Switch / Conditional Split edge: where it sits, dragging it ----------
   e.lbl = {t, dx, dy} (only when moved by hand): t = how far along the path (0 = start, 1 = end), dx / dy = offset from that point in canvas px.
   Because t is a share of the path, the label follows when nodes move, the path is bent or Arrange runs. Display only (docs/edge-appearance.md). */
const LBL_SNAP=8, LBL_MAX=240;      // closer than LBL_SNAP px to the line: sits on it · never further than LBL_MAX px from it
function labelAt(e,geo,vis,len){
  const L=e.lbl ? len*e.lbl.t : geo.lane ? Math.min(len*.4,GAP_X+40) : len*.4;      // default: a long edge near its start, where it is told apart from its neighbours
  const p=vis.getPointAtLength(L);
  return e.lbl ? {x:p.x+(e.lbl.dx||0), y:p.y+(e.lbl.dy||0)} : {x:p.x, y:p.y};
}
/** Nearest point of the path to q: {L, len, p}. */
function nearestOnPath(vis,q){
  const len=vis.getTotalLength(), n=Math.min(600,Math.max(60,Math.ceil(len/3)));
  let bl=0, bd=Infinity;
  for(let i=0;i<=n;i++){ const r=vis.getPointAtLength(len*i/n), d=(r.x-q.x)**2+(r.y-q.y)**2; if(d<bd){ bd=d; bl=len*i/n; } }
  for(let st=len/n/2; st>.25; st/=2) for(const L of [bl-st,bl+st]) if(L>=0 && L<=len){ const r=vis.getPointAtLength(L), d=(r.x-q.x)**2+(r.y-q.y)**2; if(d<bd){ bd=d; bl=L; } }
  return {L:bl, len, p:vis.getPointAtLength(bl)};
}
function labelDragMove(e,w){
  const vis=handles && handles.e===e ? handles.vis : null; if(!vis) return;
  const q={x:w.x+ed.gx, y:w.y+ed.gy}, {L,len,p}=nearestOnPath(vis,q);
  let dx=q.x-p.x, dy=q.y-p.y; const d=Math.hypot(dx,dy);
  if(d<LBL_SNAP/state.view.k){ dx=0; dy=0; } else if(d>LBL_MAX){ dx*=LBL_MAX/d; dy*=LBL_MAX/d; }
  e.lbl={t:len ? +(L/len).toFixed(4) : .4, dx:Math.round(dx), dy:Math.round(dy)};
  renderEdges();
}

/** Turning the label (draw.io style): the round-arrow handle above the selected edge's label. Steps of 15°, Shift = any whole degree.
 *  e.lrot in degrees, -179 – 180, clockwise as on screen; left out when 0. Display only (Appearance.Label.Rotation, docs/edge-appearance.md). */
const LBL_ROT_STEP=15;
const normDeg=a=>{ a=((a%360)+360)%360; return a>180 ? a-360 : a; };
function labelRotMove(e,w,free){
  const c=ed.c, a=Math.atan2(w.x-c.x, c.y-w.y)*180/Math.PI;      // 0 = handle straight above the label
  let r=normDeg(free ? Math.round(a) : Math.round(a/LBL_ROT_STEP)*LBL_ROT_STEP);
  if(r===-180) r=180;
  if(r) e.lrot=r; else delete e.lrot;
  renderEdges();
}
/** Where the rotate handle sits: above the label in its own (turned) frame, the same screen distance at any zoom. */
function lblRotPos(e,l){
  const r=(e.lrot||0)*Math.PI/180, d=l.h/2+18/state.view.k;
  return {x:l.x+Math.sin(r)*d, y:l.y-Math.cos(r)*d};
}

/* ---------- Selected edge: handles + toolbar ---------- */
let handles=null;            // {e, geo, vis} of the selected edge as drawn last
/** How far along the path each of its points lies: [0, …points, total length]. */
function pathStops(vis,pts){
  const len=vis.getTotalLength(), n=Math.min(500,Math.max(40,Math.ceil(len/4))), out=[0];
  if(pts.length){
    const smp=Array.from({length:n+1},(_,i)=>vis.getPointAtLength(len*i/n)); let from=0;
    for(const p of pts){
      let bi=from, bd=Infinity;
      for(let i=from;i<=n;i++){ const q=(smp[i].x-p.x)**2+(smp[i].y-p.y)**2; if(q<bd-.01){ bd=q; bi=i; } }
      out.push(len*bi/n); from=bi;
    }
  }
  return [...out,len];
}
/** Green handles on both ends of the selected edge (draw.io style: green dot with a white x, centred on the end):
 *  drag one to another node (or a Switch / Conditional Split / Merge dot) to move that end.
 *  They sit exactly where the edge meets the node port: geo.a (start) and geo.b (end), the same points the path is built from. */
function putEnds(geo,put){
  put('end','src',geo.a,'Drag to another node to change where the edge starts',null,13);
  put('end','dst',geo.b,'Drag to another node to change where the edge ends',null,13);
}
function handleMaker(items){
  return (kind,idx,p,title,icon,r=16,rot=0)=>{
    const g=svgEl('g',{class:'eh '+kind,'data-eh':kind,'data-i':idx,transform:`translate(${p.x},${p.y})`}), z=svgEl('g');
    z.append(svgEl('circle',{class:'hit',r}));
    z.append(svgEl('circle',{class:'dot',r:kind==='end'?6.5:7}));
    if(kind==='end') z.append(svgEl('path',{class:'x',d:'M-2.6,-2.6 L2.6,2.6 M2.6,-2.6 L-2.6,2.6'}));
    if(icon) z.append(svgEl('path',{d:icon,transform:`rotate(${rot})`}));
    const t=svgEl('title'); t.textContent=title; g.append(t,z); items.push(g);
  };
}
function drawHandles(){
  edgeUi.textContent='';
  const items=[], put=handleMaker(items), k=state.view.k;
  if(handles){
  const {e,geo,vis}=handles, dots=geo.shape==='step' && !geo.vert?[]:geo.pts, stops=pathStops(vis,dots), len=stops[stops.length-1];
  const ARROWS='M0,-3.6 V3.6 M-2,-1.8 L0,-3.8 L2,-1.8 M-2,1.8 L0,3.8 L2,1.8';
  if(geo.segs){      // stepped / straight: the line itself is dragged; a small grip per part only where there is no pointer to hover with
    geo.segs.forEach((g,i)=>{
      const l=Math.hypot(g.q[0]-g.p[0],g.q[1]-g.p[1]);
      if(g.move && l*k>=40 && matchMedia('(hover:none)').matches) put('seg',i,{x:(g.p[0]+g.q[0])/2,y:(g.p[1]+g.q[1])/2},'Drag to move this part',ARROWS,16,segAngle(g)-90);
    });
  } else if(geo.ret){
    put('run',0,geo.runAt,'Drag up / down to move the return path · double-click to reset',ARROWS);
  } else {
    const lp=canvasLabel(e) ? labelAt(e,geo,vis,len) : null;      // no plus on top of the case label, so the label can still be grabbed
    for(let i=0;i<stops.length-1;i++) if(!geo.pts.length || (stops[i+1]-stops[i])*k>=76){ const m=(stops[i]+stops[i+1])/2, q=vis.getPointAtLength(m); if(!lp || Math.hypot(q.x-lp.x,q.y-lp.y)>34) put('add',i,q,'Drag to bend the edge','M-3,0 H3 M0,-3 V3'); }
  }
  putEnds(geo,put);
  if(handles.lbl) put('rot',0,lblRotPos(e,handles.lbl),`Drag to turn the label (steps of ${LBL_ROT_STEP}°, hold Shift for any angle)`+(e.lrot?` · now ${e.lrot}° · double-click to put it upright`:''),
    'M2.6,-2.2 A3.4,3.4 0 1 0 3.4,0.6 M2.6,-2.2 L2.9,-4.6 M2.6,-2.2 L0.3,-2.4',13);
  dots.forEach((p,i)=>put('pt',i,p,'Drag to move this bend · double-click to remove it'));
  }
  edgeUi.append(...items);
}
const EDGE_COLORS=[['Default',''],['Charcoal','#333d47'],['Red','#e00842'],['Amber','#d97706'],['Green','#16a34a'],['Blue','#2563eb'],['Purple','#5856d6']];
const selEdge=()=>selected && selected.kind==='edge' ? state.edges.find(e=>e.id===selected.id) : null;
/** Set (or with undefined: clear) one style key of the selected edge. */
function setEdgeStyle(key,val,e=selEdge()){
  if(!e) return;
  if(key==='shape'){ leaveStepped(e,val); if(e.lane && e.lane.back && val!=='step') delete e.lane; }
  const st={...e.style}; if(val===undefined) delete st[key]; else st[key]=val;
  if(Object.keys(st).length) e.style=st; else delete e.style;
  renderEdges(); save();
}
const isRet=e=>inBody(byId(e.to),byId(e.from));
/** The path was adjusted by hand. */
const hasOwnPath=e=>!!e.route || (isRet(e) ? Number.isFinite(e.run) : !!(e.points||[]).length);
/** From stepped to another shape: give that shape bends that follow the route. The route itself is kept, so switching back restores it (until a bend is moved). */
function leaveStepped(e,shape){
  const ret=isRet(e); if(!e.route || edgeShape(e,ret)!=='step' || edgeShape({style:{shape}},ret)==='step') return;
  const {a,b,corners:c}=edgeGeom(e,byId(e.from),byId(e.to)); if(!c) return;
  if(ret){ e.run=Math.round(runOf(c).y-b.y); return; }
  const p=[]; if(c.length<=4) p.push({x:c[1][0],y:(a.y+b.y)/2});
  for(let i=2;i<c.length-2;i+=2) p.push({x:(c[i][0]+c[i+1][0])/2,y:c[i][1]});
  e.points=p.map(q=>toRel(a,b,q.x,q.y));
}
(function buildEdgeBar(){
  const btn=(key,val,title,inner,cls='')=>{ const b=document.createElement('button'); b.type='button'; b.title=title; b.setAttribute('aria-label',title); b.className=cls; b.innerHTML=inner; b.dataset.k=key; b.dataset.v=val; return b; };
  const grp=(...bs)=>{ const g=document.createElement('div'); g.className='grp'; g.append(...bs); return g; };
  const ic=p=>`<svg viewBox="0 0 22 16" aria-hidden="true">${p}</svg>`;
  edgeBar.append(
    grp(btn('shape','curved','Curved line',ic('<path d="M2,13 C12,13 10,3 20,3"/>')), btn('shape','straight','Straight line',ic('<path d="M2,13 L20,3"/>')), btn('shape','step','Stepped line',ic('<path d="M2,13 H11 V3 H20"/>'))),
    grp(btn('line','','Solid line',ic('<path d="M2,8 H20"/>')), btn('line','dashed','Dashed line',ic('<path d="M2,8 H20" stroke-dasharray="3.4 4.4"/>'))),
    grp(btn('width','1.2','Thin line',ic('<path d="M3,8 H19" stroke-width="1.2"/>')), btn('width','','Normal line',ic('<path d="M3,8 H19" stroke-width="2.4"/>')), btn('width','4','Thick line',ic('<path d="M3,8 H19" stroke-width="5"/>'))),
    grp(...EDGE_COLORS.map(([n,c])=>{ const b=btn('color',c,n+' color','<i></i>','sw'); b.style.setProperty('--sw',c||'linear-gradient(135deg,#adb1b5 50%,#e00842 50%)'); return b; })),
    grp(btn('block','','Block from here for debugging: this edge and everything after it do not run, turn grey and are left out of the exported JSON','Block from here','act')),
    grp(btn('reset','','Put the path back to automatic','Reset path','act'), btn('lreset','','Put the label back in its usual place, upright','Reset label','act'), btn('delete','','Delete this edge (Delete key)','Delete','act danger')));
  edgeBar.addEventListener('click',ev=>{
    const b=ev.target.closest('button'), e=selEdge(); if(!b || !e) return;
    edgeAct(e,b.dataset.k,b.dataset.v);
  });
})();
/** One edge action, from the edge toolbar or the edge panel (js/panel-edge.js). */
function edgeAct(e,k,v){
  if(k==='delete') return removeEdge(e.id);
  if(k==='block'){ setEdgeBlocked(e,!e.blocked); return; }
  if(k==='lreset'){ delete e.lbl; delete e.lrot; renderEdges(); save(); return; }
  if(k==='reset'){ if(!hasOwnPath(e)) delete e.lane; delete e.points; delete e.route; delete e.run; renderEdges(); save(); return; }
  if(k==='shape') return setEdgeStyle('shape', v===(isRet(e)?'step':'curved') ? undefined : v, e);
  setEdgeStyle(k, v==='' ? undefined : k==='width' ? Number(v) : v, e);
}
/** The floating edge toolbar is no longer shown: a selected edge opens the right-hand panel like a node (js/panel-edge.js). The bar's code stays for its button logic. */
function syncEdgeBar(){
  edgeBar.hidden=true;
  if(typeof syncEdgePanel==='function') syncEdgePanel();
  const e=selEdge(); if(!e) return;
  const ret=isRet(e), st=e.style||{}, cur={shape:edgeShape(e,ret), line:st.line||'', width:String(st.width||''), color:st.color||''};
  edgeBar.querySelectorAll('button').forEach(b=>{
    const k=b.dataset.k;
    if(k in cur) b.setAttribute('aria-pressed', cur[k]===b.dataset.v);
    if(k==='shape' && b.dataset.v==='straight') b.hidden=ret;                       // a straight return path would run through the nodes
    if(k==='reset') b.disabled = !hasOwnPath(e) && !e.lane;
    if(k==='lreset') b.hidden = !e.lbl && !e.lrot;
    if(k==='block'){      // any edge (js/branches.js)
      const on=!!e.blocked; b.textContent=on ? 'Unblock' : 'Block from here'; b.setAttribute('aria-pressed',on);
      b.title=on ? 'Blocked from here: this edge and everything after it are grey and left out of the exported JSON — click to run them again'
                 : 'Block from here for debugging: this edge and everything after it do not run, turn grey and are left out of the exported JSON';
    }
  });
}
/** Keep the toolbar away from the spot that was just clicked, so a second click never lands on one of its buttons. */
function placeEdgeBar(clientY){ const r=canvas.getBoundingClientRect(); edgeBar.classList.toggle('top', clientY-r.top>r.height-220); }

/* ---------- Dragging an edge: bends, return path, ends ---------- */
let ed=null;                 // {id, pid, kind:'pt'|'add'|'line'|'seg'|'run'|'end', i, sx, sy, w0, moved, pill}
let lastTap=null;            // to recognize a double click / double tap on a handle (handles are redrawn, so dblclick is not reliable)
function edgeDragStart(ev,id,kind,i,pill){
  if(viaCollapsed(id)){ ed=null; return; }      // drawn to a collapsed group's block: select only (groups.js)
  ed={id, pid:ev.pointerId, kind, i, sx:ev.clientX, sy:ev.clientY, w0:toWorld(ev.clientX,ev.clientY), touch:ev.pointerType==='touch', moved:false, pill};
}
function edgeDragMove(ev){
  const e=state.edges.find(x=>x.id===ed.id), s=e&&byId(e.from), d=e&&byId(e.to); if(!e||!s||!d){ ed=null; document.body.classList.remove('segdrag'); return; }
  const w=toWorld(ev.clientX,ev.clientY);
  if(ed.kind==='label'){      // the label of a Switch / Conditional Split edge: moved along the edge and off it
    if(!ed.moved){
      if(Math.hypot(ev.clientX-ed.sx,ev.clientY-ed.sy)<(ed.touch?8:4)) return;
      ed.moved=true; select({kind:'edge',id:e.id}); placeEdgeBar(ed.sy);
      const pg=handles && handles.e===e ? labelAt(e,handles.geo,handles.vis,handles.vis.getTotalLength()) : ed.w0;
      ed.gx=pg.x-ed.w0.x; ed.gy=pg.y-ed.w0.y;      // keep the spot where the label was grabbed under the pointer
    }
    labelDragMove(e,w); return;
  }
  if(ed.kind==='rot'){      // the rotate handle of the label
    if(!ed.moved){
      if(Math.hypot(ev.clientX-ed.sx,ev.clientY-ed.sy)<(ed.touch?6:3)) return;
      if(!handles || handles.e!==e || !handles.lbl){ ed.kind='none'; return; }
      ed.moved=true; ed.c={x:handles.lbl.x, y:handles.lbl.y};
    }
    labelRotMove(e,w,ev.shiftKey); return;
  }
  if(!ed.moved){
    if(Math.hypot(ev.clientX-ed.sx,ev.clientY-ed.sy)<(ed.touch?8:4)) return;      // a small hand tremor is still a click
    ed.moved=true;
    if(ed.pill){ select({kind:'edge',id:e.id}); placeEdgeBar(ed.sy); }
    if(ed.kind==='end') return startReconnect(e,ed.i,ev);
    pinSides(e);      // a side Auto picked stays once the edge gets bends of its own (js/port-sides.js)
    if(edgeGeom(e,s,d).lane){ ownPoints(e); if(ed.kind==='add') ed.kind='line'; }
    const geo=edgeGeom(e,s,d);
    if(geo.segs && ed.kind!=='pt'){ if(!segDragStart(geo)) ed.kind='none'; }
    else if(geo.ret){ ed.kind='run'; ed.y0=geo.rg.yb; }
    else if(ed.kind!=='pt'){
      if(ed.kind==='line'){      // grabbed the line itself: the new bend goes between its neighbours along the path
        const pth=handles.vis, stops=pathStops(pth,geo.pts), len=stops[stops.length-1];
        let bl=0, bd=Infinity; for(let i=0;i<=200;i++){ const q=pth.getPointAtLength(len*i/200), dd=(q.x-ed.w0.x)**2+(q.y-ed.w0.y)**2; if(dd<bd){ bd=dd; bl=len*i/200; } }
        ed.i=stops.slice(1,-1).filter(l=>l<bl).length;
      }
      e.points=[...(e.points||[])]; e.points.splice(ed.i,0,toRel(geo.a,geo.b,w.x,w.y)); ed.kind='pt';
    }
  }
  if(conn){ updatePreview(ev); return; }
  const {a,b}=edgeEnds(s,d,e);
  if(ed.kind==='none') return;
  if(ed.kind==='seg'){ segDragMove(e,a,b,w); renderEdges(); showSeg(edgeGeom(e,s,d).segs[ed.at]); return; }
  delete e.route;                                  // a bend was moved: the stepped route it came from no longer applies
  if(ed.kind==='run') e.run=Math.round(ed.y0+w.y-ed.w0.y-b.y);
  else e.points[ed.i]=toRel(a,b,Math.round(w.x),Math.round(w.y));
  renderEdges();
}
function edgeDragEnd(ev,cancelled){
  const g=ed, e=state.edges.find(x=>x.id===g.id); ed=null;
  if(conn && conn.re){ if(cancelled) endConnect(); else finishConnect(ev); return; }
  if(g.kind==='seg') segDragEnd(e);
  if(g.moved){ save(); return; }
  if(cancelled || !e) return;
  if(g.pill){      // click a label on a Switch edge → open the Switch panel at the matching case · double-click a moved label → back to its usual place
    const now=performance.now(), key=g.id+'label';
    if((e.lbl || e.lrot) && lastTap && lastTap.key===key && now-lastTap.at<450){ lastTap=null; delete e.lbl; delete e.lrot; renderEdges(); save(); return; }
    lastTap={key,at:now};
    pendingFocus={id:e.from, idx:e.port}; select({kind:'node',id:e.from},'keep'); renderPanel(true); return;
  }
  if(g.kind==='rot'){      // double-click the rotate handle: upright again
    const now=performance.now(), key=g.id+'rot';
    if(e.lrot && lastTap && lastTap.key===key && now-lastTap.at<450){ lastTap=null; delete e.lrot; renderEdges(); save(); } else lastTap={key,at:now};
    return;
  }
  if(g.kind==='pt' || g.kind==='run'){
    const now=performance.now(), key=g.id+g.kind+g.i;
    if(lastTap && lastTap.key===key && now-lastTap.at<450){
      lastTap=null;
      if(g.kind==='pt') ownPoints(e);
      delete e.route; if(g.kind==='run') delete e.run; else { e.points.splice(g.i,1); if(!e.points.length) delete e.points; }
      renderEdges(); save();
    } else lastTap={key,at:now};
  }
}
/* Moving a whole part of a stepped or straight edge. ed.at = index of the moved part in the path as it is being drawn. */
function segDragStart(geo){
  const {a,b,dir,segs}=geo, j=ed.kind==='seg' ? ed.i : segAt(geo,ed.w0), g=segs[j]; if(!g || !g.move) return false;
  ed.kind='seg'; ed.step=geo.shape==='step';
  if(ed.step){
    const co=segs.slice(1,-1).map(x=>x.at), S=18, last=segs.length-1; ed.idx=j-1;
    if(j===0 || j===last){      // the part at a node: a short piece stays at the node, the rest moves
      if(j===0) co.unshift(a.x+dir*S,a.y);
      if(j===last) co.push(...(last===0 ? [] : [b.y]),b.x-dir*S);
      ed.idx=j===0 ? 1 : co.length-2;
    }
    ed.co=co; ed.at=ed.idx+1; ed.v0=g.at;
  } else {
    const P=geo.pts.map(p=>({x:p.x,y:p.y})), l=Math.hypot(g.q[0]-g.p[0],g.q[1]-g.p[1])||1, u={x:(g.q[0]-g.p[0])/l,y:(g.q[1]-g.p[1])/l};
    ed.n={x:-u.y,y:u.x}; ed.at=j;
    if(!P.length){ const m=Math.min(26,l*.22); P.push({x:a.x+u.x*m,y:a.y+u.y*m},{x:b.x-u.x*m,y:b.y-u.y*m}); ed.mv=[[0,1],[1,1]]; ed.at=1; }
    else{      // a part that ends at a node turns around it: the free corner goes further, so the line stays under the pointer
      const f=Math.min(1,Math.max(0,((ed.w0.x-g.p[0])*u.x+(ed.w0.y-g.p[1])*u.y)/l));
      ed.mv = j===0 ? [[0,1/Math.max(.4,f)]] : j===P.length ? [[j-1,1/Math.max(.4,1-f)]] : [[j-1,1],[j,1]];
    }
    ed.P=P;
  }
  document.body.style.setProperty('--segcur',segCursor(g)); document.body.classList.add('segdrag');
  return true;
}
function segDragMove(e,a,b,w){
  if(ed.step){
    const c=[...ed.co], i=ed.idx, y=i%2; let v=Math.round(ed.v0+(y ? w.y-ed.w0.y : w.x-ed.w0.x));
    for(const o of [i>=2?c[i-2]:y?a.y:null, i<=c.length-3?c[i+2]:y?b.y:null]) if(o!=null && Math.abs(v-o)<=7/state.view.k) v=o;      // snap in line with the neighbouring parts
    c[i]=v; e.route=tieRoute(a,b,c); delete e.run;
  } else {
    const k=(w.x-ed.w0.x)*ed.n.x+(w.y-ed.w0.y)*ed.n.y, P=ed.P.map(p=>({...p}));
    for(const [i,f] of ed.mv){ P[i].x+=ed.n.x*k*f; P[i].y+=ed.n.y*k*f; }
    e.points=P.map(p=>toRel(a,b,Math.round(p.x),Math.round(p.y))); delete e.route;
  }
}
function segDragEnd(e){
  document.body.classList.remove('segdrag');
  const s=e&&byId(e.from), d=e&&byId(e.to); if(!s||!d) return;
  const geo=edgeGeom(e,s,d), {a,b}=geo;
  if(geo.shape==='step'){
    if(geo.corners){ const c=tidyRoute(a,b,stepSegs(geo.corners).slice(1,-1).map(x=>x.at)); if(c.length && routePts(a,b,geo.dir,c)) e.route=tieRoute(a,b,c); else{ delete e.route; delete e.points; } }
  } else if(geo.pts.length){      // moved back onto the straight line between both ends → no corners left
    const l=Math.hypot(b.x-a.x,b.y-a.y)||1;
    if(geo.pts.every(p=>Math.abs((p.x-a.x)*(b.y-a.y)-(p.y-a.y)*(b.x-a.x))/l<=6/state.view.k)) delete e.points;
  }
  renderEdges();
}
/** Mouse over a stepped / straight edge: two-way arrow in the direction that part can move, and the part lights up. */
function hoverSeg(ev){
  const hit=ev.pointerType!=='touch' && ev.target.closest && ev.target.closest('.edge-hit'), e=hit && state.edges.find(x=>x.id===hit.dataset.edge);
  if(!e || viaCollapsed(e.id)){ if(hoverSeg.on){ hoverSeg.on=false; showSeg(null); } return; }
  const geo=edgeGeom(e,byId(e.from),byId(e.to)), g=geo.segs && geo.segs[segAt(geo,toWorld(ev.clientX,ev.clientY))];
  hit.style.cursor=g ? segCursor(g) : ''; showSeg(g); hoverSeg.on=true;
}
/** Drag one end of an edge to another node: works like drawing a new edge from the end that stays. The edge itself only changes on a valid drop. */
function startReconnect(e,end,ev){
  const s=byId(e.from), d=byId(e.to), {a,b}=edgeEnds(s,d,e);
  conn = end==='src' ? {from:e.to, side:'in', p:b, re:e} : {from:e.from, side: inBody(s,d)?'loop':'out', port:e.port, p:a, re:e};
  document.body.classList.add('connecting');
  renderEdges(); updatePreview(ev);
}

function removeEdge(id){
  const old=state.edges.find(e=>e.id===id), src=byId((old||{}).from);
  if(old) releaseInput(old);
  state.edges=state.edges.filter(e=>e.id!==id);
  if(hasCases(src)) trimCases(src);
  if(selected&&selected.id===id) selected=null;
  renderEdges(); save();
}

/** panelMode: (empty) update the panel for the selection · 'hide' closes the panel · 'keep' leaves the current panel as is */
function select(sel,panelMode){
  if(sel && sel.kind==='node') revealNode(sel.id);      // a node inside a collapsed group: the group opens (groups.js)
  selected=sel;
  els.forEach((el,id)=>el.classList.toggle('selected', !!sel && sel.kind==='node' && sel.id===id));
  renderEdges();
  if(panelMode==='keep') return;
  if(panelMode==='hide') hidePanel(); else renderPanel();
}
