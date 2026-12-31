/* ===================== Palette (drag & drop / click) ===================== */
const pal=$('#palette');
let palFolded={}; try{ palFolded=JSON.parse(localStorage.getItem(PAL_KEY))||{}; }catch(e){}
for(const g of PALETTE_GROUPS){
  const sec=document.createElement('details'); sec.className='pal-group'; sec.dataset.group=g.id; sec.open=!palFolded[g.id];
  const sum=document.createElement('summary'); sum.innerHTML=`<span>${g.label}</span><em>${g.types.length}</em>`; sec.appendChild(sum);
  const list=document.createElement('div'); list.className='pal-list';
  for(const t of g.types){
    const c=TYPES[t], d=document.createElement('div');
    // icon only, like draw.io's shape panel; the name shows in a tooltip on hover (long-press on touch)
    d.className='pal-item'; d.dataset.type=t; d.style.setProperty('--c',c.color);
    d.setAttribute('role','button'); d.setAttribute('aria-label',`${c.label}: ${c.sub}`);
    d.innerHTML=`<div class="ic">${c.icon}</div>`;
    list.appendChild(d);
  }
  sec.appendChild(list); pal.appendChild(sec);
  sec.addEventListener('toggle',()=>{ palFolded[g.id]=!sec.open; try{ localStorage.setItem(PAL_KEY,JSON.stringify(palFolded)); }catch(e){} });
}

/* Name tooltip: hover with a mouse; on touch, press and hold an icon (holding does not add the node) */
const palTip=document.createElement('div'); palTip.id='palTip'; palTip.setAttribute('role','tooltip'); document.body.appendChild(palTip);
function showPalTip(item){
  const c=TYPES[item.dataset.type], r=item.getBoundingClientRect();
  palTip.innerHTML=`<b>${c.label}</b><small>${c.sub}</small>`; palTip.style.setProperty('--c',c.color);
  palTip.style.left=(r.right+8)+'px'; palTip.style.top=(r.top+r.height/2)+'px'; palTip.classList.add('on');
}
const hidePalTip=()=>palTip.classList.remove('on');
pal.addEventListener('pointerover', ev=>{ const it=ev.target.closest('.pal-item'); if(it && ev.pointerType!=='touch' && !pd) showPalTip(it); });
pal.addEventListener('pointerout', ev=>{ const it=ev.target.closest('.pal-item'); if(it && !it.contains(ev.relatedTarget)) hidePalTip(); });
pal.addEventListener('contextmenu', ev=>{ if(ev.target.closest('.pal-item')) ev.preventDefault(); });   // long-press menu on touch

let pd=null;
pal.addEventListener('pointerdown', ev=>{
  const item=ev.target.closest('.pal-item'); if(!item||ev.button!==0) return;
  pd={type:item.dataset.type, sx:ev.clientX, sy:ev.clientY, ghost:null, long:false, timer:null};
  hidePalTip();
  if(ev.pointerType==='touch'){ const p=pd; p.timer=setTimeout(()=>{ if(pd===p && !p.ghost){ p.long=true; showPalTip(item); } },450); }
  ev.preventDefault();
});
window.addEventListener('pointermove', ev=>{
  if(!pd) return;
  if(!pd.ghost && !pd.long && Math.hypot(ev.clientX-pd.sx,ev.clientY-pd.sy)>5){
    clearTimeout(pd.timer);
    const g=document.createElement('div'); g.className='node ghost'; g.style.setProperty('--c',TYPES[pd.type].color);
    g.style.position='fixed'; const c=TYPES[pd.type];
    g.innerHTML=`<div class="ic">${c.icon}</div><div class="lbl"><b>${c.label}</b><small>${c.sub}</small></div>`;
    document.body.appendChild(g); pd.ghost=g;
  }
  if(pd.ghost){ pd.ghost.style.left=ev.clientX+'px'; pd.ghost.style.top=ev.clientY+'px'; }
});
window.addEventListener('pointerup', ev=>{
  if(!pd) return;
  const {type,ghost,long,timer}=pd; pd=null; clearTimeout(timer);
  if(long){ setTimeout(hidePalTip,1200); return; }     // the hold only showed the name
  if(ghost){
    ghost.remove();
    const r=canvas.getBoundingClientRect();
    if(ev.clientX>=r.left&&ev.clientX<=r.right&&ev.clientY>=r.top&&ev.clientY<=r.bottom){
      const w=toWorld(ev.clientX,ev.clientY);
      const n=addNode(type,w.x-NODE_W/2,w.y-NODE_H/2);
      select({kind:'node',id:n.id},'hide'); save();
    }
  } else {
    // plain click: drop in the middle of the visible area, staggered so nodes don't overlap
    const r=canvas.getBoundingClientRect();
    const c=toWorld(r.left+r.width/2,r.top+r.height/2);
    const k=state.nodes.length%6;
    const n=addNode(type,c.x-NODE_W/2+k*14,c.y-NODE_H/2-60+k*22); select({kind:'node',id:n.id},'hide'); save();
  }
});

/* ===================== Header actions ===================== */
function fit(){
  if(!state.nodes.length) return;
  const vis=state.nodes.filter(n=>!isHidden(n.id));      // nodes of a collapsed group: their block counts (below)
  const xs=vis.flatMap(n=>[n.x,n.x+sizeOf(n).w]), ys=vis.flatMap(n=>[n.y,n.y+sizeOf(n).h+(n.type==='loop'?0:LABEL_ROOM-8)]);
  for(const e of state.edges){ const s=byId(e.from), d=byId(e.to); if(s&&d&&!isHidden(s.id)&&!isHidden(d.id)&&(e.points||e.route||e.lane||isRet(e))){ const g=edgeGeom(e,s,d); (g.poly||(g.lane||g.pts).map(p=>[p.x,p.y])).forEach(([x,y])=>{ xs.push(x); ys.push(y); }); } }      // keep bends in view
  for(const g of groups()){ const b=groupBox(g); if(b){ xs.push(b.x,b.x+b.w); ys.push(b.y,b.y+b.h+34); } }      // and the group frames, with the name under them      // and the group frames
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const r=canvas.getBoundingClientRect(), pad=70;
  const k=Math.min(1.2,Math.max(.15,Math.min((r.width-pad*2)/(maxX-minX),(r.height-pad*2)/(maxY-minY))));
  state.view={k, x:(r.width-(maxX-minX)*k)/2-minX*k, y:(r.height-(maxY-minY)*k)/2-minY*k};
  applyView(); save(true);
}
