/* ===================== Variable autocomplete ===================== *
 * Fields of the node panel opt in with data-ac:
 *   tpl  — text with placeholders (HTTP url, header values, body): suggests inside {{ … }} and inserts {{scope:name}}
 *   path — the field itself is one variable: suggests right away and inserts scope.name ({{ … }} works in it too)
 *   Both also suggest nodes.<nodeId>. (every node that runs before this one) and then the fields of that node's output (js/node-refs.js)
 *   own  — a path in this node's own output, any node type (globalOutputs.sourcePath) · item — the current item by its alias, or a field of it (conditions of Filter / Conditional Split, Aggregate valuePath, Join keys: data-side = left / right)
 * Inside a function expression (=… in a path / item field, {{= … }} in tpl): function names and the same paths, by exprAc (js/expr.js).
 * {{$ (environment variables, js/environments.js) is suggested in every text field of the panel, also the ones without data-ac:
 * {{$key}} is filled in on export wherever it is written (docs/environments.md). */
const acPop=h('div',{id:'acPop',role:'listbox'}); acPop.hidden=true; document.body.append(acPop);
let ac=null;            // open popup: {el, items, on, picked, from, to}
let acMute=false;       // true while a picked value is being inserted
const AC_COLOR={global:'#b45309', context:'#2563eb', nodes:'#7c3aed', secret:'#666e75', env:'#0f766e', '':'#666e75'};
/** {{$… suggestions: the keys of the workflow's environment, or of every environment when none is picked */
function envSuggest(typed){
  const env=curEnv(), q=lc(typed), seen=new Map();
  for(const e of env ? [env] : envList()) for(const [k,v] of envMap(e)) if(!seen.has(k)) seen.set(k, env ? `${e.name}: ${v.length>40 ? v.slice(0,40)+'…' : v||'(empty)'}` : `in ${envList().filter(x=>envMap(x).has(k)).map(x=>x.name).join(', ')} · no environment picked`);
  return [...seen].filter(([k])=>!q || lc(k).includes(q)).sort(([a],[b])=>(lc(a).startsWith(q)?0:1)-(lc(b).startsWith(q)?0:1) || a.localeCompare(b))
    .map(([k,from])=>({text:k+'}}', label:'$'+k, type:'env', from, color:AC_COLOR.env}));
}
const ENV_DOLLAR={text:'$', label:'$…', type:'', from:'an environment variable (Environments tab), filled in on export', color:AC_COLOR.env, more:true};
/** the row shown when {{$ has nothing to suggest: says why, inserts nothing */
function envHint(typed){
  const env=curEnv();
  const why = env ? (envMap(env).size ? `no variable of "${env.name}" matches "${typed}"` : `"${env.name}" has no variables yet — add them in the Environments tab`)
    : state.envId ? 'the environment this workflow picked was deleted — pick one in the top bar'
    : envList().length ? `no environment has a variable that matches "${typed}"` : 'no environments yet — create one in the Environments tab, then pick it in the top bar';
  return {text:'', label:typed ? '$'+typed : '$…', type:'', from:why, color:AC_COLOR.env, hint:true};
}
function acClose(){
  if(ac) ac.el.removeAttribute('aria-activedescendant');
  ac=null; acPop.hidden=true;
}
/** Filter + rank variables for what was typed: "", "pol", "global.pol", "input:pol" … → [{v, scope}] */
function acMatch(vars,typed){
  const q=lc(typed), m=/^(global|input|context|nodes|secret)\s*[:.]\s*(.*)$/.exec(q), scope=m&&m[1], rest=m?m[2]:q;
  const deep=rest.includes('.'), base=rest.slice(0,rest.lastIndexOf('.')+1);      // nodes scope: node names first; after "<nodeId>." the next level of its output
  const alias=scope==='input' || (!m && q.length>1 && 'input'.startsWith(q));      // input.x = global.x
  const list=[];
  for(const v of vars) for(const sc of (alias && v.scope==='global' ? (scope?['input']:['input','global']) : [v.scope])){
    if(scope && sc!==scope) continue;
    const p=lc(v.path), last=p.split('.').pop();
    if(sc==='nodes' && (deep ? v.node || !p.startsWith(base) || p.slice(base.length).includes('.') : !v.node)) continue;
    const rank = !rest ? 0 : p && p.startsWith(rest) ? 0 : p && last.startsWith(rest) ? 1 : !m && sc && sc.startsWith(rest) ? 2 : rest.length>1 && p.includes(rest) ? 3 : -1;
    if(rank>=0 && (v.path || !m)) list.push({v,scope:sc,rank});
  }
  return list.sort((a,b)=>a.rank-b.rank);
}
/** A path field that starts with $.: $ is the context, so $.<field> = context.<field>. Without a scope, the context fields (inserted without
 *  "context.", after the $. that is already there) and then the scopes $.global. and $.nodes.; after $.global. / $.input. / $.nodes. / $.context.
 *  the same names as without the $. (docs/data-scopes.md, "Variable autocomplete") */
