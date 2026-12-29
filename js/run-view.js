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
  if(!runView || !runView.m) return;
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
}
const _renderEdgesRun=renderEdges;
renderEdges=function(...a){ const r=_renderEdgesRun.apply(this,a); if(runView) runPaint(); return r; };      // edges are drawn again often: keep the marks

/* --- the panel --- */
const runBox=h('div',{id:'runPanel'}); runBox.hidden=true; $('#canvas').append(runBox);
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
  const row=h('details',{class:'runev'},sum);
  const fill=()=>{ if(row.dataset.filled) return; row.dataset.filled='1';
    const pre=runJsonEl(e.payload);
    row.append(pre,h('div',{class:'bebar'},h('button',{class:'btn sm',onclick:async()=>{ if(await copyText(pre.textContent)) toast('✓ Payload copied','ok'); }},'Copy payload')));
  };
  row.addEventListener('toggle',()=>{ if(row.open){ fill(); runView.open.add(e.i); } else runView.open.delete(e.i); });
  if(runView.open.has(e.i)){ row.open=true; fill(); }
  return row;
}
const RUN_PAGE=300;
function runList(list,withNode){
  const box=h('div',{class:'runlist'}); let shown=0;
  const more=()=>{ const part=list.slice(shown,shown+RUN_PAGE); shown+=part.length; box.querySelector('.runmore')?.remove();
    box.append(...part.map(e=>runEventRow(e,withNode)));
    if(shown<list.length) box.append(h('button',{class:'btn sm runmore',onclick:more},`Show ${Math.min(RUN_PAGE,list.length-shown)} more of ${list.length-shown}`)); };
  if(!list.length) box.append(h('div',{class:'note'},'No events.')); else more();
  return box;
}
function runRender(){
  if(!runView) return; const v=runView, m=v.m, st=runBox.scrollTop;
  runBox.textContent=''; runBox.hidden=false;
  if(!m){ runBox.append(h('div',{class:'runhead'},h('b',{},'Run'),h('span',{class:'sp'}),h('button',{class:'btn sm',onclick:runClose},'×')),h('pre',{class:'beout'+(v.err?' err':'')},v.err||'Loading…')); return; }
  const t0=Date.parse(m.startedAt), t1=m.endedAt?Date.parse(m.endedAt):Date.now();
  const onCanvas=new Set(state.nodes.map(n=>n.id)), gone=[...m.nodes.keys()].filter(k=>!onCanvas.has(k));
  const ran=state.nodes.filter(n=>m.nodes.has(n.id)).length;
  const sc=m.failedRun?'fail':m.ended?'ok':'running';
  const live=h('input',{type:'checkbox',checked:v.live}); live.onchange=()=>{ v.live=live.checked; runSchedule(); };
  const link=wfLink();
  runBox.append(...[
    h('div',{class:'runhead'},
      h('span',{class:'runchip '+sc},m.status||(m.ended?'Ended':'Running')),
      h('b',{},'Run '),h('code',{title:m.runId||v.runId},(m.runId||v.runId).slice(0,13)+'…'),
      h('small',{},` · ${runDur(t1-t0)} · ${m.ev.length} events · ${ran}/${state.nodes.length} nodes ran`),
      h('span',{class:'sp'}),
      m.ended ? null : h('label',{class:'chk',title:`Read the run again every ${bePollTxt()} until it ends (Backend → Connection → Polling interval)`},live,` Live · ${bePollTxt()}`),
      h('button',{class:'btn sm',title:'GET /workflow-runs/{runId}',onclick:()=>runLoad()},'Refresh'),
      h('button',{class:'btn sm',title:'Close the run preview (Esc)',onclick:runClose},'×')),
    m.workflowId && link && link.id && m.workflowId!==link.id ? h('div',{class:'note warn'},`⚠ This run is of workflow ${m.workflowId}, the open workflow is linked to ${link.id}: the marks may not match.`) : null,
    v.kept ? h('div',{class:'note'},`What ${v.kept} node${v.kept>1?'s':''} put out is kept for the nodes.<nodeId>. suggestions (docs/run-samples.md). `,
      h('a',{href:'#',title:'Forget the outputs kept from runs of this workflow',onclick:ev=>{ ev.preventDefault(); runSamplesForget(v.wfLocal); v.kept=0; runRender(); toast('Run data for suggestions forgotten','ok'); }},'Forget')) : null,
    gone.length ? h('div',{class:'note warn'},`⚠ Not on this canvas: ${gone.slice(0,6).join(', ')}${gone.length>6?` +${gone.length-6}`:''}`) : null,
    h('div',{class:'runtabs'},
      ...[['timeline','Timeline'],['node',v.sel?`Node: ${runName(v.sel)}`:'Node'],['error','Error'],['io','Input / output']].map(([k,t])=>
        h('button',{class:'btn sm'+(v.tab===k?' on':''),onclick:()=>{ v.tab=k; runRender(); }},t)))].filter(Boolean));      // Element.append writes null as text
  const body=h('div',{class:'runbody'}); runBox.append(body);
  if(v.tab==='timeline') body.append(runList(m.ev,true));
  else if(v.tab==='node'){
    if(!v.sel) body.append(h('div',{class:'note'},'Click a node on the canvas to see its events.'));
    else {
      const r=m.nodes.get(v.sel), st=r?r.status:'none';
      body.append(h('div',{class:'runnode'},h('span',{class:'runchip '+st},RUN_LBL[st]),h('b',{},runName(v.sel)),h('code',{},' '+v.sel),
        r ? h('small',{},` · ran ${r.runs}× · ${r.events.length} events · ${runTime(r.events[0].atRaw)} → ${runTime(r.events[r.events.length-1].atRaw)} (${runDur(r.last-r.first)})`+(r.fails?` · ${r.fails} failed`:'')) : h('small',{},' · the run did not reach this node')));
      if(r) body.append(runList(r.events,false));
    }
  }
  else if(v.tab==='error'){ const e=runPick(m.d,'errorJson','ErrorJson','error'); body.append(e==null?h('div',{class:'note'},'No errorJson.'):runJsonEl(e)); }
  else body.append(h('small',{class:'note'},'triggerInputJson'),runJsonEl(runPick(m.d,'triggerInputJson','TriggerInputJson','inputs')??null),
    h('small',{class:'note'},'outputJson'),runJsonEl(runPick(m.d,'outputJson','OutputJson','outputs')??null),
    h('small',{class:'note'},'Other fields'),runJsonEl(Object.fromEntries(Object.entries(m.d).filter(([k])=>!/^(nodeEvents|triggerInputJson|outputJson|errorJson)$/i.test(k)))));
  runBox.scrollTop=st;
}
/** Show one node's events; center the canvas on it when asked */
function runSelect(key,center){
  if(!runView) return; runView.sel=key; runView.tab='node'; runPaint(); runRender();
  const n=byId(key);
  if(n && center){ const el=els.get(key), r=canvas.getBoundingClientRect(), k=state.view.k;
    state.view.x=r.width/2-(n.x+(el?el.offsetWidth:160)/2)*k; state.view.y=r.height*0.3-(n.y+(el?el.offsetHeight:60)/2)*k; applyView(); }
}
async function runLoad(){
  const v=runView; if(!v) return;
  clearTimeout(v.timer);
  try{ const d=await beCall('GET',`/workflow-runs/${enc(v.runId)}`); if(runView!==v) return; v.data=d; v.m=runModel(d); v.err=''; v.kept=runSamplesTake(v.m,v.wfLocal); }
  catch(e){ if(runView!==v) return; v.err='⚠ '+e.message; if(!v.m){ runRender(); return; } toast(v.err,'err'); }
  runPaint(); runRender(); runSchedule();
}
function runSchedule(){ const v=runView; if(!v) return; clearTimeout(v.timer); if(v.live && v.m && !v.m.ended) v.timer=setTimeout(runLoad,bePollMs()); }
/** The interval was changed: use it from the next read on */
function runReschedule(){ if(runView && runView.timer){ runSchedule(); runRender(); } }
/** Open the preview for a run id (from the Backend dialog) */
function runOpen(runId){
  runId=String(runId||'').trim(); if(!runId) return toast('Type a run id first, or Trigger','err');
  if(runView) clearTimeout(runView.timer);
  runView={runId, wfLocal:lib.currentId, data:null, m:null, tab:'timeline', sel:null, live:true, timer:null, open:new Set(), err:''};
  closeBe(); setTab('workflow'); runRender(); runLoad();
}
function runClose(){ if(runView) clearTimeout(runView.timer); runView=null; runBox.hidden=true; runBox.textContent=''; runPaint(); }
layer.addEventListener('click',ev=>{ if(!runView) return; const el=ev.target.closest('.node'); if(el && el.dataset.id) runSelect(el.dataset.id,false); });
