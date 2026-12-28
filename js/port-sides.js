/* ===================== Port sides (docs/port-sides.md) =====================
 * Which side of a node its input dot and its output dot sit on.
 *   input  : left (default) or top
 *   output : right (default) or bottom
 * n.sides = {in?:'left'|'top', out?:'right'|'bottom'} holds only what the user chose in the panel; a side that is not there is "Auto":
 * it is worked out from where the connected nodes stand, so a node placed below the one before it takes its input on top.
 * Only nodes with one input dot / one output dot can move them: Start has no input, End no output; Loop, Switch, Conditional Split, If/Else
 * outputs and Merge inputs keep their dots where they are. Display only: the run does not change. Exported as "portSides" (manual choices only). */
const SIDE_IN=['left','top'], SIDE_OUT=['right','bottom'], SIDE_GAP=24;
const inSideFree = n => !!n && n.type!=='start' && n.type!=='loop' && !hasInputs(n);
const outSideFree = n => !!n && n.type!=='end' && n.type!=='loop' && !hasCases(n);
/** An edge whose path the user (or Arrange) shaped: Auto leaves its ends where they are, so the bends and the exported Points stay the same. */
const shapedEdge = e => !!(e._fix || (e.points||[]).length || e.route || Number.isFinite(e.run) || e.lane);
const midOf = n => { const s=sizeOf(n); return {x:n.x+s.w/2, y:n.y+s.h/2}; };
/** o lies clearly below n: room between them, and more below than beside. */
function isBelow(n,o){
  const a=midOf(n), b=midOf(o);
  return o.y-(n.y+sizeOf(n).h)>=SIDE_GAP && b.y-a.y>Math.abs(b.x-a.x);
}
/** The side the dot sits on now: the user's choice, or Auto. which: 'in' | 'out'. */
function sideOf(n,which){
  if(which==='in'){
    if(!inSideFree(n)) return 'left';
    if(n.sides && SIDE_IN.includes(n.sides.in)) return n.sides.in;
    const ins=state.edges.filter(e=>e.to===n.id), src=ins.map(e=>byId(e.from));
    if(!ins.length || src.some(s=>!s) || ins.some(shapedEdge) || ins.some(isRet)) return 'left';
    return src.every(s=>isBelow(s,n)) ? 'top' : 'left';
  }
  if(!outSideFree(n)) return 'right';
  const outs=state.edges.filter(e=>e.from===n.id);
  if(outs.some(isRet)) return 'right';      // the way back to a Loop leaves to the right (docs/port-sides.md)
  if(n.sides && SIDE_OUT.includes(n.sides.out)) return n.sides.out;
  const dst=outs.map(e=>byId(e.to));
  if(!outs.length || dst.some(d=>!d) || outs.some(shapedEdge)) return 'right';
  return dst.every(d=>isBelow(n,d)) ? 'bottom' : 'right';
}
/** Unit vector pointing out of the node from that side. */
const SIDE_DIR={left:{x:-1,y:0}, right:{x:1,y:0}, top:{x:0,y:-1}, bottom:{x:0,y:1}};
/** Before the user bends an edge whose end sits on a side Auto picked: keep that side, so the edge does not jump back once it has bends. */
function pinSides(e){
  const s=byId(e.from), d=byId(e.to); if(!s || !d || isRet(e)) return false;
  let did=false;
  const so=sideOf(s,'out'), si=sideOf(d,'in');
  if(so!=='right' && !(s.sides && s.sides.out)){ s.sides={...(s.sides||{}), out:so}; did=true; }
  if(si!=='left' && !(d.sides && d.sides.in)){ d.sides={...(d.sides||{}), in:si}; did=true; }
  return did;
}
/** Put the dots of n on their sides; the name goes to the right when an output leaves at the bottom (so the line does not run through it). */
function placeDots(n){
  const el=els.get(n.id); if(!el) return;
  const si=sideOf(n,'in'), so=sideOf(n,'out');
  const pi=el.querySelector(':scope > .port.in'), po=el.querySelector(':scope > .port.out');
  if(pi && inSideFree(n)) pi.classList.toggle('s-top', si==='top');
  if(po && outSideFree(n)) po.classList.toggle('s-bottom', so==='bottom');
  el.classList.toggle('lbl-right', so==='bottom' && outSideFree(n));
}
/** n.sides from the JSON key "portSides" {input, output}; anything else is ignored. */
function sidesIn(j){
  const p=j && (j.portSides ?? j.PortSides); if(!p || typeof p!=='object') return null;
  const i=String(p.input??p.Input??'').toLowerCase(), o=String(p.output??p.Output??'').toLowerCase(), s={};
  if(SIDE_IN.includes(i)) s.in=i; if(SIDE_OUT.includes(o)) s.out=o;
  return Object.keys(s).length ? s : null;
}
function sidesOut(n){
  const s=n.sides||{}, o={};
  if(inSideFree(n) && s.in) o.input=s.in; if(outSideFree(n) && s.out) o.output=s.out;
  return Object.keys(o).length ? o : null;
}
/** Panel: two small choices, Auto shows the side it picked now. */
function sidesField(n){
  if(!inSideFree(n) && !outSideFree(n)) return null;
  const row=(which,opts,label)=>{
    const cur=(n.sides||{})[which]||'', now=sideOf(n,which);
    const s=h('select',{title:`Where the ${label.toLowerCase()} dot sits. Auto picks ${which==='in'?'top when every node before this one stands clearly above it':'bottom when every node after this one stands clearly below it'}, otherwise ${which==='in'?'left':'right'}.`},
      h('option',{value:''},`Auto (${now} now)`), opts.map(o=>h('option',{value:o},o[0].toUpperCase()+o.slice(1))));
    s.value=cur;
    s.addEventListener('change',()=>{
      const x={...(n.sides||{})}; if(s.value) x[which]=s.value; else delete x[which];
      if(Object.keys(x).length) n.sides=x; else delete n.sides;
      renderEdges(); commit(); buildPanel(n);
    });
    return lbl(label+' dot',s);
  };
  return h('div',{class:'grid2'}, inSideFree(n) ? row('in',SIDE_IN,'Input') : h('span'), outSideFree(n) ? row('out',SIDE_OUT,'Output') : h('span'));
}
