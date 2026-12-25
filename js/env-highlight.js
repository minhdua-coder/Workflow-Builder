/* ===================== {{$key}} in node fields: colours and the value popover =====================
   Like Postman: in every text field of the node panel that holds {{$key}}, the whole {{$key}} is drawn in colour on a soft
   rounded background. How: the field's own glyphs are made transparent (-webkit-text-fill-color; the caret and the selection
   stay visible) and a copy of its text is drawn on a layer exactly over it, with the same font, padding and scroll position.
   The layer has pointer-events: none, so typing, the caret, autocomplete and undo are the field's own. Its place is measured
   against the field after it is set and corrected, so it lines up whatever the page around it does.
     green = defined in the workflow's environment · amber = switched off there · red = not defined / no environment picked.
   Hovering a mark (or clicking it, also on touch) shows the environment, the value, and lets the value be changed or added
   right there. The change is saved to that environment at once (like an edit in the Environments tab: not an undo step).
   UI only: nothing here changes the workflow or its JSON. docs/environments.md */
const envHl={layer:null, boxes:new Map(), raf:0, pop:null, popFor:null, hideT:0};

/** one overlay per field: {box, inner, sig} */
function envHlLayer(){
  if(!envHl.layer) envHl.layer=h('div',{class:'envhl-layer','aria-hidden':'true'});
  if(envHl.layer.parentNode!==pbody){ pbody.append(envHl.layer); envHl.boxes.clear(); envHl.layer.textContent=''; }
  return envHl.layer;
}
const envHlFields=()=>[...pbody.querySelectorAll('input[type=text], input:not([type]), textarea:not(.schText)')];      // the outputSchema editor draws its own colours
const envState=k=>{ const env=curEnv(); if(!env) return 'miss'; if(envMap(env).has(k)) return 'ok'; return env.vars.some(v=>v.key.trim()===k) ? 'off' : 'miss'; };
function envHlRefresh(){ if(!envHl.raf) envHl.raf=requestAnimationFrame(envHlPaint); }
function envHlPaint(){
  envHl.raf=0;
  if(panel.hidden) return;
  const layer=envHlLayer(), base=pbody.getBoundingClientRect(), envSig=(state.envId||'')+'|'+JSON.stringify([...envMap(curEnv())]), live=new Set();
  for(const f of envHlFields()){
    const v=f.value||'';
    if(!v.includes('{{') || !envKeysIn(v).size) continue;
    const r=f.getBoundingClientRect(); if(!r.width || !r.height) continue;      // inside a closed section
    live.add(f);
    let o=envHl.boxes.get(f);
    if(!o){ o={box:h('div',{class:'envhl'}), inner:h('div',{class:'envhl-in'}), sig:''}; o.box.append(o.inner); layer.append(o.box); envHl.boxes.set(f,o); if(f.tagName==='TEXTAREA' && window.ResizeObserver){ o.ro=new ResizeObserver(envHlRefresh); o.ro.observe(f); } }
    f.classList.add('envon');
    const cs=getComputedStyle(f), area=f.tagName==='TEXTAREA', bs=o.box.style;
    let x=r.left-base.left+pbody.scrollLeft+f.clientLeft, y=r.top-base.top+pbody.scrollTop+f.clientTop;
    Object.assign(bs,{left:x+'px', top:y+'px', width:f.clientWidth+'px', height:f.clientHeight+'px'});
    const b=o.box.getBoundingClientRect(), dx=r.left+f.clientLeft-b.left, dy=r.top+f.clientTop-b.top;      // measure and correct: the layer must sit exactly on the field's padding box
    if(Math.abs(dx)>.25 || Math.abs(dy)>.25){ bs.left=(x+dx)+'px'; bs.top=(y+dy)+'px'; }
    const s=o.inner.style;
    for(const p of ['fontFamily','fontSize','fontWeight','fontStyle','fontStretch','fontVariant','fontKerning','fontFeatureSettings','fontVariationSettings','letterSpacing','wordSpacing','textTransform','textIndent','textRendering','tabSize','color','paddingLeft','paddingRight','paddingTop','paddingBottom']) s[p]=cs[p];
    if(area){ s.whiteSpace=cs.whiteSpace; s.overflowWrap=cs.overflowWrap; s.wordBreak=cs.wordBreak; s.lineHeight=cs.lineHeight; s.width=f.clientWidth+'px'; }
    else {      // an input centres its one line in its content box
      const ch=f.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);
      s.whiteSpace='pre'; s.width='max-content'; s.minWidth=f.clientWidth+'px'; s.height=f.clientHeight+'px'; s.lineHeight=ch+'px';
    }
    s.transform=`translate(${-f.scrollLeft}px,${-f.scrollTop}px)`;
    const sig=v+'\u0000'+envSig;
    if(o.sig!==sig){ o.sig=sig; o.inner.textContent='';
      let at=0; v.replace(ENV_REF_RE,(m,k,i)=>{ if(i>at) o.inner.append(v.slice(at,i)); const mk=h('span',{class:'envmk '+envState(k)},m); mk.dataset.key=k; o.inner.append(mk); at=i+m.length; return m; });
      o.inner.append(v.slice(at)+(area?'\n ':''));
    }
  }
  for(const [f,o] of envHl.boxes) if(!live.has(f)){ o.box.remove(); if(o.ro) o.ro.disconnect(); f.classList.remove('envon'); envHl.boxes.delete(f); }
}
/** the mark under a point: {mk, key, field} or null */
function envHlAt(x,y){
  for(const [f,o] of envHl.boxes){
    const b=o.box.getBoundingClientRect(); if(x<b.left||x>b.right||y<b.top||y>b.bottom) continue;
    for(const mk of o.inner.querySelectorAll('.envmk')) for(const rc of mk.getClientRects()) if(x>=rc.left && x<=rc.right && y>=rc.top-1 && y<=rc.bottom+1) return {mk, key:mk.dataset.key, field:f};
  }
  return null;
}

