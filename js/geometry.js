/* ===================== Edge geometry ===================== */
/** Loop has 1 input (left) and 2 outputs on the right: "completed" (top) and "body" (bottom → nodes that run on each iteration). */
function portPos(n,side,port,plain){
  if(!plain && side==='in' && inSideFree(n) && sideOf(n,'in')==='top') return {x:n.x+widthOf(n)/2, y:n.y};            // docs/port-sides.md
  if(!plain && side==='out' && outSideFree(n) && sideOf(n,'out')==='bottom') return {x:n.x+widthOf(n)/2, y:n.y+sizeOf(n).h};
  const x = side==='in' ? n.x : n.x+widthOf(n);
  if(n.type==='loop' && side!=='in') return {x, y:n.y+(side==='loop' ? sizeOf(n).h-18 : 18)};      // the body dot stays 18 px above the bottom when the Loop is made taller
  if((hasCases(n) && side==='out') || (hasInputs(n) && side==='in')){      // several dots, stacked vertically and centered on the node height
    let sl=dotSlots(n,side,plain), i=sl.indexOf(port);      // spread evenly along the side; spare dots only while the node is open (docs/port-dots.md)
    if(i<0){ sl=dotSlots(n,side,false); i=sl.indexOf(port); if(i<0) i=sl.length-1; }
    return {x, y:n.y+dotTop(n,i,sl.length)};
  }
  return {x, y:n.y+sizeOf(n).h/2};
}
const inBody=(l,c)=>!!l && l.type==='loop' && !!c && l.meta.bodyNodeIds.includes(c.id);
/** Both ends of an edge. Loop → child node: leaves from the "body" port. Child node → Loop: return path (ret) into the Loop input.
 *  da / db = the way out of the source / target dot (unit vectors); vert = one end sits on the top or bottom of its node (docs/port-sides.md).
 *  plain = as if every dot sat on its usual side (Arrange works with those). */
function edgeEnds(s,d,e,plain){
  let a=portPos(s,'out',e&&e.port,plain), b=portPos(d,'in',e&&e.inPort,plain), ret=false, flip=false;
  if(inBody(s,d)) a=portPos(s,'loop');
  if(inBody(d,s)) ret=true;
  const so=plain || inBody(s,d) ? 'right' : sideOf(s,'out'), si=plain ? 'left' : sideOf(d,'in');
  if(so!=='right' || si!=='left') return {a,b,ret,flip,vert:true,da:SIDE_DIR[so],db:SIDE_DIR[si]};
  // The target does not have to be on the right: the side is picked automatically. If the target is left of the source, go from the source's left edge to the target's right edge.
  const fixedSide=n=>n.type==='loop' || hasCases(n) || hasInputs(n);          // Loop / Switch / Conditional Split have fixed dots on the right, Merge on the left
  if(!ret && !inBody(s,d) && !fixedSide(s) && !fixedSide(d) && !(e && e.lane && e.lane.back && !(e.points||[]).length && b.x<=a.x+36)){      // an arranged edge that goes back runs below the nodes, like a Loop return path
    const fa={x:s.x, y:a.y}, fb={x:d.x+widthOf(d), y:b.y};
    if(fa.x-fb.x > b.x-a.x){ a=fa; b=fb; flip=true; }
  }
  return {a,b,ret,flip,da:{x:flip?-1:1,y:0},db:{x:flip?1:-1,y:0}};
}
/** n8n-style return path: leaves the child node, runs back to the left of the Loop, then up into the Loop input.
 *  The horizontal run hugs the Loop and its body: on the side where the body lies, just past its last row, or the next free height when another node is there.
 *  Several return paths of one Loop share one run (and one way down to it, where nothing is in between), so they read as one line.
 *  The user can move the run when the edge is selected (e.run = its height relative to the Loop input, so it follows the Loop). */
