/* ===================== Workflow library: create / open / rename / duplicate / delete ===================== */
const uid=()=>'wf-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const curItem=()=>lib.items[lib.currentId];
const validState=s=>!!s && Array.isArray(s.nodes) && s.nodes.some(n=>n.type==='start');
const fmtTime=t=>new Date(t).toLocaleString('en-US',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const byRecent=()=>Object.values(lib.items).sort((a,b)=>b.updated-a.updated);
const setNameInput=()=>{ const n=curItem()?.name||''; $('#wfName').value=n; document.title=(n?n+' — ':'')+'Workflow Builder'; };

/** Build a workflow from saved data onto the canvas (replaces the current state) */
function mountState(s){
  state={nodes:[],edges:s.edges||[],view:s.view||{x:0,y:0,k:1},seq:s.seq||1,counters:s.counters||{}};
  layer.textContent=''; els.clear(); selected=null; picked.clear();
  const turned=offFlagsToBlocks(s.nodes,state.edges);      // "Disable branch" (removed 29 Dec 2026) → Block from here on that output's edges (js/branches.js)
  for(const n of s.nodes){ normalizeNode(n); state.nodes.push(n); mountNode(n); }
  const gs=groupsIn(s.groups); if(gs.length) state.groups=gs;      // display-only frames (groups.js)
  if(s.envId) state.envId=s.envId;      // the environment this workflow picked (js/environments.js): UI only, not exported
  fixPorts();
  const back=s[PREV_FMT] ? previousPathsBack(true) : 0;      // saved while a Switch put out { previous, matchedCase } (22 Dec 2026, a few minutes)
  for(const e of state.edges) if('routeY' in e){      // saved before return paths followed their Loop: an absolute height
    const l=byId(e.to); if(l && Number.isFinite(e.routeY)) e.run=Math.round(e.routeY-portPos(l,'in').y); delete e.routeY;
  }
  syncCtxChains();      // where each node's context comes from, so a node put in between later is noticed (js/ctx-follow.js)
  renderPanel(); applyView(); renderEdges(); renderEnvPick();
  if(back){ save(true); toast(backNote(back),'ok'); }
  else if(turned){ save(true); toast(`${turned} disabled branch${turned>1?'es are':' is'} now blocked on ${turned>1?'their edges':'its edge'} (Block from here): same result, left out of the exported JSON`,'ok'); }
}
function activate(id){
  histStash();
  lib.currentId=id;
  const s=lib.items[id].state;
  if(validState(s)) mountState(s); else reset();
  histLoad(id);
  setNameInput(); persist(); updateStat();
}
function openWorkflow(id){
  if(!lib.items[id] || id===lib.currentId) return;
  save(true);                       // save the open workflow before switching
  activate(id); closeLib();
  toast(`Opened "${curItem().name}"`,'ok');
}
function newWorkflow(name){
  if(lib.currentId){ save(true); histStash(); }
  const used=new Set(Object.values(lib.items).map(i=>i.name));
  let n=Object.keys(lib.items).length+1; while(!name && used.has(`Workflow ${n}`)) n++;
  const id=uid(), now=Date.now();
  lib.items[id]={id, name:name||`Workflow ${n}`, created:now, updated:now, state:null};
  lib.currentId=id; reset(); setNameInput();     // reset() builds the Start node and saves automatically
  histReset();                                   // a new workflow starts with an empty undo history
  return lib.items[id];
}
function duplicateWorkflow(id){
  save(true);
  const src=lib.items[id], nid=uid(), now=Date.now();
  lib.items[nid]={id:nid, name:src.name+' (copy)', created:now, updated:now, state:JSON.parse(JSON.stringify(src.state))};
  persist(); renderLib();
}
function deleteWorkflow(id){
  const wasCurrent=id===lib.currentId;
  delete lib.items[id];
  if(wasCurrent){
    const next=byRecent()[0];
    if(next) activate(next.id); else { lib.currentId=null; newWorkflow(); }
  }
  histOf.delete(id);
  persist(); renderLib();
}

/* --- list dialog --- */
function renderLib(){
  const q=$('#libSearch').value.trim().toLowerCase(), box=$('#libList'); box.textContent='';
  const items=byRecent().filter(i=>i.name.toLowerCase().includes(q));
  if(!items.length){ box.append(h('p',{class:'note',style:'padding:22px;text-align:center'}, q?'No workflows found.':'No workflows yet.')); return; }
  for(const it of items){
    const isCur=it.id===lib.currentId, st=it.state||{nodes:[],edges:[]};
    const nm=h('input',{class:'nm',type:'text',value:it.name,spellcheck:'false',maxlength:80,title:'Click to rename'});
    nm.addEventListener('input',()=>{ it.name=nm.value; if(isCur) setNameInput(); persist(); });
    nm.addEventListener('change',()=>{ if(!nm.value.trim()){ nm.value=it.name='Untitled'; if(isCur) setNameInput(); persist(); } });
    nm.addEventListener('keydown',e=>{ if(e.key==='Enter') nm.blur(); });
    const del=h('button',{class:'btn sm danger'},'Delete'); let armed=0;
    del.addEventListener('click',()=>{
      if(!armed){ del.textContent='Delete for sure?'; del.classList.add('armed'); armed=setTimeout(()=>{ armed=0; del.textContent='Delete'; del.classList.remove('armed'); },3000); }
      else { clearTimeout(armed); deleteWorkflow(it.id); toast(`Deleted "${it.name}"`); }
    });
    box.append(h('div',{class:'wfrow'+(isCur?' cur':'')},
      h('div',{class:'wfinfo'}, nm, h('small',{},`${st.nodes.length} nodes · ${st.edges.length} edges · last edited ${fmtTime(it.updated)}${isCur?' · open':''}`)),
      h('div',{class:'wfact'},
        isCur ? h('button',{class:'btn sm',onclick:closeLib},'Continue') : h('button',{class:'btn primary sm',onclick:()=>openWorkflow(it.id)},'Open'),
        h('button',{class:'btn sm',onclick:()=>duplicateWorkflow(it.id)},'Duplicate'), del)));
  }
}
function openLib(){ save(true); $('#libSearch').value=''; renderLib(); $('#lib').hidden=false; $('#libSearch').focus(); }
function closeLib(){ $('#lib').hidden=true; }

$('#btnLib').onclick=openLib;
$('#libClose').onclick=closeLib;
$('#lib').addEventListener('pointerdown',e=>{ if(e.target.id==='lib') closeLib(); });   // click the dimmed backdrop to close
$('#libSearch').addEventListener('input',renderLib);
const createNew=()=>{ const it=newWorkflow(); closeLib(); toast(`Created "${it.name}" — you can rename it in the top bar`,'ok'); $('#wfName').select(); };
$('#btnNew').onclick=createNew;
$('#libNew').onclick=createNew;

/* workflow name in the top bar */
$('#wfName').addEventListener('input',e=>{ const it=curItem(); if(!it) return; it.name=e.target.value; it.updated=Date.now(); document.title=(it.name?it.name+' — ':'')+'Workflow Builder'; persist(); });
$('#wfName').addEventListener('change',e=>{ const it=curItem(); if(it && !e.target.value.trim()){ it.name=e.target.value='Untitled'; persist(); } });
$('#wfName').addEventListener('keydown',e=>{ if(e.key==='Enter') e.target.blur(); });