/* --- the popover --- */
function envPopClose(){ clearTimeout(envHl.hideT); if(envHl.pop){ envHl.pop.remove(); envHl.pop=null; envHl.popFor=null; } }
function envPopLater(){ clearTimeout(envHl.hideT); envHl.hideT=setTimeout(()=>{ const p=envHl.pop; if(p && !p.matches(':hover') && !p.contains(document.activeElement)) envPopClose(); },280); }
/** open the popover again for the same placeholder after the environment changed (its mark was redrawn) */
function envPopAgain(field,k){
  envPopClose(); cancelAnimationFrame(envHl.raf); envHl.raf=0; envHlPaint();
  const o=envHl.boxes.get(field), mk=o && [...o.inner.querySelectorAll('.envmk')].find(m=>m.dataset.key===k);
  if(mk) envPopOpen({mk,key:k,field});
}
function envPopOpen(hit){
  const k=hit.key, f=envHl.popFor;
  if(envHl.pop && f && f.field===hit.field && f.key===k){ clearTimeout(envHl.hideT); return; }      // already open for this placeholder (its mark may have been redrawn while typing)
  envPopClose();
  const env=curEnv(), row=env && (env.vars.find(v=>v.key.trim()===k && v.enabled!==false)||env.vars.find(v=>v.key.trim()===k)), st=envState(k);
  const pop=h('div',{class:'envpop',role:'dialog','aria-label':`Environment variable ${k}`});
  const msg=h('div',{class:'envpop-msg'}), parts=[h('div',{class:'envpop-h'}, h('code',{class:'envmk '+st},'$'+k), h('span',{},env ? env.name : 'No environment'))];
  if(!env){
    const where=envList().filter(e=>envMap(e).has(k));
    msg.textContent = state.envId ? 'The environment this workflow picked was deleted. Pick another one in the top bar.' : `This workflow has no environment, so {{$${k}}} stays as it is in the export. Pick one in the top bar.`;
    parts.push(msg);
    if(where.length) parts.push(h('div',{class:'envpop-list'}, ...where.map(e=>h('div',{},h('b',{},e.name+': '),envMap(e).get(k)||'(empty)'))));
    parts.push(h('div',{class:'envpop-bar'}, h('button',{class:'btn sm',onclick:()=>{ envPopClose(); setTab('envs'); }},'Environments…')));
  } else {
    const val=h('input',{type:'text',value:row ? row.value : '',spellcheck:'false',autocomplete:'off',placeholder:'value'});
    parts.push(val, msg);
    if(row && row.enabled!==false){
      msg.textContent=`Changes are saved in "${env.name}" as you type.`;
      val.addEventListener('input',()=>{ row.value=val.value; envTouch(env); msg.textContent=`✓ Saved in "${env.name}"`; msg.className='envpop-msg ok'; });
      val.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); envPopClose(); hit.field.focus(); } });
    } else if(row){
      msg.textContent=`Switched off in "${env.name}": not filled in on export.`;
      parts.push(h('div',{class:'envpop-bar'}, h('button',{class:'btn sm primary',onclick:()=>{ row.enabled=true; row.value=val.value; envTouch(env); envPopAgain(hit.field,k); }},'Turn on')));
    } else {
      msg.textContent=`Not defined in "${env.name}".`;
      const add=()=>{ env.vars.push({key:k,value:val.value,enabled:true}); envTouch(env); envPopAgain(hit.field,k); toast(`✓ {{$${k}}} added to "${env.name}"`,'ok'); };
      val.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } });
      parts.push(h('div',{class:'envpop-bar'}, h('button',{class:'btn sm primary',onclick:add},`Add to "${env.name}"`)));
    }
    const note=h('small',{class:'envpop-note'}), only=envOnlyRef(hit.field.value||'')===k;
    const setNote=()=>{ const v=val.value, x=envJson(v);
      note.textContent = x!==undefined && only ? `Goes into the export as a real JSON ${Array.isArray(x) ? `list (${x.length} item${x.length===1?'':'s'})` : 'object'}, not as text.`
        : x!==undefined ? '⚠ JSON value, but this field has other text around {{$'+k+'}}, so it goes in as text. Leave only {{$'+k+'}} in the field to get the list / object (in an "in" / "not in" condition, each item between commas counts on its own).'
        : envLooksJson(v) && only ? '⚠ Starts like JSON but is not valid JSON, so it goes in as text. A list: ["a","b"]'
        : '⚠ The value goes into the exported JSON as plain text. A JSON list like ["a","b"] alone in a field goes in as a real list.'; };
    setNote(); val.addEventListener('input',setNote);
    parts.push(note);
  }
  pop.append(...parts);
  pop.addEventListener('mouseleave',envPopLater);
  pop.addEventListener('mouseenter',()=>clearTimeout(envHl.hideT));
  pop.addEventListener('focusout',()=>setTimeout(()=>{ if(envHl.pop===pop && !pop.contains(document.activeElement) && !pop.matches(':hover')) envPopClose(); }));
  pop.addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.stopPropagation(); envPopClose(); hit.field.focus(); } });
  document.body.append(pop); envHl.pop=pop; envHl.popFor={field:hit.field, key:k};
  const rc=hit.mk.getClientRects()[0]||hit.mk.getBoundingClientRect(), w=pop.offsetWidth, ph=pop.offsetHeight;
  pop.style.left=Math.max(8,Math.min(rc.left,innerWidth-w-8))+'px';
  pop.style.top=(rc.bottom+6+ph<=innerHeight-8 ? rc.bottom+6 : Math.max(8,rc.top-ph-6))+'px';
}

