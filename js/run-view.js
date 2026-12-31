/* ===================== Run preview: how far a run got, on the canvas (docs/backend-api.md, "Run preview") =====================
   Loads GET /workflow-runs/{runId}, marks every node of the open workflow with what the run did there (finished,
   failed, running, stopped, skipped, not reached, and how many times it ran), lights the edges between nodes that
   ran, and shows a panel with the whole run in time order, one node's events (click the node), errorJson, and the
   trigger input / output. eventPayloadJson and the other *Json fields come as JSON text: they are parsed (also
   JSON inside JSON) and shown pretty-printed. While the run is not finished the page reads it again every polling interval (Backend → Connection, bePollMs). */
let runView=null;      // {runId, wfLocal, data, m (runModel), tab, sel, live, timer, open:Set of event indexes}

/** JSON text → value, also JSON text inside it (up to 3 levels deep each); leftover \uXXXX in text are decoded */
function runParse(v,depth=0){
  if(typeof v==='string'){
    const t=v.trim();
    if(depth<6 && /^[\[{"]/.test(t)){ try{ return runParse(JSON.parse(t),depth+1); }catch(e){} }
    return /\\u[0-9a-fA-F]{4}/.test(v) ? v.replace(/\\u([0-9a-fA-F]{4})/g,(a,x)=>String.fromCharCode(parseInt(x,16))) : v;
  }
  if(Array.isArray(v)) return v.map(x=>runParse(x,depth));
  if(v && typeof v==='object'){ const o={}; for(const [k,x] of Object.entries(v)) o[k]=runParse(x,depth); return o; }
  return v;
}
const runPick=(o,...keys)=>{ for(const k of keys) if(o && o[k]!=null) return o[k]; return undefined; };
const RUN_FAIL=/fail|error|fault|exception|timeout|timed.?out|cancel|abort|reject/i;
const RUN_DONE=/complet|succe|finish|done|ended/i;
/* Which events decide a node's status. When the run has executor-level events (executor.invoked / executor.completed …),
   only those count: a node is finished on executor.completed alone. Sub-events (http.response, an agent's own
   "…completed" steps) stay in the logs but never mark a node finished or failed (anh Đua, 29 Dec 2026).
   executor.invoked is the only start name seen in a real run; the fail / skip names are guesses (docs/backend-api.md).
   A run without any executor.* event falls back to the name keywords (RUN_DONE / RUN_FAIL). */
const EX_ANY=/^executor\./i, EX_START=/^executor\.(invoked|started)$/i, EX_DONE=/^executor\.completed$/i;
const EX_FAIL=/^executor\.(failed|faulted|error|errored|exception|timedout|timeout|cancelled|canceled|aborted)$/i, EX_SKIP=/^executor\.skipped$/i;
const runExecMode=ev=>ev.some(e=>EX_ANY.test(e.type));
/** 'done' | 'fail' | 'skip' | 'start' | '' — what one event says about its node (exec: the run has executor.* events) */
function runEvKind(t,exec){
  if(exec) return EX_DONE.test(t)?'done' : EX_FAIL.test(t)?'fail' : EX_SKIP.test(t)?'skip' : EX_START.test(t)?'start' : '';
  return RUN_FAIL.test(t)?'fail' : /skip/i.test(t)?'skip' : RUN_DONE.test(t)?'done' : /invok|start|begin/i.test(t)?'start' : '';
}

/** The run answer → events in time order and what each node did */
function runModel(d){
  d=d && typeof d==='object' ? (d.data && d.data.nodeEvents ? d.data : d) : {};
  const raw=runPick(d,'nodeEvents','NodeEvents','events','Events')||[];
  const ev=(Array.isArray(raw)?raw:[]).map((e,i)=>{
    const at=runPick(e,'createdAt','CreatedAt','timestamp','time','occurredAt');
    return {i, node:String(runPick(e,'nodeKey','NodeKey','nodeId','NodeId')??''), type:String(runPick(e,'eventType','EventType','type','event')??''),
      at:at?Date.parse(at):NaN, atRaw:at, payload:runPick(e,'eventPayloadJson','EventPayloadJson','payload','data')};
  }).sort((a,b)=>(isNaN(a.at)||isNaN(b.at)) ? a.i-b.i : a.at-b.at || a.i-b.i);
  const status=String(runPick(d,'runStatus','RunStatus','status','Status','state')??'');
  const ended=beTerminal(status) || !!runPick(d,'endedAt','EndedAt');
  const failedRun=RUN_FAIL.test(status);
  const nodes=new Map();
  for(const e of ev){ if(!e.node) continue; let n=nodes.get(e.node); if(!n) nodes.set(e.node,n={key:e.node, events:[], runs:0, fails:0}); n.events.push(e); }
  const lastNode=[...ev].reverse().find(e=>e.node)?.node||null;
  const exec=runExecMode(ev);
  for(const n of nodes.values()){
    const ks=n.events.map(e=>runEvKind(e.type,exec)), ex=n.events.filter((e,i)=>ks[i]);
    n.runs=ks.filter(k=>k==='start').length || ks.filter(k=>k==='done').length || 1;      // ×N: executor.invoked, not sub-events
    n.fails=ks.filter(k=>k==='fail').length;
    const lk=ex.length ? runEvKind(ex[ex.length-1].type,exec) : '';
    n.status = lk==='fail' ? 'fail' : lk==='skip' ? 'skip' : lk==='done' ? 'ok'
      : !ended ? 'running' : failedRun && (n.key===lastNode || lk==='start') ? 'fail' : 'stopped';
    n.first=n.events[0].at; n.last=n.events[n.events.length-1].at;
  }
  return {d, ev, nodes, status, ended, failedRun, lastNode, exec,
    runId:String(runPick(d,'workflowRunId','runId','id')??''), workflowId:String(runPick(d,'workflowId','WorkflowId')??''),
    startedAt:runPick(d,'startedAt','StartedAt'), endedAt:runPick(d,'endedAt','EndedAt')};
}
const RUN_LBL={ok:'Finished', fail:'Failed', running:'Running', stopped:'Did not finish', skip:'Skipped', none:'Not reached'};

/* --- canvas marks --- */
function runPaint(){
  document.querySelectorAll('.node.run-ok,.node.run-fail,.node.run-running,.node.run-stopped,.node.run-skip,.node.run-none').forEach(el=>{
    el.classList.remove('run-ok','run-fail','run-running','run-stopped','run-skip','run-none','run-cur','run-sel'); el.querySelector('.runbadge')?.remove(); });
  gEdges.querySelectorAll('.edge-g.run-taken').forEach(g=>g.classList.remove('run-taken'));
  document.body.classList.toggle('run-view',!!runView);
  if(!runView || !runView.m) return paintGroupRuns();
  if(runView.wfLocal!==lib.currentId){ runClose(); return; }      // another workflow was opened: the marks belong to the first one
  const m=runView.m;
  for(const n of state.nodes){
    const el=els.get(n.id); if(!el) continue;
    const r=m.nodes.get(n.id), st=r ? r.status : 'none';
    el.classList.add('run-'+st);
    if(n.id===m.lastNode && !m.ended) el.classList.add('run-cur');
    if(n.id===runView.sel) el.classList.add('run-sel');
    const b=h('span',{class:'runbadge',title:RUN_LBL[st]+(r?` · ran ${r.runs}×`:'')},
      {ok:'✓',fail:'✕',running:'●',stopped:'■',skip:'↷',none:''}[st], r && r.runs>1 ? ` ×${r.runs}` : '');
    if(st!=='none') el.append(b);
  }
  for(const e of state.edges) if(m.nodes.has(e.from) && m.nodes.has(e.to)){
    const g=gEdges.querySelector(`[data-edge="${CSS.escape(e.id)}"]`)?.parentNode; if(g) g.classList.add('run-taken');
  }
  paintGroupRuns();      // a collapsed group shows how its nodes ran (groups.js)
}
const _renderEdgesRun=renderEdges;
renderEdges=function(...a){ const r=_renderEdgesRun.apply(this,a); if(runView) runPaint(); return r; };      // edges are drawn again often: keep the marks

/* --- the bar and the popup ---
   The bar (top of the canvas, small, like VS Code's run toolbar): status, run id, time, nodes ran, the newest event,
   and Timeline / Live / Refresh / Close. Click a node (or the newest event, or Timeline) to open the popup: that node's
   events (or the whole run), its summary, input / output and error. Events open one by one to show their JSON.
   Reading the run again never rebuilds the popup when nothing changed, and keeps its scroll and the opened events.
   The mouse wheel over the bar or the popup scrolls them; it does not zoom the canvas. */
const runBar=h('div',{id:'runBar'}), runPop=h('div',{id:'runPop'}); runBar.hidden=runPop.hidden=true;
for(const el of [runBar,runPop]){
  el.addEventListener('wheel',ev=>ev.stopPropagation(),{passive:true});      // scroll here, no canvas zoom
  for(const t of ['pointerdown','mousedown','dblclick','touchstart']) el.addEventListener(t,ev=>ev.stopPropagation(),{passive:true});      // no pan / selection box / node pick from inside
}
$('#canvas').append(runBar,runPop);
const runBox=runPop;      // older name
const runTime=t=>{ if(t==null||t==='') return '—'; const x=new Date(t); return isNaN(x) ? String(t) : x.toLocaleTimeString('en-GB',{hour12:false})+'.'+String(x.getMilliseconds()).padStart(3,'0'); };
const runDur=ms=>!isFinite(ms) ? '—' : ms<1000 ? `${Math.round(ms)} ms` : ms<60000 ? `${(ms/1000).toFixed(1)} s` : `${Math.floor(ms/60000)} m ${Math.round(ms%60000/1000)} s`;
const runName=key=>{ const n=byId(key); return n ? (n.name||TYPES[n.type].label) : key; };
/** Pretty JSON with colours, or the text as it is */
function runJsonEl(v){
  const p=runParse(v), pre=h('pre',{class:'runjson'});
  if(p==null) pre.textContent='null';
  else if(typeof p==='object') pre.innerHTML=hlJson(JSON.stringify(p,null,2));
  else pre.textContent=String(p);
  return pre;
}
function runEventRow(e,withNode){
  const m=runView.m, t0=Date.parse(m.startedAt), k=runEvKind(e.type,m.exec), cls=k==='fail'?' fail':k==='done'?' ok':k?' ex':'';
  const sum=h('summary',{},
    h('span',{class:'rt'},runTime(e.atRaw)), h('span',{class:'rrel'},isFinite(t0)&&isFinite(e.at)?'+'+runDur(e.at-t0):''),
    withNode ? h('a',{class:'rnode'+(byId(e.node)?'':' gone'),title:byId(e.node)?'Show this node\'s events':'Not on this canvas',onclick:ev=>{ ev.preventDefault(); runSelect(e.node,true); }},runName(e.node)) : null,
    h('span',{class:'rtype'+cls},e.type||'event'));
  const row=h('details',{class:'runev','data-i':e.i},sum);
  const fill=()=>{ if(row.dataset.filled) return; row.dataset.filled='1';
    const pre=runJsonEl(e.payload);
    row.append(pre,h('div',{class:'bebar'},h('button',{class:'btn sm',onclick:async()=>{ if(await copyText(pre.textContent)) toast('✓ Payload copied','ok'); }},'Copy payload')));
  };
  row.addEventListener('toggle',()=>{ if(row.open){ fill(); runView.open.add(e.i); } else runView.open.delete(e.i); });
  if(runView.open.has(e.i)){ row.open=true; fill(); }
  return row;
}
const RUN_PAGE=300;
/** Events as rows, 300 at a time. New events of a run that goes on are added at the end (list.addMore) */
function runList(list,withNode){
  const box=h('div',{class:'runlist'}); let shown=0;
  const more=()=>{ const part=list.slice(shown,shown+RUN_PAGE); shown+=part.length; box.querySelector('.runmore')?.remove(); box.querySelector('.note')?.remove();
    box.append(...part.map(e=>runEventRow(e,withNode)));
    if(shown<list.length) box.append(h('button',{class:'btn sm runmore',onclick:more},`Show ${Math.min(RUN_PAGE,list.length-shown)} more of ${list.length-shown}`)); };
  if(!list.length) box.append(h('div',{class:'note'},'No events yet.')); else more();
  box.addMore=nl=>{ const atEnd=shown>=list.length; list=nl; if(atEnd) more(); else { box.querySelector('.runmore')?.remove(); box.append(h('button',{class:'btn sm runmore',onclick:more},`Show ${Math.min(RUN_PAGE,list.length-shown)} more of ${list.length-shown}`)); } };
  return box;
}
const runSc=m=>m.failedRun?'fail':m.ended?'ok':'running';

/** The small bar, like VS Code's run toolbar: ⠿ drag · status · ⏸ / ▶ live · ⟲ run again · ■ stop watching · progress · newest event · Timeline.
   Always cheap to draw again. Only what the app can do: no debugger steps, the backend has none. */
const RUN_IC={
  grip:'<svg viewBox="0 0 16 16" width="14" height="14"><g fill="currentColor"><circle cx="5.5" cy="3.5" r="1.2"/><circle cx="10.5" cy="3.5" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12.5" r="1.2"/><circle cx="10.5" cy="12.5" r="1.2"/></g></svg>',
  pause:'<svg viewBox="0 0 16 16" width="14" height="14"><g fill="currentColor"><rect x="4" y="3" width="2.6" height="10" rx=".6"/><rect x="9.4" y="3" width="2.6" height="10" rx=".6"/></g></svg>',
  play:'<svg viewBox="0 0 16 16" width="14" height="14"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>',
  again:'<svg viewBox="0 0 16 16" width="15" height="15"><path d="M3.2 8a4.8 4.8 0 1 0 1.6-3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.6 1.6v3.2h3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  refresh:'<svg viewBox="0 0 16 16" width="14" height="14"><path d="M12.8 8A4.8 4.8 0 1 1 11.4 4.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M11.8 1.8v3h-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  stop:'<svg viewBox="0 0 16 16" width="14" height="14"><rect x="3.2" y="3.2" width="9.6" height="9.6" rx="1" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  list:'<svg viewBox="0 0 16 16" width="14" height="14"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5.5 4h8M5.5 8h8M5.5 12h8"/></g><g fill="currentColor"><circle cx="2.6" cy="4" r="1"/><circle cx="2.6" cy="8" r="1"/><circle cx="2.6" cy="12" r="1"/></g></svg>'};
const rIcon=(k,title,cls,on)=>{ const b=h('button',{class:'rbtn ric'+(cls?' '+cls:''),title,'aria-label':title,onclick:on}); b.innerHTML=RUN_IC[k]; return b; };
let runTick=null;      // the seconds count while the run runs
function runRenderBar(){
  const v=runView; runBar.textContent=''; runBar.hidden=false;
  if(v.barAt){ runBar.style.left=v.barAt.x+'px'; runBar.style.top=v.barAt.y+'px'; runBar.style.transform='none'; } else { runBar.style.left=runBar.style.top=runBar.style.transform=''; }
  const grip=h('span',{class:'rgrip',title:'Drag to move'}); grip.innerHTML=RUN_IC.grip;
  grip.onpointerdown=ev=>{
    ev.preventDefault(); const cr=canvas.getBoundingClientRect(), br=runBar.getBoundingClientRect(), dx=ev.clientX-br.left, dy=ev.clientY-br.top;
    const mv=e=>{ const x=Math.max(0,Math.min(e.clientX-cr.left-dx,cr.width-br.width)), y=Math.max(0,Math.min(e.clientY-cr.top-dy,cr.height-br.height));
      runView.barAt={x,y}; runBar.style.left=x+'px'; runBar.style.top=y+'px'; runBar.style.transform='none'; };
    const up=()=>{ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); };
    window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
  };
  const stop=rIcon('stop','Stop watching and close the run view (the run on the backend goes on)','rstop',runClose);
  const again=rIcon('again','Run again: trigger this workflow again with the same inputs (POST /workflows/{id}/trigger?wait=false) and follow the new run','ragain',runAgain);
  clearInterval(runTick); runTick=null;
  if(!v.m){ runBar.append(grip,h('span',{class:'runchip running'},'…'),h('span',{class:'rmsg'+(v.err?' err':''),title:v.err||''},v.err||'Loading run…'),again,stop); return; }
  const m=v.m, t0=Date.parse(m.startedAt);
  const ran=state.nodes.filter(n=>m.nodes.has(n.id)).length, done=state.nodes.filter(n=>{ const r=m.nodes.get(n.id); return r && (r.status==='ok'||r.status==='fail'||r.status==='skip'); }).length;
  const total=state.nodes.length, pct=m.ended ? 100 : total ? Math.min(99,Math.round(done/total*100)) : 0, last=m.ev[m.ev.length-1];
  const onCanvas=new Set(state.nodes.map(n=>n.id)), gone=[...m.nodes.keys()].filter(k=>!onCanvas.has(k)), link=wfLink();
  const warn=[m.workflowId && link && link.id && m.workflowId!==link.id ? `This run is of workflow ${m.workflowId}, the open workflow is linked to ${link.id}: the marks may not match.` : '',
    gone.length ? `Not on this canvas: ${gone.join(', ')}` : ''].filter(Boolean).join('\n');
  const live = m.ended ? rIcon('refresh','Read the run again (GET /workflow-runs/{runId})','',()=>runLoad())
    : v.live ? rIcon('pause',`Pause: stop reading the run every ${bePollTxt()} (Backend → Connection → Polling interval)`,'',()=>{ v.live=false; runSchedule(); runRenderBar(); })
    : rIcon('play','Continue: read the run now and every '+bePollTxt(),'rplay',()=>{ v.live=true; runLoad(); });
  const time=h('span',{class:'rtime',title:`${m.ev.length} events · ${ran}/${total} nodes ran`});
  const tick=()=>{ const t1=m.endedAt?Date.parse(m.endedAt):Date.now(); time.textContent=`${done}/${total} · ${runDur(t1-t0)}`; };
  tick(); if(!m.ended) runTick=setInterval(()=>{ if(!runBar.isConnected || runView!==v) return clearInterval(runTick); tick(); },1000);
  const prog=h('i',{class:'rprog '+runSc(m)}); prog.style.width=pct+'%';
  runBar.append(...[
    grip,
    h('span',{class:'runchip '+runSc(m),title:'Run '+(m.runId||v.runId)},m.status||(m.ended?'Ended':'Running')),
    live, again, stop,
    h('span',{class:'rsep'}),
    time,
    last ? h('a',{class:'rlast',href:'#',title:'Newest event — click to see this node\'s events',onclick:ev=>{ ev.preventDefault(); runSelect(last.node,true); }},
      h('b',{},runName(last.node)),' ',h('span',{class:'rtype'+(runEvKind(last.type,m.exec)==='fail'?' fail':runEvKind(last.type,m.exec)==='done'?' ok':'')},last.type)) : h('span',{class:'rmsg'},'No events yet'),
    warn ? h('span',{class:'rwarn',title:warn},'⚠') : null,
    v.kept ? h('span',{class:'rkept',title:`What ${v.kept} node(s) put out is kept for the nodes.<nodeId>. suggestions (docs/run-samples.md). Click to forget it.`,
      onclick:()=>{ runSamplesForget(v.wfLocal); v.kept=0; runRenderBar(); toast('Run data for suggestions forgotten','ok'); }},'⌁') : null,
    rIcon('list','Timeline: all events of the run, Error and Input / output',v.pop&&!v.sel?'on':'',()=>{ if(v.pop && !v.sel) return runPopClose(); v.sel=null; v.tab='timeline'; v.popAt=null; runPaint(); runRenderPop(true); }),
    prog].filter(Boolean));
}
/** ⟲ Run again: the same workflow, the inputs kept in Backend → Trigger, followed here */
async function runAgain(){
  const link=wfLink(); if(!link) return toast('This workflow is not on the backend yet (Backend → Save draft)','err');
  const inputs=be.inputs[lib.currentId] && typeof be.inputs[lib.currentId]==='object' ? be.inputs[lib.currentId] : beInputsFromStart();
  try{
    const d=await beCall('POST',`/workflows/${enc(link.id)}/trigger?wait=false`,{inputs, inputSchemaVersion:be.schemaVer||'1.0', initiatedBy:be.initiatedBy||'workflow-builder', ...(be.bypassCache?{bypassCache:true}:{})});
    const run=beIdOf(d,ID_KEYS.run); if(!run) return toast('Triggered, but the answer has no run id to follow','err');
    be.runId=run; beSave(); const at=runView&&runView.barAt; runOpen(run); if(at) runView.barAt=at; runRenderBar();
    toast('Run started again','ok');
  }catch(e){ toast('⚠ '+e.message,'err'); }
}
/** Where the popup opens: next to the node, inside the canvas */
function runPlacePop(){
  const v=runView, cr=canvas.getBoundingClientRect(), W=Math.min(480,cr.width-24), H=Math.min(460,cr.height-80);
  runPop.style.width=W+'px'; runPop.style.height=H+'px';
  if(v.popAt){ runPop.style.left=v.popAt.x+'px'; runPop.style.top=v.popAt.y+'px'; return; }
  let x=cr.width-W-12, y=cr.height-H-12;      // the whole run: bottom right, out of the way
  const el=v.sel && els.get(v.sel);
  if(el){ const r=el.getBoundingClientRect(); x=r.right-cr.left+16; if(x+W>cr.width-12) x=r.left-cr.left-W-16; y=r.top-cr.top-40; }
  x=Math.max(12,Math.min(x,cr.width-W-12)); y=Math.max(56,Math.min(y,cr.height-H-12));
  runPop.style.left=x+'px'; runPop.style.top=y+'px';
}
/** The popup: rebuilt only when what it shows changed (force: always) */
function runRenderPop(force){
  const v=runView; if(!v || !v.m) return;
  v.pop=true; const m=v.m, r=v.sel ? m.nodes.get(v.sel) : null;
  const list=v.sel ? (r ? r.events : []) : m.ev;
  const key=`${v.sel}|${v.tab}`, sig=`${key}|${list.length}|${m.status}|${m.ended}|${r?r.status:''}`;
  if(!force && runPop.dataset.sig===sig) return;
  const body0=runPop.querySelector('.runbody'), sameView=runPop.dataset.key===key && !force;
  /* the run went on and only new events came: add them at the end of the open list, keep the rest as it is */
  if(sameView && v.tab==='timeline' && body0 && body0.firstChild && body0.firstChild.addMore && runPop.dataset.n<=list.length){
    body0.firstChild.addMore(list); runPop.dataset.sig=sig; runPop.dataset.n=list.length; runPopHead(); return;
  }
  const st=sameView && body0 ? body0.scrollTop : 0;
  runPop.textContent=''; runPop.hidden=false; runPop.dataset.sig=sig; runPop.dataset.key=key; runPop.dataset.n=list.length;
  const head=h('div',{class:'pophead'}); runPop.append(head); runPopHead(head);
  const tabs=v.sel ? [['timeline','Timeline'],['node','Node'],['io','Input / output'],['error','Error']] : [['timeline','Timeline'],['io','Input / output'],['error','Error']];
  runPop.append(h('div',{class:'runtabs'},tabs.map(([k,t])=>h('button',{class:'btn sm'+(v.tab===k?' on':''),onclick:()=>{ v.tab=k; runRenderPop(true); }},t))));
  const body=h('div',{class:'runbody'}); runPop.append(body);
  if(v.tab==='timeline') body.append(runList(list,!v.sel));
  else if(v.tab==='node'){
    const n=byId(v.sel), stt=r?r.status:'none';
    body.append(h('table',{class:'runkv'},[
      ['Status',RUN_LBL[stt]], ['nodeId',v.sel], ['Type',n?`${TYPES[n.type].label} (${TYPES[n.type].nt})`:'not on this canvas'],
      ['Ran',r?`${r.runs}×`:'—'], ['Events',r?String(r.events.length):'0'], ['Failed events',r?String(r.fails):'0'],
      ['First event',r?runTime(r.events[0].atRaw):'—'], ['Last event',r?runTime(r.events[r.events.length-1].atRaw):'—'], ['Time',r?runDur(r.last-r.first):'—']
    ].map(([a,b])=>h('tr',{},h('th',{},a),h('td',{},b)))));
  }
  else if(v.tab==='io'){
    if(v.sel){
      const inv=r && [...r.events].reverse().find(e=>runEvKind(e.type,m.exec)==='start'), out=r && [...r.events].reverse().find(e=>runEvKind(e.type,m.exec)==='done');
      body.append(h('small',{class:'note'},'Input — payload of the last '+(m.exec?'executor.invoked':'start event')),inv?runJsonEl(inv.payload):h('div',{class:'note'},'—'),
        h('small',{class:'note'},'Output — payload of the last '+(m.exec?'executor.completed':'finished event')),out?runJsonEl(out.payload):h('div',{class:'note'},'—'));
    } else body.append(h('small',{class:'note'},'triggerInputJson'),runJsonEl(runPick(m.d,'triggerInputJson','TriggerInputJson','inputs')??null),
      h('small',{class:'note'},'outputJson'),runJsonEl(runPick(m.d,'outputJson','OutputJson','outputs')??null),
      h('small',{class:'note'},'Other fields'),runJsonEl(Object.fromEntries(Object.entries(m.d).filter(([k])=>!/^(nodeEvents|triggerInputJson|outputJson|errorJson)$/i.test(k)))));
  }
  else {
    const fails=r ? r.events.filter(e=>runEvKind(e.type,m.exec)==='fail') : [], err=runPick(m.d,'errorJson','ErrorJson','error');
    if(v.sel){ body.append(h('small',{class:'note'},'Failed events of this node')); body.append(fails.length?runList(fails,false):h('div',{class:'note'},'None.')); }
    body.append(h('small',{class:'note'},'errorJson of the run'), err==null?h('div',{class:'note'},'No errorJson.'):runJsonEl(err));
  }
  runPlacePop();
  body.scrollTop=st;
}
function runPopHead(head=runPop.querySelector('.pophead')){
  const v=runView, m=v.m, r=v.sel?m.nodes.get(v.sel):null, st=v.sel?(r?r.status:'none'):runSc(m);
  head.textContent='';
  head.append(h('span',{class:'runchip '+st},v.sel?RUN_LBL[st]:(m.status||(m.ended?'Ended':'Running'))),
    h('b',{},v.sel?runName(v.sel):'Whole run'),
    h('small',{},v.sel ? (r?` · ran ${r.runs}× · ${r.events.length} events`:' · not reached') : ` · ${m.ev.length} events`),
    h('span',{class:'sp'}), h('button',{class:'rbtn',title:'Close (Esc)',onclick:runPopClose},'×'));
  head.onpointerdown=ev=>{      // drag the popup by its head
    if(ev.target.closest('button')) return;
    const cr=canvas.getBoundingClientRect(), sx=ev.clientX, sy=ev.clientY, ox=runPop.offsetLeft, oy=runPop.offsetTop;
    const mv=e=>{ const x=Math.max(0,Math.min(ox+e.clientX-sx,cr.width-60)), y=Math.max(0,Math.min(oy+e.clientY-sy,cr.height-40)); runPop.style.left=x+'px'; runPop.style.top=y+'px'; runView.popAt={x,y}; };
    const up=()=>{ window.removeEventListener('pointermove',mv); window.removeEventListener('pointerup',up); };
    window.addEventListener('pointermove',mv); window.addEventListener('pointerup',up);
  };
}
function runPopClose(){ if(!runView) return; runView.pop=false; runView.sel=null; runPop.hidden=true; runPop.textContent=''; delete runPop.dataset.sig; delete runPop.dataset.key; runPaint(); runRenderBar(); }
function runRender(){ if(!runView) return; runRenderBar(); if(runView.pop) runRenderPop(false); }
/** Open the popup on one node's events; center the canvas on it when asked */
function runSelect(key,center){
  if(!runView || !runView.m) return;
  const n=byId(key);
  if(n && center){ const el=els.get(key), r=canvas.getBoundingClientRect(), k=state.view.k;
    state.view.x=r.width/2-(n.x+(el?el.offsetWidth:160)/2)*k-120; state.view.y=r.height*0.45-(n.y+(el?el.offsetHeight:60)/2)*k; applyView(); }
  const changed=runView.sel!==key; runView.sel=key; if(changed){ runView.tab='timeline'; runView.popAt=null; }
  runPaint(); runRenderPop(true); runRenderBar();
}
async function runLoad(){
  const v=runView; if(!v) return;
  clearTimeout(v.timer);
  try{ const d=await beCall('GET',`/workflow-runs/${enc(v.runId)}`); if(runView!==v) return; v.data=d; v.m=runModel(d); v.err=''; v.kept=runSamplesTake(v.m,v.wfLocal); }
  catch(e){ if(runView!==v) return; v.err='⚠ '+e.message.split('\n')[0]; if(!v.m){ runRender(); return; } toast('⚠ '+e.message,'err'); }
  runPaint(); runRender(); runSchedule();
}
function runSchedule(){ const v=runView; if(!v) return; clearTimeout(v.timer); if(v.live && v.m && !v.m.ended) v.timer=setTimeout(runLoad,bePollMs()); }
/** The interval was changed: use it from the next read on */
function runReschedule(){ if(runView && runView.timer){ runSchedule(); runRender(); } }
/** Open the preview for a run id (from the Backend dialog) */
function runOpen(runId,opts){
  runId=String(runId||'').trim(); if(!runId) return toast('Type a run id first, or Trigger','err');
  if(runView) clearTimeout(runView.timer);
  runPop.hidden=true; runPop.textContent=''; delete runPop.dataset.sig; delete runPop.dataset.key;
  runView={runId, wfLocal:lib.currentId, data:null, m:null, tab:'timeline', sel:null, pop:false, popAt:null, barAt:runView?runView.barAt:null, live:true, timer:null, open:new Set(), err:''};
  closeBe(); setTab('workflow'); runRender(); runLoad();
}
function runClose(){ clearInterval(runTick); if(runView) clearTimeout(runView.timer); runView=null; runBar.hidden=runPop.hidden=true; runBar.textContent=runPop.textContent=''; delete runPop.dataset.sig; delete runPop.dataset.key; runPaint(); }
layer.addEventListener('click',ev=>{ if(!runView) return; const el=ev.target.closest('.node'); if(el && el.dataset.id) runSelect(el.dataset.id,false); });
window.addEventListener('keydown',ev=>{ if(ev.key==='Escape' && runView && runView.pop && beDlg.hidden && $('#exp').hidden && !(ev.target.closest && ev.target.closest('input,textarea,select,[contenteditable]'))) runPopClose(); });