function returnGeom(e,s,l,a,b){
  const kids=loopKids(l), own=new Set([l,...kids]), foot=n=>n.y+sizeOf(n).h+LABEL_ROOM;
  const far=Math.max(a.x,...kids.filter(k=>state.edges.some(x=>x.from===k.id && x.to===l.id)).map(k=>k.x+widthOf(k)));
  const clear=!state.nodes.some(n=>n!==s && n.x<far+8 && n.x+widthOf(n)>a.x && n.y-6<a.y && foot(n)-6>a.y);
  const xl=l.x-22, xr=(clear?far:a.x)+14, lo=Math.min(xl,xr)-6, hi=Math.max(xl,xr)+6;
  let yb=e && Number.isFinite(e.run) ? b.y+e.run : null;
  if(yb==null){
    const inSpan=state.nodes.filter(n=>n.x-8<hi && n.x+widthOf(n)+8>lo), mine=inSpan.filter(n=>own.has(n)), rest=inSpan.filter(n=>!own.has(n));
    const down=!kids.length || kids.reduce((t,k)=>t+k.y,0)/kids.length >= l.y;
    const lanes=state.edges.filter(x=>x.lane && kids.some(k=>k.id===x.from) && kids.some(k=>k.id===x.to)).flatMap(x=>lanePts(x,edgeEnds(byId(x.from),byId(x.to),x)).map(p=>p.y));
    yb = down ? Math.max(...mine.map(foot),...lanes)+16 : Math.min(...mine.map(n=>n.y),...lanes)-16;
    for(let k=0;k<=rest.length;k++){ const o=rest.find(n=>yb>n.y-10 && yb<foot(n)+6); if(!o) break; yb = down ? foot(o)+16 : o.y-16; }
  }
  return {yb, xl, xr, pts:[[a.x,a.y],[xr,a.y],[xr,yb],[xl,yb],[xl,b.y],[b.x-2,b.y]]};
}
/** Polyline with rounded corners of radius r. */
function roundedPath(pts,r){
  let d=`M${pts[0][0]},${pts[0][1]}`;
  for(let i=1;i<pts.length-1;i++){
    const [x0,y0]=pts[i-1], [x1,y1]=pts[i], [x2,y2]=pts[i+1];
    const l1=Math.hypot(x1-x0,y1-y0), l2=Math.hypot(x2-x1,y2-y1), rr=Math.min(r,l1/2,l2/2);
    if(rr<=0.5){ d+=` L${x1},${y1}`; continue; }
    const px=x1-(x1-x0)/l1*rr, py=y1-(y1-y0)/l1*rr, qx=x1+(x2-x1)/l2*rr, qy=y1+(y2-y1)/l2*rr;
    d+=` L${px},${py} Q${x1},${y1} ${qx},${qy}`;
  }
  const L=pts[pts.length-1]; return d+` L${L[0]},${L[1]}`;
}
/* ---------- Edge appearance ----------
 * e.style  = {shape:'curved'|'straight'|'step', line:'dashed', color:'#rrggbb', width}   only what differs from the default
 * e.points = [{t,dx,dy}] points the path passes through, in order: position t (0–1) on the straight line between both ends + an offset.
 *            That way a bend keeps its shape when both nodes move together and follows the nearer node otherwise.
 * e.route  = stepped shape only: the parts between both ends, in order [x, y, x, … x]: across at the end's own height, down at x, across at y, …
 *            each as {t,d}, one coordinate tied to the ends (see tie). Set by dragging a part; wins over e.points while the shape is stepped.
 * e.run    = Loop return path only (see returnGeom).
 * e.lane   = {back?, pts:[{t,dx,dy}]} way kept free for a long edge by Arrange, so it passes between the nodes. Part of the automatic path: used only while
 *            the edge has no bends of its own, and never exported (see lanesFromPositions). */
const EDGE_SHAPES=['curved','straight','step'], EDGE_W=2.2;
const toRel=(a,b,x,y)=>{ const vx=b.x-a.x, vy=b.y-a.y, l=vx*vx+vy*vy, t=l ? Math.min(1,Math.max(0,((x-a.x)*vx+(y-a.y)*vy)/l)) : 0;
  return {t:+t.toFixed(4), dx:+(x-a.x-vx*t).toFixed(1), dy:+(y-a.y-vy*t).toFixed(1)}; };