/* --- wiring --- */
pbody.addEventListener('input',envHlRefresh,true);
pbody.addEventListener('focusin',envHlRefresh);
pbody.addEventListener('toggle',envHlRefresh,true);
document.addEventListener('scroll',ev=>{ if(ev.target===pbody || (ev.target.closest && ev.target.closest('#panelBody'))) envHlRefresh(); },true);
document.addEventListener('selectionchange',()=>{ const a=document.activeElement; if(a && pbody.contains(a)) envHlRefresh(); });      // the caret moves → an input may scroll
window.addEventListener('resize',envHlRefresh);
new MutationObserver(ms=>{ if(ms.some(m=>!(envHl.layer && envHl.layer.contains(m.target)))) envHlRefresh(); }).observe(pbody,{childList:true,subtree:true});
pbody.addEventListener('mousemove',ev=>{
  if(ev.buttons) return;
  const hit=envHlAt(ev.clientX,ev.clientY);
  if(hit) envPopOpen(hit); else if(envHl.pop) envPopLater();
});
pbody.addEventListener('mouseleave',()=>{ if(envHl.pop) envPopLater(); });
pbody.addEventListener('click',ev=>{ const hit=envHlAt(ev.clientX,ev.clientY); if(hit) envPopOpen(hit); });      // touch: tap a mark
document.addEventListener('pointerdown',ev=>{ if(envHl.pop && !envHl.pop.contains(ev.target) && !envHlAt(ev.clientX,ev.clientY)) envPopClose(); },true);
pbody.addEventListener('keydown',ev=>{ if(ev.key==='Escape' && envHl.pop) envPopClose(); },true);
