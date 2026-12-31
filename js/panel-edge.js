/* ===================== Edge panel and panel width =====================
   A selected edge opens the same right-hand panel as a node (layout in the style of draw.io's Format panel:
   folding sections, one label and one control per row). Only what an edge already has is shown: the shape,
   line, width and colour of docs/edge-appearance.md, Block from here (docs/disabled-branches.md),
   Reset path / Reset label and Delete. Nothing here is new in the JSON.
   The panel's left edge is a grip: drag it to change the width of the panel (nodes and edges alike),
   double-click it to put the width back. The width is kept in localStorage (wf-panel-width-v1), not in the workflow. */

const EDGE_ICON='<svg viewBox="0 0 22 16" aria-hidden="true" style="width:22px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round"><path d="M2,13 C12,13 10,3 20,3"/></svg>';
let edgeSync=null;      // updates the controls of the edge panel in place (no rebuild, so focus stays in the width box)

const panelEdgeObj=()=>panelEdge ? state.edges.find(x=>x.id===panelEdge) : null;
const nodeTitle=n=>n ? (String(n.name||'').trim() || TYPES[n.type].label) : '?';

function renderEdgePanel(e,force){
  if(!force && panelEdge===e.id && !panel.hidden){ syncEdgePanel(); return; }
  acClose(); markScopes(null);
  const same=panelEdge===e.id, st=pbody.scrollTop;
  panelId=null; curNode=null; panelEdge=e.id; panel.hidden=false;
  buildEdgePanel(e);
  pbody.scrollTop = same ? st : 0;
}

/** Called from syncEdgeBar() each time the edges are drawn: keep the edge panel in step, close it when its edge is gone. */
function syncEdgePanel(){
  if(!panelEdge || panel.hidden) return;
  const e=panelEdgeObj();
  if(!e){ hidePanel(); return; }
  if(edgeSync) edgeSync(e);
}