const fromRel=(a,b,p)=>({x:a.x+(b.x-a.x)*p.t+p.dx, y:a.y+(b.y-a.y)*p.t+p.dy});
/** Drop repeated points and points in the middle of a straight run. */
function tidyPts(pts){
  const o=[];
  for(const p of pts){
    const q=o[o.length-1], r=o[o.length-2];
    if(q && Math.abs(q[0]-p[0])<.5 && Math.abs(q[1]-p[1])<.5) continue;
    if(r && ((r[0]===q[0] && q[0]===p[0] && (q[1]-r[1])*(p[1]-q[1])>0) || (r[1]===q[1] && q[1]===p[1] && (q[0]-r[0])*(p[0]-q[0])>0))) o.pop();
    o.push(p);
  }
  return o;
}
/** Stepped route (horizontal / vertical runs) that leaves a and enters b horizontally and passes through every point of P. dir: 1 = to the right, -1 = to the left. */
function stepPts(a,b,dir,P){
  const S=18, A=[a.x,a.y], B=[b.x,b.y], ax=a.x+dir*S, bx=b.x-dir*S, fwd=(b.x-a.x)*dir>=2*S;
  if(!P.length){
    if(fwd){ const mx=(a.x+b.x)/2; return tidyPts([A,[mx,a.y],[mx,b.y],B]); }
    const my=Math.abs(a.y-b.y)>2*NODE_H ? (a.y+b.y)/2 : Math.max(a.y,b.y)+NODE_H+LABEL_ROOM;
    return tidyPts([A,[ax,a.y],[ax,my],[bx,my],[bx,b.y],B]);
  }
  if(P.length===1 && fwd && Math.abs(a.y-b.y)>20){      // between the two heights: the point moves the vertical run sideways
    const p=P[0];
    if((p.x-a.x)*dir>=8 && (b.x-p.x)*dir>=8 && p.y>=Math.min(a.y,b.y)-6 && p.y<=Math.max(a.y,b.y)+6) return tidyPts([A,[p.x,a.y],[p.x,b.y],B]);
  }
  const o=[A,[ax,a.y]]; let cx=ax, cy=a.y;
  for(const p of P){ o.push([cx,p.y],[p.x,p.y]); cx=p.x; cy=p.y; }
  o.push([bx,cy],[bx,b.y],B);
  return tidyPts(o);
}
/** Smooth curve through every point; both ends are horizontal, like the automatic curve. */
function curveThrough(a,b,dir,P){
  const pts=[a,...P,b], n=pts.length-1;
  const u=pts.map((p,i)=>{ if(i===0||i===n) return {x:dir,y:0}; const x=pts[i+1].x-pts[i-1].x, y=pts[i+1].y-pts[i-1].y, l=Math.hypot(x,y)||1; return {x:x/l,y:y/l}; });
  let d=`M${a.x},${a.y}`;
  for(let i=0;i<n;i++){
    const p=pts[i], q=pts[i+1], l=Math.hypot(q.x-p.x,q.y-p.y)*.4;
    d+=` C${p.x+u[i].x*l},${p.y+u[i].y*l} ${q.x-u[i+1].x*l},${q.y-u[i+1].y*l} ${q.x},${q.y}`;
  }
  return d;
}
const edgeShape=(e,ret)=>{ const s=e.style && e.style.shape; return ret ? (s==='curved'?'curved':'step') : (s||(e.lane && e.lane.back?'step':'curved')); };
/** Points of the lane kept by Arrange; [] when there is none or the nodes were moved so that it no longer fits. */
function lanePts(e,{a,b,flip,vert}){
  if(!e.lane || flip || vert) return [];
  const p=e.lane.pts.map(q=>fromRel(a,b,q)), xs=[a.x,...p.map(q=>q.x),b.x];
  if(e.lane.back) return b.x<=a.x+36 ? p : [];
  return xs.every((x,i)=>!i || x>=xs[i-1]-1) ? p : [];
}
/** Lane as a line: level inside the lane, a smooth S between two heights. */
const lanePath=pts=>pts.slice(1).reduce((d,q,i)=>{ const p=pts[i], m=(q.x-p.x)/2; return d+(Math.abs(p.y-q.y)<.5 ? ` L${q.x},${q.y}` : ` C${p.x+m},${p.y} ${q.x-m},${q.y} ${q.x},${q.y}`); },`M${pts[0].x},${pts[0].y}`);
/** The same, stepped: up / down halfway between two columns, where no node stands. */
const laneSteps=pts=>pts.slice(1).reduce((o,q,i)=>{ const p=pts[i], m=(p.x+q.x)/2; if(Math.abs(p.y-q.y)>=.5) o.push([m,p.y],[m,q.y]); o.push([q.x,q.y]); return o; },[[pts[0].x,pts[0].y]]);
/** Before the user bends an edge that follows a lane: the lane becomes its bends, so the edge does not jump. */
function ownPoints(e){
  if((e.points||[]).length || e.route || !e.lane) return;
  const g=edgeEnds(byId(e.from),byId(e.to),e), p=lanePts(e,g); if(p.length) e.points=p.map(q=>toRel(g.a,g.b,q.x,q.y));
}
/** One coordinate tied to the ends v0 → v1: near an end (or beyond it) it keeps its distance to that end, in between it keeps its proportion. */
const tie=(v0,v1,v)=>{
  const d=v1-v0, t=Math.abs(d)<1 ? .5 : (v-v0)/d, n0=Math.abs(v-v0), n1=Math.abs(v-v1);
  return Math.abs(d)>=1 && (t<0 || t>1 || Math.min(n0,n1)<=40) ? (n0<=n1 ? {t:0,d:+(v-v0).toFixed(1)} : {t:1,d:+(v-v1).toFixed(1)}) : {t:+t.toFixed(4),d:Math.abs(d)<1?+(v-v0-d*.5).toFixed(1):0};
};
const untie=(v0,v1,c)=>v0+(v1-v0)*c.t+c.d;
const tieRoute=(a,b,co)=>co.map((v,i)=>i%2 ? tie(a.y,b.y,v) : tie(a.x,b.x,v));
/** Route coordinates → every corner, or null when they no longer fit (the nodes changed sides) and the automatic path is used. */
function routePts(a,b,dir,co){
  const n=co.length, G=8; if(!(n%2)) return null;
  const c=[...co], keep=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  if(n===1){ if((b.x-a.x)*dir<2*G) return null; c[0]=keep(c[0],Math.min(a.x+dir*G,b.x-dir*G),Math.max(a.x+dir*G,b.x-dir*G)); }
  else{      // always leave a node on its own side
    c[0]=dir>0 ? Math.max(c[0],a.x+G) : Math.min(c[0],a.x-G);
    c[n-1]=dir>0 ? Math.min(c[n-1],b.x-G) : Math.max(c[n-1],b.x+G);
  }
  const o=[[a.x,a.y],[c[0],a.y]];
  for(let i=1;i<n;i++) o.push(i%2 ? [c[i-1],c[i]] : [c[i],c[i-1]]);
  o.push([c[n-1],b.y],[b.x,b.y]);
  return o;
}
/** Draggable parts of a drawn stepped path (parts in one line count as one): [{h, p, q, at, move}], at = the coordinate it can be moved along. */
function stepSegs(poly){
  const o=[];
  for(let i=1;i<poly.length;i++){
    const p=poly[i-1], q=poly[i], dx=Math.abs(p[0]-q[0]), dy=Math.abs(p[1]-q[1]); if(dx<.5 && dy<.5) continue;
    const h=dx>=dy, l=o[o.length-1];
    if(l && l.h===h) l.q=q; else o.push({h,p,q});
  }
  o.forEach((g,i)=>{ g.at=g.h?g.p[1]:g.p[0]; const len=Math.abs(g.h?g.q[0]-g.p[0]:g.q[1]-g.p[1]);
    g.move = i>0 && i<o.length-1 || len>=(o.length===1?44:36); });      // the short pieces at the nodes stay where they are
  return o;
}
/** Take out parts that have become one line with their neighbour, so dragging a part back also removes its corners. */
function tidyRoute(a,b,co){
  const c=[...co], same=(p,q)=>Math.abs(p-q)<1;
  for(let again=true;again;){
    again=false;
    for(let i=1;i<c.length;i+=2){
      if(same(c[i], i===1?a.y:c[i-2])) c.splice(i-1,2);
      else if(same(c[i], i===c.length-2?b.y:c[i+2]) || same(c[i-1],c[i+1])) c.splice(i,2);
      else continue;
      again=true; break;
    }
  }
  return c.length===1 && same(a.y,b.y) ? [] : c;
}