function acDollar(vars,q){
  const row=(text,v,label)=>({text, label:'$.'+label, type:v.type, from:v.from, color:AC_COLOR[v.scope], more:v.more||!v.path});
  if(/^(global|input|context|nodes)\s*\./i.test(q))
    return acMatch(vars.filter(v=>!v.whole),q).map(({v,scope})=>row(scope+'.'+v.path+(v.node?'.':''), v, scope+'.'+(v.path||'…')+(v.path.endsWith('.')?'…':'')));
  const ctx=acMatch(vars.filter(v=>v.scope==='context' && !v.whole),'context.'+q).map(({v})=>row(v.path, v, v.path+(v.path.endsWith('.')?'…':'')));
  if(!q) ctx.push(...vars.filter(v=>v.scope==='context' && !v.path && !v.whole).map(v=>row('', v, '…')));      // fields not known: type the name
  const scopes=q.includes('.') ? [] : [['global','a run-wide name: Start input, executionId, globalOutputs'],[NODES,'the output of a node that runs before this one']]
    .filter(([sc])=>sc.startsWith(lc(q)) && vars.some(v=>v.scope===sc))
    .map(([sc,from])=>({text:sc+'.', label:'$.'+sc+'.…', type:'', from, color:AC_COLOR[sc], more:true}));
  return [...ctx, ...scopes];
}
/** What can be suggested at the caret of el: {items:[{text,label,type,from,color,more}], from, to, auto} or null */
function acAt(el,force){
  const n=curNode, mode=el.dataset.ac, val=el.value, caret=el.selectionStart;
  if(!n || caret==null || caret!==el.selectionEnd) return null;
  const envOpen=/\{\{\s*\$([\w.\-]*)$/.exec(val.slice(0,caret));      // {{$key}}: environment variables (js/environments.js), in any text field
  if(envOpen){
    const typed=envOpen[1], tail=/^[\w.\-]*\s*\}\}/.exec(val.slice(caret)), items=envSuggest(typed);
    return items.length ? {items, from:caret-typed.length, to:caret+(tail?tail[0].length:0), auto:true} : {items:[envHint(typed)], from:caret, to:caret, auto:false};
  }
  if(!mode) return /\{\{\s*$/.test(val.slice(0,caret)) ? {items:[ENV_DOLLAR], from:caret, to:caret, auto:false} : null;      // a field without data-ac only gets {{$ suggestions
  const ex=exprAc(el,n,mode,force); if(ex!==undefined) return ex;      // inside =… or {{= … }}: functions + paths (js/expr.js)
  const open=(mode==='tpl'||mode==='path') && /\{\{(\s*)([\w.:\-]*(?:\s*[:.]\s*[\w.\-]*)?)$/.exec(val.slice(0,caret));
  if(open){
    const typed=open[2], sepM=/^(?:global|context|nodes)\s*([:.])/i.exec(typed), sep=sepM?sepM[1]:':';
    const tail=/^[\w.:\-]*\s*\}\}/.exec(val.slice(caret));       // the rest of a placeholder that is already closed gets replaced
    const vars=[...acVars(n), {scope:'secret',path:'',type:'',from:'a secret kept by the backend — type its name'}];
    const items=acMatch(vars,typed).map(({v,scope})=>{
      const s=scope==='global'||scope==='context'||scope==='nodes' ? sep : ':', more=v.more||!v.path;
      return {text:scope+s+v.path+(v.node?'.':'')+(more?'':'}}'), label:scope+s+(v.path||'…')+(v.path.endsWith('.')?'…':''), type:v.type, from:v.from, color:AC_COLOR[v.scope], more};
    });
    if(!typed) items.push(ENV_DOLLAR);
    return {items, from:caret-typed.length, to:caret+(tail?tail[0].length:0), auto:true};
  }
  if(mode==='tpl') return null;
  const lead=/^\s*(?:\$\.)?/.exec(val)[0], typed=val.slice(lead.length, Math.max(caret,lead.length));
  if(/[{}]/.test(val)) return null;
  let vars;
  if(mode==='own'){      // globalOutputs.sourcePath: a field of this node's own output (docs/global-outputs.md)
    const flat=(fs,pre)=>fs.filter(f=>/^[A-Za-z_$]/.test(f.name)).flatMap(f=>[{scope:'',path:pre+f.name,type:f.type,from:'output of this node'}, ...(f.type==='array' ? [] : flat(f.children||[],pre+f.name+'.'))]);
    vars=flat(ownOutput(n).fields||[],'');
  }
  else if(mode==='item') vars=acItemFields(n,el.dataset.side);      // Join: data-side picks the left or right list
  else vars=acVars(n);
  if(mode==='path' && n.type==='tool') vars.push({scope:'context',path:'',whole:true,type:'',from:'the whole output of the previous node'});
  const q=force ? '' : typed.trim(), dollar=mode==='path' && lead.includes('$');
  const items=dollar ? acDollar(vars,q) : acMatch(vars,q).map(({v,scope})=>v.whole ? {text:'context',label:'context',type:'',from:v.from,color:AC_COLOR.context}
    : {text:(scope?scope+'.':'')+v.path+(v.node?'.':''), label:(scope?scope+'.':'')+(v.path||'…')+(v.path.endsWith('.')?'…':''), type:v.type, from:v.from, color:AC_COLOR[v.scope], more:v.more||!v.path});
  const full=lc(val.slice(lead.length)), exact=['context','global'].includes(full) || items.some(i=>!i.more && lc(i.text)===full);
  if(!force && items.length===1 && exact) return null;            // already complete
  return {items, from:lead.length, to:val.length, auto:!!q && !exact};
}
function acOpen(el,force){
  const r=acAt(el,force);
  if(!r || !r.items.length) return acClose();
  ac={el, ...r, on:r.auto?0:-1, picked:false};
  acPop.textContent='';
  r.items.forEach((it,i)=>acPop.append(h('div',{class:'ac-row'+(it.hint?' hint':''),role:'option',id:'ac-'+i,style:`--k:${it.color}`,title:it.from,
    onmousemove:()=>{ if(ac && ac.on!==i) acMark(i,false); }, onclick:()=>acPick(i)},
    h('code',{},it.label), h('small',{},[it.type,it.from].filter(Boolean).join(' · ')))));
  acPop.hidden=false; acMark(ac.on,true); acPop.scrollTop=0; acPlace(true);
}
function acMark(i,scroll){
  ac.on=i;
  [...acPop.children].forEach((r,j)=>{ r.classList.toggle('on',j===i); r.setAttribute('aria-selected',j===i); if(j===i && scroll) r.scrollIntoView({block:'nearest'}); });
  if(i>=0) ac.el.setAttribute('aria-activedescendant','ac-'+i); else ac.el.removeAttribute('aria-activedescendant');
}
/** Caret position (viewport px) inside a textarea, measured with a hidden copy of the text before it */
function caretXY(t){
  const cs=getComputedStyle(t), d=h('div'), mark=h('span',{},'\u200b'), r=t.getBoundingClientRect();
  for(const p of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','lineHeight','tabSize','textTransform','whiteSpace','overflowWrap','wordBreak',
    'paddingTop','paddingRight','paddingBottom','paddingLeft']) d.style[p]=cs[p];
  d.style.cssText+=`;position:absolute;left:0;top:0;visibility:hidden;box-sizing:border-box;width:${t.clientWidth}px`;
  d.append(t.value.slice(0,t.selectionStart),mark); document.body.append(d);
  const x=r.left+t.clientLeft+mark.offsetLeft-t.scrollLeft, y=r.top+t.clientTop+mark.offsetTop-t.scrollTop, lh=mark.offsetHeight;
  d.remove(); return {x,y,h:lh};
}
function acPlace(opening){
  const el=ac.el, r=el.getBoundingClientRect(), box=pbody.getBoundingClientRect(), area=el.tagName==='TEXTAREA';
  const c=area ? caretXY(el) : {x:r.left,y:r.top,h:r.height};
  const top=Math.max(box.top, area?r.top:-1e9), bottom=Math.min(box.bottom, area?r.bottom:1e9);
  if(c.y+c.h<=top || c.y>=bottom){                                  // the caret is out of view: scrolled away, or the browser has yet to scroll to it (while typing)
    if(!opening) return acClose();
    requestAnimationFrame(()=>{ if(ac && ac.el===el) acPlace(); });
  }
  acPop.style.width=Math.min(Math.max(area?0:r.width,330),innerWidth-16)+'px';
  const w=acPop.offsetWidth, ph=acPop.offsetHeight, below=c.y+c.h+4;
  acPop.style.left=Math.max(8,Math.min(c.x,innerWidth-w-8))+'px';
  acPop.style.top=(below+ph<=innerHeight-8 || c.y-ph-4<8 ? Math.min(below,Math.max(8,innerHeight-ph-8)) : c.y-ph-4)+'px';
}
function acPick(i){
  const {el,items,from,to}=ac, it=items[i]; acClose();
  if(it.hint){ el.focus(); return; }                              // an explanation, nothing to insert
  el.focus(); el.setSelectionRange(from,to);
  acMute=true;
  try{
    if(!document.execCommand('insertText',false,it.text)){        // execCommand keeps Ctrl+Z working and fires the input event
      el.setRangeText(it.text,from,to,'end'); el.dispatchEvent(new Event('input',{bubbles:true}));
    }
  } finally { acMute=false; }
  if(it.more) acOpen(el);                                         // only a scope was inserted: go on with its names, if any
}
const acText=t=>t.tagName==='TEXTAREA' ? !t.classList.contains('schText') : t.tagName==='INPUT' && ['text','search','url',''].includes((t.getAttribute('type')||'').toLowerCase());
const acField=t=>t && t.dataset && !t.disabled && !t.readOnly && (t.dataset.ac || acText(t)) ? t : null;      // every text field: {{$ works in all of them
pbody.addEventListener('input',ev=>{ const t=acField(ev.target); if(t && !acMute) acOpen(t); });
const acIdle=ev=>{ const t=acField(ev.target); if(!t || (ac && ac.el===t && ev.type==='focusin')) return; if(!t.value || t.dataset.ac==='tpl' || !t.dataset.ac) acOpen(t); else if(ac) acClose(); };
pbody.addEventListener('focusin',acIdle);
pbody.addEventListener('click',acIdle);
pbody.addEventListener('focusout',()=>acClose());
pbody.addEventListener('keydown',ev=>{
  const t=acField(ev.target); if(!t || ev.isComposing || ev.keyCode===229) return;      // 229: an input method (e.g. Vietnamese Telex) is composing
  const plain=!ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey;
  if(!ac){
    if((ev.key===' ' && ev.ctrlKey) || (ev.key==='ArrowDown' && plain && t.tagName==='INPUT')){ acOpen(t,true); if(ac) ev.preventDefault(); }
    return;
  }
  if(ev.key==='Escape'){ acClose(); ev.preventDefault(); ev.stopPropagation(); return; }      // only close the list; keep the focus
  if(!plain) return;
  const k=ac.items.length;
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
    ac.picked=true; acMark(ev.key==='ArrowDown' ? (ac.on+1)%k : (ac.on<=0?k:ac.on)-1, true); ev.preventDefault();
  } else if((ev.key==='Enter' && ac.on>=0) || (ev.key==='Tab' && ac.on>=0 && (ac.picked || t.dataset.ac==='tpl'))){ ev.preventDefault(); acPick(ac.on); }
  else if(ev.key==='ArrowLeft'||ev.key==='ArrowRight'||ev.key==='Home'||ev.key==='End') acClose();
});
acPop.addEventListener('mousedown',ev=>ev.preventDefault());      // keep the focus in the field
window.addEventListener('scroll',ev=>{ if(ac && ev.target!==acPop) acPlace(); },true);
window.addEventListener('resize',acClose);