function buildEdgePanel(e){
  panel.classList.add('edgemode'); panel.classList.remove('groupmode');
  $('#panelTitle').textContent='Edge';
  $('#panelSub').textContent='Edge config';
  $('#panelIc').innerHTML=EDGE_ICON;
  $('#panelDup').hidden=true;
  panel.style.setProperty('--c','#666e75');
  pbody.textContent='';
  const cur=()=>panelEdgeObj();
  const act=(k,v='')=>{ const x=cur(); if(x) edgeAct(x,k,v); };
  const row=(label,ctl,hint)=>h('div',{class:'erow'},h('span',{class:'elbl'},label),ctl,hint?h('small',{class:'ehint'},hint):null);
  const seg=(key,opts)=>h('div',{class:'eseg',role:'group'},...opts.map(([v,t,svg])=>{
    const b=h('button',{type:'button',class:'esegb','data-k':key,'data-v':v,title:t,'aria-label':t,onclick:()=>act(key,v)});
    if(svg) b.innerHTML=svg; else b.textContent=t; return b;
  }));
  const ic=p=>`<svg viewBox="0 0 22 16" aria-hidden="true">${p}</svg>`;

  /* ---- Connection ---- */
  const s=byId(e.from), d=byId(e.to);
  const nodeBtn=n=>h('button',{type:'button',class:'linkbtn enode',title:'Open this node',onclick:()=>{ if(n){ select({kind:'node',id:n.id}); } }},nodeTitle(n),h('code',{},n ? n.id : '?'));
  const lab=edgeLabel(e);
  const conn=[row('From',nodeBtn(s)), row('To',nodeBtn(d))];
  if(lab){
    const edit=Number.isInteger(e.port) && hasCases(s) && !isIf(s)
      ? h('button',{type:'button',class:'linkbtn',title:isFork(s) ? 'Open the Fork at this branch to change its name' : 'Open the node at this case to change its label / value',onclick:()=>{ pendingFocus={id:e.from, idx:e.port}; select({kind:'node',id:e.from},'keep'); renderPanel(true); }},isFork(s) ? 'Edit branch' : 'Edit case')
      : null;
    conn.push(row('Output',h('span',{class:'eout'},h('span',{class:'eouttxt'+(lab.empty?' bad':'')},lab.text),edit)));
  }
  conn.push(row('EdgeId',h('input',{type:'text',value:e.id,disabled:true})));
  pbody.append(sec('Connection',conn));

  /* ---- Line ---- */
  const shapeSeg=seg('shape',[['curved','Curved line',ic('<path d="M2,13 C12,13 10,3 20,3"/>')],['straight','Straight line',ic('<path d="M2,13 L20,3"/>')],['step','Stepped line',ic('<path d="M2,13 H11 V3 H20"/>')]]);
  const lineSeg=seg('line',[['','Solid line',ic('<path d="M2,8 H20"/>')],['dashed','Dashed line',ic('<path d="M2,8 H20" stroke-dasharray="3.4 4.4"/>')]]);
  const wIn=h('input',{type:'number',min:'1',max:'8',step:'0.2',placeholder:'2.2',class:'ewidth',title:'Line width, 1 – 8 (empty = normal, 2.2)'});
  wIn.addEventListener('change',()=>{
    const x=cur(); if(!x) return;
    const t=wIn.value.trim();
    if(t===''){ setEdgeStyle('width',undefined,x); return; }
    let v=Number(t); if(!Number.isFinite(v)){ wIn.value=x.style?.width??''; return; }
    v=Math.round(Math.min(8,Math.max(1,v))*10)/10;
    if(v===2.2) setEdgeStyle('width',undefined,x); else setEdgeStyle('width',v,x);
  });
  const wPre=seg('width',[['1.2','Thin line',ic('<path d="M3,8 H19" stroke-width="1.2"/>')],['','Normal line',ic('<path d="M3,8 H19" stroke-width="2.4"/>')],['4','Thick line',ic('<path d="M3,8 H19" stroke-width="5"/>')]]);
  const sw=h('div',{class:'eswatch',role:'group'},...EDGE_COLORS.map(([n,c])=>{
    const b=h('button',{type:'button',class:'eswb','data-v':c,title:n+' color','aria-label':n+' color',onclick:()=>act('color',c)});
    b.style.setProperty('--sw',c||'linear-gradient(135deg,#adb1b5 50%,#e00842 50%)'); return b;
  }));
  const cIn=h('input',{type:'color',class:'ecolor',title:'Any colour (#rrggbb)'});
  cIn.addEventListener('input',()=>{ const x=cur(); if(x) setEdgeStyle('color',cIn.value.toLowerCase(),x); });
  pbody.append(sec('Line',[
    row('Shape',shapeSeg),
    row('Pattern',lineSeg),
    row('Width',h('div',{class:'ewrow'},h('span',{class:'eunit'},wIn,h('i',{},'px')),wPre)),
    row('Color',h('div',{class:'ecrow'},sw,cIn))
  ]));

  /* ---- Label (only for an edge with a case label) ---- */
  const lblReset=h('button',{type:'button',class:'btn sm',onclick:()=>act('lreset')},'Reset label');
  const lblInfo=h('span',{class:'emuted'});
  const lblSec=sec('Label',[row('Place',h('div',{class:'ebtns'},lblInfo,lblReset),'Drag the label on the canvas to move it; drag the round arrow above it to turn it.')]);

  /* ---- Path ---- */
  const pathReset=h('button',{type:'button',class:'btn sm',onclick:()=>act('reset')},'Reset path');
  const pathInfo=h('span',{class:'emuted'});
  const pathSec=sec('Path',[row('Bends',h('div',{class:'ebtns'},pathInfo,pathReset),'Drag the line or a bend on the canvas to change the path.')]);

  /* ---- Debugging ---- */
  const blk=h('button',{type:'button',class:'btn sm',onclick:()=>act('block')});
  const dbgHint=h('small',{class:'ehint'});
  const dbgSec=sec('Debugging',[h('div',{class:'ebtns wrap'},blk),dbgHint]);

  pbody.append(lblSec,pathSec,dbgSec,
    h('div',{class:'edel'},h('button',{type:'button',class:'btn danger',title:'Delete this edge (Delete key)',onclick:()=>act('delete')},'Delete edge')));

  edgeSync=x=>{
    const ret=isRet(x), st=x.style||{}, curV={shape:edgeShape(x,ret), line:st.line||'', width:String(st.width||''), color:st.color||''};
    pbody.querySelectorAll('.esegb').forEach(b=>{
      const k=b.dataset.k; b.setAttribute('aria-pressed', curV[k]===b.dataset.v);
      if(k==='shape' && b.dataset.v==='straight') b.hidden=ret;      // a straight return path would run through the nodes
    });
    sw.querySelectorAll('.eswb').forEach(b=>b.setAttribute('aria-pressed', curV.color===b.dataset.v));
    if(document.activeElement!==wIn) wIn.value=st.width??'';
    cIn.value=/^#[0-9a-f]{6}$/i.test(st.color||'') ? st.color : '#adb1b5';
    cIn.classList.toggle('on', !!st.color && !EDGE_COLORS.some(([,c])=>c===st.color));
    const hasLbl=!!canvasLabel(x); lblSec.hidden=!hasLbl;
    const moved=!!x.lbl, turned=!!x.lrot;
    lblInfo.textContent=moved||turned ? [moved?'moved':'', turned?`turned ${x.lrot}°`:''].filter(Boolean).join(', ') : 'usual place';
    lblReset.disabled=!moved && !turned;
    const own=hasOwnPath(x); pathInfo.textContent=own ? 'adjusted by hand' : 'automatic';
    pathReset.disabled=!own && !x.lane;
    const on=!!x.blocked; blk.textContent=on ? 'Unblock' : 'Block from here'; blk.setAttribute('aria-pressed',on);
    blk.title=on ? 'Blocked from here: this edge and everything after it are grey and left out of the exported JSON — click to run them again'
                 : 'Block from here for debugging: this edge and everything after it do not run, turn grey and are left out of the exported JSON';
    const sn=byId(x.from), can=isCaseEdge(x);
    dbgHint.textContent='Greyed parts do not run and are left out of the exported JSON.'+(can ? (isIf(sn)
      ? ' On this output of an If/Else the edge and its branch are left out; the route keys keep this EdgeId.'
      : isFork(sn) ? ' This edge leaves a Fork branch: blocking it also takes that branch out of the export (later branches move up).'
      : ' This edge leaves a case output: blocking it also takes that case out of the export (later cases move up).') : '');
  };
  edgeSync(e);
}

