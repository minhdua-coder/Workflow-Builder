/* ===================== Utilities ===================== */
const byId = id => state.nodes.find(n=>n.id===id);
function toast(msg, kind=''){
  const t=$('#toast'); t.textContent=msg; t.className='show '+kind;
  clearTimeout(toast._t); toast._t=setTimeout(()=>t.className='',2600);
}
function toWorld(cx,cy){
  const r=canvas.getBoundingClientRect(), v=state.view;
  return {x:(cx-r.left-v.x)/v.k, y:(cy-r.top-v.y)/v.k};
}
function applyView(){
  const v=state.view;
  world.style.transform=`translate(${v.x}px,${v.y}px) scale(${v.k})`;
  canvas.style.backgroundPosition=`${v.x}px ${v.y}px`;
  canvas.style.backgroundSize=`${24*v.k}px ${24*v.k}px`;
  $('#zoomInfo').textContent=Math.round(v.k*100)+'%';
  if(applyView._k!==v.k){ applyView._k=v.k; world.style.setProperty('--ik',(1/v.k).toFixed(4)); drawHandles(); }
}