/** Curve that leaves a along da and enters b against db (db points out of the target), through every point of P. */
function curveDir(a,b,da,db,P){
  const pts=[a,...P,b], n=pts.length-1, reach=(p,q,u)=>Math.max(50,Math.abs(u.x ? q.x-p.x : q.y-p.y)*.5);
  if(!P.length){ const la=reach(a,b,da), lb=reach(a,b,db); return `M${a.x},${a.y} C${a.x+da.x*la},${a.y+da.y*la} ${b.x+db.x*lb},${b.y+db.y*lb} ${b.x},${b.y}`; }
  const u=pts.map((p,i)=>{ if(i===0) return da; if(i===n) return {x:-db.x,y:-db.y}; const x=pts[i+1].x-pts[i-1].x, y=pts[i+1].y-pts[i-1].y, l=Math.hypot(x,y)||1; return {x:x/l,y:y/l}; });
  let o=`M${a.x},${a.y}`;
  for(let i=0;i<n;i++){ const p=pts[i], q=pts[i+1], l=Math.hypot(q.x-p.x,q.y-p.y)*.4; o+=` C${p.x+u[i].x*l},${p.y+u[i].y*l} ${q.x-u[i+1].x*l},${q.y-u[i+1].y*l} ${q.x},${q.y}`; }
  return o;
}
/** Stepped route (only across and up / down) that leaves a along da and enters b against db, through every point of P. */
function stepDir(a,b,da,db,P){
  const S=18, a1={x:a.x+da.x*S,y:a.y+da.y*S}, b1={x:b.x+db.x*S,y:b.y+db.y*S}, o=[[a.x,a.y],[a1.x,a1.y]];
  if(!P.length && !da.x && !db.x && b1.y>a1.y){ const my=(a1.y+b1.y)/2; return tidyPts([...o,[a1.x,my],[b1.x,my],[b1.x,b1.y],[b.x,b.y]]); }      // bottom → top: across halfway
  if(!P.length && da.x && db.x && (b1.x-a1.x)*da.x>0){ const mx=(a1.x+b1.x)/2; return tidyPts([...o,[mx,a1.y],[mx,b1.y],[b1.x,b1.y],[b.x,b.y]]); }
  let q=a1, across=!!da.x;      // across = the last part ran sideways
  for(const r of [...P,b1]){
    if(Math.abs(q.x-r.x)>.5 && Math.abs(q.y-r.y)>.5){ o.push(across ? [q.x,r.y] : [r.x,q.y]); across=!across; }
    else across=Math.abs(q.y-r.y)<=.5;
    o.push([r.x,r.y]); q=r;
  }
  o.push([b.x,b.y]);
  return tidyPts(o);
}
/** Everything needed to draw edge e: both ends, the points it passes through (world coordinates) and the path. */
function edgeGeom(e,s,d){
  const ends=edgeEnds(s,d,e), {a,b,ret,flip}=ends, shape=edgeShape(e,ret);
  if(ends.vert && !ret){      // a dot on the top or bottom of a node (docs/port-sides.md): no stepped route or Arrange lane, bends are plain points
    const {da,db}=ends, end={x:b.x+db.x*2,y:b.y+db.y*2}, pts=(e.points||[]).map(p=>fromRel(a,b,p)), base={a,b,ret,flip,shape,dir:1,rg:null,pts,vert:true,da,db};
    if(shape==='step'){ const poly=stepDir(a,end,da,db,pts); return {...base,poly,path:roundedPath(poly,8)}; }
    if(shape==='straight'){
      const poly=[[a.x,a.y],...pts.map(p=>[p.x,p.y]),[end.x,end.y]];
      const segs=poly.slice(1).map((q,i)=>({p:poly[i],q,move:poly.length>2 || Math.hypot(q[0]-poly[i][0],q[1]-poly[i][1])>=30}));
      return {...base,poly,segs,path:roundedPath(poly,6)};
    }
    return {...base,path:curveDir(a,end,da,db,pts)};
  }
  const dir=flip?-1:1, end={x:b.x-2*dir,y:b.y}, base={a,b,ret,flip,shape,dir,rg:null,pts:[]};
  const corners=shape==='step' && e.route ? routePts(a,b,dir,e.route.map((c,i)=>i%2 ? untie(a.y,b.y,c) : untie(a.x,b.x,c))) : null;
  const stepped=pts=>{ const poly=tidyPts(pts); poly[poly.length-1]=[end.x,end.y]; return {...base,corners,poly,segs:stepSegs(poly),path:roundedPath(poly,8)}; };
  if(ret){
    const rg=returnGeom(e,s,d,a,b), mx=(rg.xl+rg.xr)/2;
    if(shape==='step'){
      const g=stepped(corners||rg.pts), lv=corners ? runOf(corners) : {x:mx,y:rg.yb};
      return {...g,rg:{...rg,yb:lv.y},runAt:lv};
    }
    return {...base,rg,runAt:{x:mx,y:rg.yb},path:`M${a.x},${a.y} C${a.x+70},${a.y} ${rg.xr+50},${rg.yb} ${mx},${rg.yb} C${rg.xl-50},${rg.yb} ${b.x-70},${b.y} ${b.x-2},${b.y}`};
  }
  if(corners) return stepped(corners);
  const mine=(e.points||[]).map(p=>fromRel(a,b,p)), lane=mine.length ? [] : lanePts(e,base);
  if(lane.length && shape==='curved') return {...base,lane,path:e.lane.back ? curveThrough(a,end,dir,lane) : lanePath([a,...lane,end])};
  const pts=base.pts=mine.length ? mine : lane;
  if(lane.length) base.lane=lane;
  if(shape==='step') return stepped(lane.length && !e.lane.back ? laneSteps([a,...lane,end]) : stepPts(a,end,dir,pts));
  if(shape==='straight'){
    const poly=[[a.x,a.y],...pts.map(p=>[p.x,p.y]),[end.x,end.y]];
    const segs=poly.slice(1).map((q,i)=>({p:poly[i],q,move:poly.length>2 || Math.hypot(q[0]-poly[i][0],q[1]-poly[i][1])>=30}));
    return {...base,poly,segs,path:roundedPath(poly,6)};
  }
  return {...base,path:pts.length ? curveThrough(a,end,dir,pts) : (flip?bezFlip:bez)(a.x,a.y,end.x,end.y)};
}
/** Middle of the longest horizontal part between the ends of a stepped path. */
function runOf(corners){
  let r=null, l=-1;
  for(let i=2;i<corners.length-2;i+=2){ const [x1,y]=corners[i], x2=corners[i+1][0]; if(Math.abs(x2-x1)>l){ l=Math.abs(x2-x1); r={x:(x1+x2)/2,y}; } }
  return r || {x:corners[1][0],y:(corners[0][1]+corners[corners.length-1][1])/2};
}
/** The part of a stepped / straight edge nearest to w that can be moved: its index, or -1. */
function segAt(geo,w){
  let bi=-1, bd=Infinity;
  (geo.segs||[]).forEach((g,i)=>{
    if(!g.move) return;
    const [x,y]=g.p, vx=g.q[0]-x, vy=g.q[1]-y, t=Math.min(1,Math.max(0,((w.x-x)*vx+(w.y-y)*vy)/(vx*vx+vy*vy||1))), d=Math.hypot(w.x-x-vx*t,w.y-y-vy*t);
    if(d<bd){ bd=d; bi=i; }
  });
  return bi;
}
/** Direction a part moves in, in degrees 0–180 (0 = sideways, 90 = up / down), and the matching two-way arrow cursor. */
const segAngle=g=>((Math.atan2(g.q[1]-g.p[1],g.q[0]-g.p[0])*180/Math.PI+90)%180+180)%180;
const segCursor=g=>['ew-resize','nwse-resize','ns-resize','nesw-resize'][Math.round(segAngle(g)/45)%4];
function showSeg(g){ segHi.setAttribute('d', g ? `M${g.p[0]},${g.p[1]} L${g.q[0]},${g.q[1]}` : ''); }
/** Arrow marker for a color + line width (created on first use). */
function markerFor(color,w){
  const size=Math.round(9+Math.max(0,w-EDGE_W)*2.6), id=`ar-${color.slice(1)}-${size}`;
  if(!document.getElementById(id)){
    const m=svgEl('marker',{id,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:size,markerHeight:size,markerUnits:'userSpaceOnUse',orient:'auto'});
    m.append(svgEl('path',{d:'M0,1 L10,5 L0,9 z',fill:color})); $('#edges defs').append(m);
  }
  return `url(#${id})`;
}

const bez=(x1,y1,x2,y2)=>{const dx=Math.max(50,Math.abs(x2-x1)*.5);return `M${x1},${y1} C${x1+dx},${y1} ${x2-dx},${y2} ${x2},${y2}`};
const bezFlip=(x1,y1,x2,y2)=>{const dx=Math.max(50,Math.abs(x2-x1)*.5);return `M${x1},${y1} C${x1-dx},${y1} ${x2+dx},${y2} ${x2},${y2}`};   // from the left edge to the right edge (target is on the left)