/* ---------- Panel width: the grip on the panel's left edge ---------- */
const PANEL_W_KEY='wf-panel-width-v1', PANEL_W_DEF=360, PANEL_W_MIN=280, PANEL_W_MAX=960;
const panelGrip=$('#panelGrip');
/** Widest the panel may be now: next to the canvas the canvas keeps at least 260 px; on a narrow screen (panel over the canvas) 40 px stay free. */
function panelMaxW(){
  const docked=getComputedStyle(panel).position!=='absolute';
  const aside=$('#app > aside'), asideW=docked && aside ? aside.offsetWidth : 0;
  return Math.max(PANEL_W_MIN, Math.min(PANEL_W_MAX, innerWidth-asideW-(docked?260:40)));
}
let panelW=null;      // the width chosen by the user (null = default)
function applyPanelW(){
  if(panelW==null){ panel.style.removeProperty('--pw'); panelGrip.setAttribute('aria-valuenow',PANEL_W_DEF); return; }
  const w=Math.round(Math.min(panelMaxW(),Math.max(PANEL_W_MIN,panelW)));
  panel.style.setProperty('--pw',w+'px'); panelGrip.setAttribute('aria-valuenow',w);
}
function setPanelW(w,store=true){
  panelW = w==null ? null : Math.round(Math.min(panelMaxW(),Math.max(PANEL_W_MIN,w)));
  applyPanelW();
  if(store) try{ if(panelW==null) localStorage.removeItem(PANEL_W_KEY); else localStorage.setItem(PANEL_W_KEY,String(panelW)); }catch(_){}
  if(typeof envHlRefresh==='function') envHlRefresh();
}
(function initPanelGrip(){
  try{ const v=Number(localStorage.getItem(PANEL_W_KEY)); if(Number.isFinite(v) && v>0) panelW=v; }catch(_){}
  panelGrip.setAttribute('aria-valuemin',PANEL_W_MIN); panelGrip.setAttribute('aria-valuemax',PANEL_W_MAX);
  applyPanelW();
  let g=null;      // {pid, x0, w0}
  panelGrip.addEventListener('pointerdown',ev=>{
    if(ev.button!==0 && ev.pointerType==='mouse') return;
    ev.preventDefault(); acClose();
    g={pid:ev.pointerId, x0:ev.clientX, w0:panel.getBoundingClientRect().width};
    try{ panelGrip.setPointerCapture(ev.pointerId); }catch(_){}
    panelGrip.classList.add('on'); document.body.classList.add('panel-resizing');
  });
  panelGrip.addEventListener('pointermove',ev=>{
    if(!g || ev.pointerId!==g.pid) return;
    setPanelW(g.w0+(g.x0-ev.clientX),false);      // the grip is on the left: moving left makes the panel wider
  });
  const end=ev=>{
    if(!g || ev.pointerId!==g.pid) return;
    g=null; panelGrip.classList.remove('on'); document.body.classList.remove('panel-resizing');
    setPanelW(panelW,true);
  };
  panelGrip.addEventListener('pointerup',end);
  panelGrip.addEventListener('pointercancel',end);
  panelGrip.addEventListener('lostpointercapture',end);
  panelGrip.addEventListener('dblclick',()=>setPanelW(null));
  panelGrip.addEventListener('keydown',ev=>{      // keyboard: arrows 16 px (Shift: 64 px), Home = default width
    const step=ev.shiftKey?64:16, w=panel.getBoundingClientRect().width;
    if(ev.key==='ArrowLeft'){ ev.preventDefault(); setPanelW(w+step); }
    else if(ev.key==='ArrowRight'){ ev.preventDefault(); setPanelW(w-step); }
    else if(ev.key==='Home'){ ev.preventDefault(); setPanelW(null); }
  });
  window.addEventListener('resize',applyPanelW);
})();
