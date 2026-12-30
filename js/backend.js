/* ===================== Backend: call the agent and workflow API from the page (docs/backend-api.md) =====================
   The Backend dialog (top bar) creates / saves / reviews / publishes / triggers the open workflow, shows runs and their
   events, and lists the workflows on the backend. The Agents tab gets a Backend section to create, update and publish
   the selected agent. Kept in this browser (localStorage, key BE_KEY): the base URL, which backend id belongs to which
   local workflow / agent, the trigger inputs and the last run id. Nothing else is stored and no key or token is sent. */
const BE_KEY='wf-backend-v1';
let be={baseUrl:'http://localhost:5100', initiatedBy:'workflow-builder', schemaVer:'1.0', pollSec:2, trMode:'follow', bypassCache:false, trCanvas:true, runId:'', wf:{}, ag:{}, inputs:{}};
try{ const o=JSON.parse(localStorage.getItem(BE_KEY)); if(o && typeof o==='object') be={...be, ...o, wf:o.wf||{}, ag:o.ag||{}, inputs:o.inputs||{}}; }catch(e){}
const beSave=()=>{ try{ localStorage.setItem(BE_KEY,JSON.stringify(be)); }catch(e){} };
/** How often a run is read again while it runs (Show on canvas, Trigger without events), in ms. Setting: Connection → Polling interval */
const BE_POLL_MIN=0.5, BE_POLL_MAX=300;
const bePollMs=()=>{ const v=Number(be.pollSec); return Math.round((Number.isFinite(v) ? Math.min(BE_POLL_MAX,Math.max(BE_POLL_MIN,v)) : 2)*1000); };
const bePollTxt=()=>`${+(bePollMs()/1000).toFixed(1)} s`;
const beBase=()=>String(be.baseUrl||'').trim().replace(/\/+$/,'');
const beLog=[];      // the last calls, newest first (shown in the Calls section)
const enc=encodeURIComponent;

/** Why a call never got an answer: the backend is down, the address is wrong, or the browser blocked it (CORS) */
function beNetMsg(){
  const o=location.protocol==='file:' || location.origin==='null' ? 'pages opened from disk (Origin: null)' : location.origin;
  return `Could not reach ${beBase()||'(no base URL)'}.\nCheck that the backend is running and the base URL is right. If it is running, the browser blocked the call: the backend has to allow CORS for ${o} (docs/backend-api.md).`;
}
/** A short reason from an error body: ASP.NET ProblemDetails (title, detail, errors), { message }, or the text itself */
function beDetail(d){
  if(d==null || d==='') return '';
  if(typeof d==='string') return d;      // the whole answer: nothing is cut
  const errs=d.errors && typeof d.errors==='object' ? Object.entries(d.errors).map(([k,v])=>`${k}: ${[].concat(v).join(', ')}`).join('\n') : '';
  const head=[d.title, d.detail, d.message||d.error, errs].filter(x=>x && typeof x==='string').join('\n');
  return (head ? head+'\n\n' : '')+JSON.stringify(d,null,2);
}
/** One API call. JSON in and out. Throws an Error with a readable message. opts.stream: return the Response (for SSE) */
async function beCall(method,path,body,opts={}){
  if(!/^https?:\/\//i.test(beBase())) throw new Error('Set the backend base URL first (http://… or https://…)');
  const url=beBase()+path, t0=performance.now();
  const entry={method, url, body, at:Date.now(), accept:opts.accept||'application/json'};
  beLog.unshift(entry); if(beLog.length>30) beLog.pop();
  let res;
  try{
    res=await fetch(url,{method, signal:opts.signal,
      headers:{Accept:entry.accept, ...(body!==undefined ? {'Content-Type':'application/json'} : {})},
      body:body!==undefined ? JSON.stringify(body) : undefined});
  }catch(e){
    if(e.name==='AbortError') throw e;
    entry.status=0; entry.error=beNetMsg(); beRenderLog(); throw new Error(entry.error);
  }
  entry.status=res.status; entry.ms=Math.round(performance.now()-t0);
  if(opts.stream && res.ok){ entry.response='(event stream)'; beRenderLog(); return res; }
  const text=await res.text(); let data=text;
  try{ data=text ? JSON.parse(text) : null; }catch(e){}
  entry.response=data; beRenderLog();
  if(!res.ok){ const d=beDetail(data); entry.error=`${res.status} ${res.statusText}`; throw new Error(`${method} ${path} → ${res.status} ${res.statusText}`+(d?`\n${d}`:'')); }
  return data;
}
/** The id in a create / trigger answer. The answer's shape is not known yet, so look in the usual places */
function beIdOf(d,keys){
  if(typeof d==='string' && /^[\w-]{8,}$/.test(d.trim())) return d.trim();
  if(!d || typeof d!=='object') return '';
  for(const src of [d, d.data, d.result, d.value, d.run, d.workflow, d.agent]) if(src && typeof src==='object')
    for(const k of keys) if(src[k]!=null && String(src[k]).trim()) return String(src[k]).trim();
  return '';
}
const ID_KEYS={wf:['workflowId','id','Id','WorkflowId'], ag:['agentId','id','Id','AgentId'], run:['runId','workflowRunId','RunId','WorkflowRunId','id','Id']};
const bePretty=d=>d==null||d==='' ? '(empty answer)' : typeof d==='string' ? d : JSON.stringify(d,null,2);
/* --- reading runs and their events: the one place for their shapes (not shown in the curl file, see docs/backend-api.md) --- */
const beStatusOf=d=>{ if(!d || typeof d!=='object') return ''; for(const src of [d, d.data, d.result, d.run]) if(src && typeof src==='object'){ const v=src.runStatus??src.RunStatus??src.status??src.Status??src.state; if(v!=null) return String(v); } return ''; };
const beTerminal=st=>/^(succeeded|success|completed|complete|done|finished|failed|failure|faulted|error|errored|cancel+ed|canceled|aborted|timed ?out|timeout|terminated|rejected)$/i.test(String(st||'').trim());
const beFailed=st=>/fail|fault|error|cancel|abort|timeout|timed|terminat|reject/i.test(String(st||''));
/** What one event says: node = its nodeId, done = that node finished (or was skipped), runEnd = the whole run ended */
function beEventKind(ev){
  let d=null; try{ d=JSON.parse(ev.data); }catch(e){}
  const o=d && typeof d==='object' ? d : {};
  const name=String(o.eventType || o.EventType || ev.event || o.type || o.event || o.kind || o.name || '').toLowerCase();      // GET run's nodeEvents: { nodeKey, eventType, eventPayloadJson, createdAt }
  const node=o.nodeKey ?? o.NodeKey ?? o.nodeId ?? o.NodeId ?? o.node?.nodeId ?? o.node?.id ?? o.data?.nodeId ?? null;
  const st=String(o.status ?? o.Status ?? o.state ?? o.data?.status ?? '').toLowerCase();
  const end=/complet|succe|finish|done|ended|skip|fail|error|fault/.test(name) || beTerminal(st);
  const hit=/cache.?hit/.test(name) || o.cacheHit===true || o.data?.cacheHit===true || o.cache?.hit===true;      // docs/node-agent-cache.md
  if(node!=null && /^executor\./.test(name)) return {node:String(node), done:EX_DONE.test(name)||EX_FAIL.test(name)||EX_SKIP.test(name)||(hit&&!EX_START.test(name)), hit};      // executor-level: only executor.completed (or failed / skipped) ends a node
  if(node!=null && /^[a-z]+\.[a-z]/.test(name)) return {node:String(node), done:false, hit};      // a sub-event (http.response, …) never ends a node
  if(node!=null && !/^(run|workflow)/.test(name)) return {node:String(node), done:(end||hit) && !/start|begin|running|progress/.test(name), hit};
  if(/run|workflow/.test(name) && end) return {runEnd:true, status:o.status||o.Status||o.state||'', failed:/fail|error|fault|cancel/.test(name+' '+st)};
  return {};
}
/** Nodes the run can finish: those Save draft sends (switched-off branches left out) */
const beNodeCount=()=>{ try{ return buildDefinition().workflowDefinition.nodes.length; }catch(e){ return state.nodes.length; } };

/* --- the request bodies: the one place where the app's format is mapped to the backend's --- */
/** PUT /workflows/{id}: { workflowDefinition } as Export builds it, with {{$key}} filled in from the picked environment (the backend cannot fill them) */
function beWorkflowBody(){
  const data=buildDefinition(), r=resolveEnv(data.workflowDefinition,curEnv());
  return {body:{workflowDefinition:r.value}, missing:[...r.missing]};
}
/** The agent's draft in the backend's camelCase shape (the Agents tab keeps PascalCase) */
function beAgentDraft(rec){
  const j=agentToJson(rec), m=j.Model, num=v=>v==null ? undefined : v;
  const model={provider:m.Provider, key:m.Key};
  if(num(m.Temperature)!==undefined) model.temperature=m.Temperature;
  if(num(m.MaxTokens)!==undefined) model.maxTokens=m.MaxTokens;
  return {
    version:j.Version,
    identity:{schemaName:j.Identity.SchemaName, displayName:j.Identity.DisplayName, description:j.Identity.Description, tags:j.Identity.Tags},
    agentType:j.AgentType,
    instructions:{systemPrompt:j.Instructions.SystemPrompt, responseStyle:j.Instructions.ResponseStyle, guardrails:j.Instructions.Guardrails},
    ...(j.OutputSchema ? {outputSchema:j.OutputSchema} : {}),      // not in the sample curl: sent only when the agent has one
    model,
    channels:j.Channels, skills:j.Skills,
    tools:j.Tools.map(t=>({toolRegistryId:t.ToolRegistryId, bindingMode:t.BindingMode, displayName:t.DisplayName})),
    knowledge:j.Knowledge, connectedAgents:j.ConnectedAgents,
    memory:{enabled:j.Memory.Enabled, retentionPolicy:j.Memory.RetentionPolicy},
    harness:j.Harness,
  };
}
const beAgentCreateBody=rec=>{ const d=beAgentDraft(rec); return {schemaName:d.identity.schemaName, displayName:d.identity.displayName, description:d.identity.description, draft:d}; };
/** Trigger inputs to start with: the Start node's input fields with an empty value of their type */
function beInputsFromStart(){
  const st=state.nodes.find(n=>n.type==='start'); const f=(st && st.meta.inputSchema && st.meta.inputSchema.fields)||[];
  const empty={string:'', number:0, integer:0, boolean:false, array:[], object:{}};
  return Object.fromEntries(f.filter(x=>String(x.name||'').trim()).map(x=>[x.name, x.name in (be.inputs[lib.currentId]||{}) ? be.inputs[lib.currentId][x.name] : (empty[x.type] ?? '')]));
}

/* --- the Backend dialog --- */
const beDlg=h('div',{id:'be',hidden:true});
const beEls={};
/** A result box: the whole text, scrollable and resizable, with Copy */
const beOut=(cls)=>{
  const pre=h('pre',{class:'betext'}), cp=h('button',{class:'btn sm becopy',title:'Copy the whole result',onclick:async()=>{ if(await copyText(pre.textContent)) toast('✓ Copied','ok'); }},'Copy');
  const e=h('div',{class:'beout'+(cls?' '+cls:'')},cp,pre); e.hidden=true; return e;
};
const beSay=(el,text,kind)=>{ el.hidden=!text; (el.querySelector('.betext')||el).textContent=text||''; el.className='beout'+(kind?' '+kind:''); };
/** Run an action from a button: busy state, result or error in the given box */
async function beRun(btn,out,fn){
  if(btn) btn.disabled=true; beSay(out,'…','');
  try{ const r=await fn(); if(r!==undefined) beSay(out,r,'ok'); }
  catch(e){ if(e.name!=='AbortError') beSay(out,'⚠ '+e.message,'err'); }
  finally{ if(btn) btn.disabled=false; }
}
const wfLink=()=>be.wf[lib.currentId]||null;
function setWfLink(id){
  id=String(id||'').trim();
  if(id) be.wf[lib.currentId]={id, at:Date.now()}; else delete be.wf[lib.currentId];
  beSave(); if(beEls.wfId) beEls.wfId.value=id; beWfPaint();
}

function buildBeDialog(){
  const E=beEls;
  E.base=h('input',{type:'url',spellcheck:'false',placeholder:'http://localhost:5100',value:be.baseUrl});
  E.base.addEventListener('change',()=>{ be.baseUrl=E.base.value.trim(); beSave(); });
  E.conn=beOut();
  E.poll=h('input',{type:'number',min:String(BE_POLL_MIN),max:String(BE_POLL_MAX),step:'0.5',value:String(be.pollSec??2)});
  E.poll.addEventListener('change',()=>{ const v=Number(E.poll.value); be.pollSec=Number.isFinite(v)&&v>0 ? Math.min(BE_POLL_MAX,Math.max(BE_POLL_MIN,v)) : 2; E.poll.value=String(be.pollSec); beSave(); if(typeof runReschedule==='function') runReschedule(); });
  const test=h('button',{class:'btn'},'Test');
  test.onclick=()=>beRun(test,E.conn,async()=>{ const d=await beCall('GET','/workflows'); const n=beList(d).length; return `✓ Connected · ${n} workflow(s) on the backend`; });

  /* this workflow */
  E.wfName=h('b'); E.wfId=h('input',{type:'text',spellcheck:'false',placeholder:'not on the backend yet — Save draft creates it'});
  E.wfId.addEventListener('change',()=>setWfLink(E.wfId.value));
  E.schema=h('input',{type:'text',spellcheck:'false'}); E.disp=h('input',{type:'text',spellcheck:'false'});
  E.wfOut=beOut(); E.wfState=h('div',{class:'bestate'});
  const bSave=h('button',{class:'btn primary',title:'Not linked yet: POST /workflows, then PUT the definition. Linked: PUT /workflows/{id}'},'Save draft');
  const bRev=h('button',{class:'btn',title:'POST /workflows/{id}/review'},'Review');
  const bPub=h('button',{class:'btn',title:'POST /workflows/{id}/publish'},'Publish');
  const bBody=h('button',{class:'btn',title:'See the JSON that Save draft sends'},'Show body');
  const bUnlink=h('button',{class:'btn',title:'Forget the backend id of this workflow (nothing is deleted on the backend)'},'Unlink');
  const needId=()=>{ const l=wfLink(); if(!l) throw new Error('This workflow is not on the backend yet. Click Save draft first, or paste its id.'); return l.id; };
  E.bSave=bSave; E.bPub=bPub;
  bSave.onclick=()=>beRun(bSave,E.wfOut,async()=>{
    let {body,missing}=beWorkflowBody(), lines=[];
    let id=wfLink()?.id;
    if(!id){
      const schemaName=E.schema.value.trim()||fileSlug(), displayName=E.disp.value.trim()||curItem()?.name||schemaName;
      const c=await beCall('POST','/workflows',{schemaName, displayName});
      id=beIdOf(c,ID_KEYS.wf);
      if(!id) throw new Error('Created, but the answer has no id I can read:\n'+bePretty(c)+'\nPaste the id into "Backend id" and click Save draft again.');
      setWfLink(id); beRevRead(wfLink(),c); lines.push(`✓ Created ${schemaName} · id ${id}`);
      if(c!=null && c!=='') lines.push('POST /workflows answered:\n'+bePretty(c));
    }
    const sent=(()=>{ const x={...body.workflowDefinition}; delete x.viewport; return beHash(JSON.stringify(x)); })();
    const pa=await beCall('PUT',`/workflows/${enc(id)}`,body);
    { const L=wfLink(); if(L){ L.sentHash=sent; L.savedAt=Date.now(); beRevRead(L,pa); beSave(); beWfPaint(); } }
    const d=body.workflowDefinition, bad=allIssues().filter(i=>!nodeOff(i.n)).length;
    lines.push(`✓ Draft saved · ${d.nodes.length} nodes, ${d.edges.length} edges`);
    if(missing.length) lines.push(`⚠ Sent as text, not filled: ${missing.map(k=>`{{$${k}}}`).join(', ')}`);
    if(bad) lines.push(`⚠ ${bad} validation problem(s) — click Validate to see them`);
    if(pa!=null && pa!=='') lines.push('PUT answered:\n'+bePretty(pa));
    return lines.join('\n');
  });
  bRev.onclick=()=>beRun(bRev,E.wfOut,async()=>{ const id=needId(); const d=await beCall('POST',`/workflows/${enc(id)}/review`); const L=wfLink(); if(L){ beRevRead(L,d); beSave(); beWfPaint(); } return '✓ Review answered:\n'+bePretty(d); });
  bPub.onclick=()=>beRun(bPub,E.wfOut,async()=>{
    const id=needId(), st=beWfState(); const d=await beCall('POST',`/workflows/${enc(id)}/publish`);
    const L=wfLink(); if(L){ if(L.sentHash) L.pubHash=L.sentHash; L.pubAt=Date.now(); beRevRead(L,d); beSave(); beWfPaint(); }
    return '✓ Publish answered:\n'+bePretty(d)+(st && st.dirty ? '\n⚠ The canvas has changes that were not saved: they are not in what was published. Save draft, then Publish again.' : '');
  });
  bBody.onclick=()=>{ try{ const {body}=beWorkflowBody(); const id=wfLink()?.id; showExp(`Body of PUT /workflows/${id||'{id}'}`,JSON.stringify(body,null,2),'Sent by Save draft. {{$…}} are filled in from the environment picked in the top bar.','workflow-draft'); }catch(e){ beSay(E.wfOut,'⚠ '+e.message,'err'); } };
  bUnlink.onclick=()=>{ setWfLink(''); beSay(E.wfOut,'Unlinked. The workflow on the backend is still there.',''); };

  /* trigger */
  E.inputs=h('textarea',{spellcheck:'false',rows:6,placeholder:'{ "policynumber": "U800736558" }'});
  E.inputs.addEventListener('change',()=>{ try{ be.inputs[lib.currentId]=JSON.parse(E.inputs.value||'{}'); beSave(); E.inputs.classList.remove('invalid'); }catch(e){ E.inputs.classList.add('invalid'); } });
  E.by=h('input',{type:'text',value:be.initiatedBy,spellcheck:'false'}); E.by.addEventListener('change',()=>{ be.initiatedBy=E.by.value.trim(); beSave(); });
  E.ver=h('input',{type:'text',value:be.schemaVer,spellcheck:'false'}); E.ver.addEventListener('change',()=>{ be.schemaVer=E.ver.value.trim(); beSave(); });
  E.mode=h('select',{},h('option',{value:'follow'},'Show progress — wait=false, then follow the run events'),h('option',{value:'wait'},'Wait for the answer — wait=true (no progress, only seconds)'));
  E.mode.value=be.trMode==='wait' ? 'wait' : 'follow'; E.mode.addEventListener('change',()=>{ be.trMode=E.mode.value; beSave(); });
  E.trCanvas=h('input',{type:'checkbox',checked:be.trCanvas!==false}); E.trCanvas.addEventListener('change',()=>{ be.trCanvas=E.trCanvas.checked; beSave(); });
  E.bypass=h('input',{type:'checkbox',checked:!!be.bypassCache}); E.bypass.addEventListener('change',()=>{ be.bypassCache=E.bypass.checked; beSave(); });
  E.trOut=beOut();
  const bFill=h('button',{class:'btn',title:'One key per input field of the Start node'},'Fill from Start');
  bFill.onclick=()=>{ E.inputs.value=JSON.stringify(beInputsFromStart(),null,2); E.inputs.classList.remove('invalid'); };
  const bTrig=h('button',{class:'btn primary',title:'POST /workflows/{id}/trigger?wait=…'},'Trigger');
  /* While Trigger runs: seconds since the click and a red bar.
     Show progress: wait=false, then the run's events say which nodes finished, and the bar fills left to right
     (nodes finished / nodes in the workflow). Without readable node events the bar just moves (no %), and the page
     asks GET /workflow-runs/{runId} every polling interval (bePollMs) until the run ends. Wait for the answer: wait=true, moving bar + seconds. */
  E.trFill=h('i'); E.trTime=h('span',{class:'betime'});
  E.trBusy=h('div',{class:'bebusy'},h('div',{class:'betrack'},E.trFill),E.trTime); E.trBusy.hidden=true;
  let trTimer=null, trStop=null, trT0=0, trTxt='';
  const trTick=()=>{ E.trTime.textContent=`${trTxt}${trTxt?' · ':''}${((performance.now()-trT0)/1000).toFixed(1)} s`; };
  const trSet=(txt,pct)=>{ trTxt=txt; E.trBusy.classList.toggle('on',pct==null); E.trBusy.classList.toggle('prog',pct!=null);
    E.trFill.style.width=pct==null ? '' : Math.max(2,pct)+'%'; trTick(); };
  const trStart=()=>{ trT0=performance.now(); E.trBusy.hidden=false; E.trBusy.className='bebusy'; clearInterval(trTimer); trSet('Starting',null); trTimer=setInterval(trTick,100); };
  const trEnd=(good,txt)=>{ clearInterval(trTimer); trTimer=null; E.trBusy.className='bebusy prog '+(good?'done':'fail'); E.trFill.style.width='100%'; trTxt=txt||(good?'Finished':'Failed'); trTick(); };
  const trBtn=stop=>{ bTrig.textContent=stop?'Stop':'Trigger'; };
  const abortErr=()=>Object.assign(new Error('stopped'),{name:'AbortError'});
  bTrig.onclick=async()=>{
    if(trStop){ trStop(); return; }      // a second click while it runs = Stop watching (the run on the backend goes on)
    let id, inputs;
    try{
      id=needId();
      try{ inputs=JSON.parse(E.inputs.value.trim()||'{}'); }catch(e){ throw new Error('Inputs is not valid JSON: '+e.message); }
      if(!inputs || typeof inputs!=='object' || Array.isArray(inputs)) throw new Error('Inputs must be a JSON object { … }');
    }catch(e){ return beSay(E.trOut,'⚠ '+e.message,'err'); }
    be.inputs[lib.currentId]=inputs; beSave();
    const follow=E.mode.value!=='wait', ac=new AbortController(); let stopped=false;
    trStop=()=>{ stopped=true; ac.abort(); beStopEvents(); };
    trBtn(true); beSay(E.trOut,'',''); trStart();
    const total=beNodeCount();
    try{
      const d=await beCall('POST',`/workflows/${enc(id)}/trigger?wait=${!follow}`,{inputs, inputSchemaVersion:E.ver.value.trim()||'1.0', initiatedBy:E.by.value.trim()||'workflow-builder', ...(E.bypass.checked?{bypassCache:true}:{})},{signal:ac.signal});
      const run=beIdOf(d,ID_KEYS.run), st0=beStatusOf(d);
      if(run){ be.runId=run; beSave(); E.run.value=run; }
      if(!follow || beTerminal(st0)){
        trEnd(!beFailed(st0), st0||'Finished');
        return beSay(E.trOut,(run?`${beFailed(st0)?'⚠':'✓'} Run ${run}\n`:'✓ Triggered (no run id found in the answer)\n')+bePretty(d),beFailed(st0)?'err':'ok');
      }
      if(!run){ trEnd(false,'No run id'); return beSay(E.trOut,'⚠ Triggered, but the answer has no run id, so the progress cannot be followed.\n'+bePretty(d),'err'); }
      if(E.trCanvas.checked){      // follow it on the canvas: the small run bar takes over (js/run-view.js)
        trEnd(true,'Following on the canvas'); beSay(E.trOut,`✓ Run ${run} started — followed on the canvas.`,'ok');
        runOpen(run,{t0:trT0}); return;
      }
      beSay(E.trOut,`Run ${run} started.`,'');
      /* follow the events */
      const done=new Set(), hits=new Set(); let runEnd=null, counted=0;
      const hitTxt=()=>hits.size?` · ${hits.size} from cache`:'';
      const show=()=>{
        if(!total || !counted) return trSet(counted?'Running':'Running · waiting for node events',null);
        const pct=Math.min(99,Math.round(done.size/total*100)); trSet(`${done.size}/${total} nodes · ${pct}%`+hitTxt(),pct);
      };
      show();
      const how=await beWatchEvents(run, ev=>{ const k=beEventKind(ev); if(k.node && k.done){ counted++; done.add(k.node); } if(k.node && k.hit) hits.add(k.node); if(k.runEnd) runEnd=k; if(!runEnd) show(); });
      if(stopped) throw abortErr();
      /* the final state comes from the run itself; when the events did not show the end, ask every polling interval until it ends */
      let fin=null;
      for(let i=0;; i++){
        try{ fin=await beCall('GET',`/workflow-runs/${enc(run)}`,undefined,{signal:ac.signal}); }
        catch(e){ if(e.name==='AbortError' || !runEnd) throw e; fin=null; break; }      // the events already said it ended
        const rm=fin && runModel(fin);      // the run's nodeEvents also tell which nodes finished
        if(rm) runSamplesTake(rm);      // what the nodes put out, for the nodes. suggestions (js/run-samples.js)
        if(rm && rm.nodes.size){ for(const [k,r] of rm.nodes) if(r.status==='ok'||r.status==='fail'||r.status==='skip'){ if(!done.has(k)) counted++; done.add(k); } if(runView && runView.runId===run){ runView.data=fin; runView.m=rm; runPaint(); runRender(); } }
        if(beTerminal(beStatusOf(fin)) || runEnd) break;
        if(counted && total){ const pct=Math.min(99,Math.round(done.size/total*100)); trSet(`${done.size}/${total} nodes · ${pct}%`,pct); }
        else if(i===0) trSet('Running · no progress from the events',null);
        await new Promise((r,j)=>{ const t=setTimeout(r,bePollMs()); ac.signal.addEventListener('abort',()=>{ clearTimeout(t); j(abortErr()); },{once:true}); });
      }
      const st=beTerminal(beStatusOf(fin)) ? beStatusOf(fin) : (runEnd?.status||beStatusOf(fin)||''), bad=beFailed(st)||!!runEnd?.failed;
      trEnd(!bad, (st||'Finished')+(total&&counted?` · ${done.size}/${total} nodes`:'')+hitTxt());
      beSay(E.trOut,`${bad?'⚠':'✓'} Run ${run}${st?' · '+st:''}\n`+bePretty(fin),bad?'err':'ok');
    }catch(e){
      if(e.name==='AbortError'){ trEnd(false,'Stopped watching'); beSay(E.trOut,'Stopped watching. The run on the backend is not cancelled.',''); }
      else { trEnd(false,'Failed'); beSay(E.trOut,'⚠ '+e.message,'err'); }
    }finally{ trStop=null; trBtn(false); }
  };

  /* run */
  E.run=h('input',{type:'text',spellcheck:'false',placeholder:'run id — filled in after Trigger',value:be.runId});
  E.run.addEventListener('change',()=>{ be.runId=E.run.value.trim(); beSave(); });
  E.runOut=beOut(); E.evList=h('div',{class:'beevents'}); E.evList.hidden=true;
  const needRun=()=>{ const r=E.run.value.trim(); if(!r) throw new Error('Type a run id, or Trigger first'); be.runId=r; beSave(); return r; };
  const bGet=h('button',{class:'btn',title:'GET /workflow-runs/{runId}'},'Get run');
  const bShow=()=>h('button',{class:'btn',title:'See on the canvas how far this run got, each node\'s status and its events (js/run-view.js)',onclick:()=>{ const r=E.run.value.trim(); if(r){ be.runId=r; beSave(); } runOpen(r); }},'Show on canvas');
  bGet.onclick=()=>beRun(bGet,E.runOut,async()=>{ const d=await beCall('GET',`/workflow-runs/${enc(needRun())}`); runSamplesTake(runModel(d)); return bePretty(d); });
  E.evBtn=h('button',{class:'btn primary',title:'GET /workflow-runs/{runId}/events (text/event-stream)'},'Watch events');
  E.evBtn.onclick=()=>beEvents ? beStopEvents() : beWatchEvents(needRunSafe());
  const needRunSafe=()=>{ try{ return needRun(); }catch(e){ beSay(E.runOut,'⚠ '+e.message,'err'); return null; } };

  /* list */
  E.list=h('div',{class:'belist'}); E.listOut=beOut();
  const bList=h('button',{class:'btn',title:'GET /workflows'},'Refresh');
  bList.onclick=()=>beRun(bList,E.listOut,async()=>{ const d=await beCall('GET','/workflows'); beRenderList(d); return ''; });

  /* calls */
  E.log=h('div',{class:'belog'});

  const row=(...k)=>h('div',{class:'berow'},...k);
  beDlg.append(h('div',{id:'beCard',role:'dialog','aria-label':'Backend'},
    h('div',{id:'beHead'},h('b',{},'Backend'),h('small',{},' — call the agent and workflow API'),h('button',{class:'btn',title:'Close (Esc)',onclick:closeBe},'×')),
    h('div',{id:'beBody'},
      sec('Connection',[row(lbl('Base URL',E.base),test), E.conn,
        lbl('Polling interval (seconds)',E.poll,`How often Show on canvas and Trigger read the run again while it runs (GET /workflow-runs/{runId}). ${BE_POLL_MIN} to ${BE_POLL_MAX}, default 2.`),
        h('small',{class:'note'},'Kept in this browser only. The backend must allow CORS for this page, see docs/backend-api.md.')]),
      sec('This workflow',[h('div',{class:'note'},'Open workflow: ',E.wfName),
        lbl('Backend id',E.wfId,'Filled in when Save draft creates the workflow. Paste an id to work on a workflow that is already on the backend.'),
        E.wfState,
        h('div',{class:'grid2'},lbl('schemaName (create only)',E.schema),lbl('displayName (create only)',E.disp)),
        h('div',{class:'bebar'},bSave,bRev,bPub,h('span',{class:'sp'}),bBody,bUnlink), E.wfOut]),
      sec('Trigger',[lbl('inputs (JSON)',E.inputs),
        h('div',{class:'grid2'},lbl('initiatedBy',E.by),lbl('inputSchemaVersion',E.ver)),
        lbl('While it runs',E.mode),
        h('label',{class:'chk',title:'With Show progress: close this dialog and follow the run with the small bar and the node marks on the canvas'},E.trCanvas,'Follow the run on the canvas'),
        h('label',{class:'chk',title:'Sends bypassCache: true — Agent nodes with Cache on call the model again and save the new result (docs/node-agent-cache.md)'},E.bypass,'Bypass cache — call the model again for this run'),
        h('div',{class:'bebar'},bShow(),h('span',{class:'sp'}),bFill,bTrig), E.trBusy, E.trOut]),
      sec('Run',[row(lbl('Run id',E.run),bGet,bShow(),E.evBtn), E.runOut, E.evList]),
      sec('Workflows on the backend',[h('div',{class:'bebar'},bList,h('small',{class:'note'},'Link one to the open workflow, or open it as a new workflow here.')), E.listOut, E.list],false),
      sec('Calls',[E.log],false))));
  document.body.append(beDlg);
}

/** The workflows in a GET /workflows answer: an array, or one wrapped in items / data / value / workflows */
function beList(d){
  if(Array.isArray(d)) return d;
  if(d && typeof d==='object') for(const k of ['items','data','value','workflows','results']) if(Array.isArray(d[k])) return d[k];
  return [];
}
const beDefOf=w=>w && (w.workflowDefinition || w.draft?.workflowDefinition || w.definition || w.draftDefinition || (Array.isArray(w.nodes) ? w : null));
function beRenderList(d){
  const box=beEls.list, list=beList(d); box.textContent='';
  if(!list.length){ box.append(h('div',{class:'note'},d && !Array.isArray(d) && typeof d==='object' && !beList(d).length ? 'No list found in the answer — see Calls.' : 'No workflows on the backend.')); return; }
  const cur=wfLink()?.id;
  for(const w of list){
    const id=beIdOf(w,ID_KEYS.wf), name=w.displayName||w.DisplayName||w.name||w.schemaName||id||'(no name)';
    const meta=[w.schemaName||w.SchemaName, w.status||w.Status||w.state, w.version!=null?`v${w.version}`:null].filter(Boolean).join(' · ');
    const open=h('button',{class:'btn sm',title:'Load its definition onto a new workflow here'},'Open');
    open.onclick=()=>beRun(open,beEls.listOut,async()=>{
      let def=beDefOf(w);
      if(!def){ const full=await beCall('GET',`/workflows/${enc(id)}`); def=beDefOf(full); }      // GET /workflows/{id}: not in the curl list (unverified)
      if(!def) throw new Error('The backend did not send a workflowDefinition for this workflow.');
      importFromObject({workflowDefinition:def}, name); setWfLink(id); beRefresh();
      return `✓ Opened "${name}" as a new workflow, linked to ${id}`;
    });
    box.append(h('div',{class:'wfrow'+(id&&id===cur?' cur':'')},
      h('div',{class:'wfinfo'},h('b',{},name),h('small',{},h('code',{},id||'no id'),meta?' · '+meta:'')),
      h('div',{class:'wfact'},
        h('button',{class:'btn sm',title:'Use this backend id for the open workflow (Save draft will overwrite it)',onclick:()=>{ if(!id) return; setWfLink(id); beRenderList(d); beSay(beEls.listOut,`✓ The open workflow is now linked to ${id}`,'ok'); }},'Link here'),
        open)));
  }
}

/* --- run events (server-sent events over fetch, so errors and headers stay visible) --- */
let beEvents=null;      // AbortController of the running stream
function beStopEvents(){ if(beEvents) beEvents.abort(); beEvents=null; if(beEls.evBtn) beEls.evBtn.textContent='Watch events'; }
function beAddEvent(ev){
  const box=beEls.evList; box.hidden=false;
  let data=ev.data; try{ data=JSON.stringify(JSON.parse(ev.data),null,2); }catch(e){}
  box.append(h('details',{class:'beev'},h('summary',{},h('b',{},ev.event||'message'),ev.id?h('code',{},' #'+ev.id):'',h('small',{},' '+new Date().toLocaleTimeString())),h('pre',{},data)));
  box.scrollTop=box.scrollHeight;
}
/** Split an SSE text stream into events: blank line between events, "event:", "data:" (joined by newlines), "id:" */
function beParseSse(buf,emit){
  const parts=buf.split(/\r?\n\r?\n/); const rest=parts.pop();
  for(const p of parts){
    const ev={event:'',data:[],id:''};
    for(const line of p.split(/\r?\n/)){
      if(!line || line.startsWith(':')) continue;
      const i=line.indexOf(':'), k=i<0?line:line.slice(0,i), v=i<0?'':line.slice(i+1).replace(/^ /,'');
      if(k==='data') ev.data.push(v); else if(k==='event') ev.event=v; else if(k==='id') ev.id=v;
    }
    if(ev.data.length || ev.event) emit({...ev, data:ev.data.join('\n')});
  }
  return rest;
}
async function beWatchEvents(runId,onEv){
  if(!runId) return 'none';
  const E=beEls; E.evList.textContent=''; E.evList.hidden=true; beSay(E.runOut,'Waiting for events…','');
  beEvents=new AbortController(); E.evBtn.textContent='Stop';
  let n=0;
  try{
    const res=await beCall('GET',`/workflow-runs/${enc(runId)}/events`,undefined,{accept:'text/event-stream', stream:true, signal:beEvents.signal});
    const rd=res.body.getReader(), dec=new TextDecoder(); let buf='';
    for(;;){
      const {value,done}=await rd.read(); if(done) break;
      buf=beParseSse(buf+dec.decode(value,{stream:true}),ev=>{ n++; beAddEvent(ev); if(onEv) onEv(ev); });
      beSay(E.runOut,`${n} event(s) · streaming…`,'');
    }
    beParseSse(buf+'\n\n',ev=>{ n++; beAddEvent(ev); if(onEv) onEv(ev); });
    beSay(E.runOut,`✓ Stream ended · ${n} event(s)`,'ok'); return 'ended';
  }catch(e){
    if(e.name==='AbortError'){ beSay(E.runOut,`Stopped · ${n} event(s)`,''); return 'aborted'; }
    beSay(E.runOut,'⚠ '+e.message,'err'); return 'error';
  }finally{ beEvents=null; E.evBtn.textContent='Watch events'; }
}

/* --- calls log --- */
const beCurl=e=>[`curl --request ${e.method} \\`, `  --url '${e.url}'`+(e.accept!=='application/json'||e.body!==undefined?' \\':''),
  ...(e.accept!=='application/json' ? [`  --header 'Accept: ${e.accept}'`+(e.body!==undefined?' \\':'')] : []),
  ...(e.body!==undefined ? [`  --header 'Content-Type: application/json' \\`, `  --data '${JSON.stringify(e.body,null,2).replace(/'/g,"'\\''")}'`] : [])].join('\n');
function beRenderLog(){
  const box=beEls.log; if(!box) return; box.textContent='';
  if(!beLog.length){ box.append(h('div',{class:'note'},'No calls yet.')); return; }
  for(const e of beLog){
    const st=e.status==null ? '…' : e.status===0 ? 'no answer' : e.status;
    box.append(h('details',{class:'becall'+(e.status>=200&&e.status<300?' ok':e.status==null?'':' bad')},
      h('summary',{},h('b',{},e.method),' ',h('code',{},e.url.replace(beBase(),'')||e.url),h('small',{},` · ${st}`+(e.ms!=null?` · ${e.ms} ms`:'')+` · ${new Date(e.at).toLocaleTimeString()}`)),
      e.body!==undefined ? h('div',{},h('small',{class:'note'},'Request body'),h('pre',{},JSON.stringify(e.body,null,2))) : null,
      e.response!==undefined ? h('div',{},h('small',{class:'note'},'Answer'),h('pre',{},bePretty(e.response))) : null,
      e.error ? h('pre',{class:'beout err'},e.error) : null,
      h('div',{class:'bebar'},h('button',{class:'btn sm',onclick:async ev=>{ if(await copyText(beCurl(e))) toast('✓ curl copied','ok'); }},'Copy as curl'))));
  }
}

/** Fill the dialog with the open workflow's link and names */
function beRefresh(){
  const E=beEls, it=curItem(), l=wfLink();
  E.wfName.textContent=it ? it.name : '—';
  E.wfId.value=l ? l.id : '';
  E.schema.value=fileSlug(); E.disp.value=it ? it.name : '';
  E.schema.disabled=E.disp.disabled=!!l;
  E.base.value=be.baseUrl; E.run.value=be.runId||''; E.poll.value=String(be.pollSec??2);
  const saved=be.inputs[lib.currentId];
  E.inputs.value=JSON.stringify(saved && typeof saved==='object' ? saved : beInputsFromStart(),null,2); E.inputs.classList.remove('invalid');
  beRenderLog(); beWfPaint();
}
function openBe(){ if(!beEls.base) buildBeDialog(); beRefresh(); beDlg.hidden=false; }
function closeBe(){ beDlg.hidden=true; }
$('#btnBackend').onclick=openBe;
window.addEventListener('keydown',ev=>{
  if(beDlg.hidden || !$('#exp').hidden) return;      // the body preview (Export dialog) sits on top and closes first
  if(ev.key==='Escape'){ ev.preventDefault(); closeBe(); }
  ev.stopPropagation();      // no canvas shortcuts (Delete, Ctrl+Z …) while the dialog is open
},true);

/* --- Agents tab: Backend section of the selected agent --- */
function agBackendSec(rec){
  const link=be.ag[rec.id], id=h('input',{type:'text',spellcheck:'false',value:link?link.id:'',placeholder:'not on the backend yet — Create makes it'});
  const out=beOut(), rev=h('small',{class:'note'});
  const revLine=()=>{ const L=be.ag[rec.id]; rev.textContent=!L||L.rev==null&&L.draftRev==null&&L.pubRev==null ? '' :
    `Revision on the backend: ${L.rev??'—'}${L.revKind?' ('+L.revKind+')':''} · draft ${L.draftRev??'—'} · published ${L.pubRev??'—'}`+(L.status?` · ${L.status}`:'')+(L.token!=null?` · concurrencyToken ${L.token}`:'')+(L.modAt?` · modified ${new Date(L.modAt).toLocaleString()}`:''); };
  revLine();
  const setLink=v=>{ v=String(v||'').trim(); if(v) be.ag[rec.id]={id:v, at:Date.now()}; else delete be.ag[rec.id]; beSave(); id.value=v; };
  id.addEventListener('change',()=>setLink(id.value));
  const need=()=>{ const v=id.value.trim(); if(!v) throw new Error('This agent is not on the backend yet. Click Create first, or paste its backend id.'); return v; };
  const bCreate=h('button',{class:'btn primary',title:'POST /agents'},'Create on backend');
  const bUpd=h('button',{class:'btn',id:'agBeUpd',title:'PUT /agents/{id}/draft'},'Update draft');
  const bPub=h('button',{class:'btn',id:'agBePub',title:'POST /agents/{id}/publish'},'Publish');
  const bBody=h('button',{class:'btn',title:'See the JSON that Create / Update draft send'},'Show body');
  bCreate.onclick=()=>beRun(bCreate,out,async()=>{
    if(id.value.trim() && !confirm(`This agent is already linked to ${id.value.trim()}.\nCreate another agent on the backend?`)) return;
    const d=await beCall('POST','/agents',beAgentCreateBody(rec)), nid=beIdOf(d,ID_KEYS.ag);
    if(nid){ setLink(nid); beAgRevIn(rec,d,'create'); beAgSent(rec,'create'); revLine(); beAgPaint(); }
    return nid ? `✓ Created · backend id ${nid}`+(d&&typeof d==='object'?'\n'+bePretty(d):'') : '✓ Created, but the answer has no id I can read — paste it above:\n'+bePretty(d);
  });
  bUpd.onclick=()=>beRun(bUpd,out,async()=>{ const v=need(); const d=await beCall('PUT',`/agents/${enc(v)}/draft`,{draft:beAgentDraft(rec)}); const r=beAgRevIn(rec,d,'update'); beAgSent(rec,'update'); revLine(); beAgPaint(); return '✓ Draft updated'+(r!=null?` · revision ${r}`:'')+agRevStale(rec)+(d!=null&&d!==''?'\n'+bePretty(d):''); });
  bPub.onclick=()=>beRun(bPub,out,async()=>{ const v=need(), st=beAgState(rec); const d=await beCall('POST',`/agents/${enc(v)}/publish`); const r=beAgRevIn(rec,d,'publish'); beAgSent(rec,'publish'); revLine(); beAgPaint(); return (st&&st.dirty?'⚠ The agent has changes that were not sent with Update draft: they are not in what was published.\n':'')+'✓ Published'+(r!=null?` · revision ${r}`:'')+agRevStale(rec)+(d?'\n'+bePretty(d):''); });
  bBody.onclick=()=>showExp(`Body of POST /agents — ${agName(rec)}`,JSON.stringify(beAgentCreateBody(rec),null,2),'Update draft sends only { "draft": … }.','agent-backend');
  setTimeout(beAgPaint,0);      // the status line, once the section is on the page
  return sec('Backend',[
    h('small',{class:'note'},'Base URL: ',h('code',{},beBase()||'—'),' — change it in Backend (top bar).'),
    lbl('Backend id',id,'The id the backend gave this agent. It is not the AgentId GUID above.'), rev, h('div',{class:'bestate',id:'agBeState'}),
    h('div',{class:'bebar'},bCreate,bUpd,bPub,h('span',{class:'sp'}),bBody), out],!!link);
}

/* --- agent revisions: what Create / Update draft / Publish answer, and Agent nodes that use an older revision ---
   The real answer (anh Đua's photo, Dec 30 2026) has lifecycleStatus, currentDraftRevisionNo, currentPublishedRevisionNo,
   concurrencyToken, lastModifiedAt next to id / schemaName / displayName / draft. Kept in be.ag[agentGuid]:
   draftRev, pubRev, token, status, modAt, and rev = the revision the last call made (draft revision after Create /
   Update draft, published revision after Publish). An Agent node whose agentRevisionNo is lower than rev gets a ↻ mark. */
function beAgRevIn(rec,d,kind){
  const o=d && typeof d==='object' ? (d.data && typeof d.data==='object' && !Array.isArray(d.data) ? d.data : d) : null;
  const L=be.ag[rec.id]; if(!o || !L) return null;
  const num=k=>{ const v=o[k]??o[k[0].toUpperCase()+k.slice(1)]; return v==null||v===''||!Number.isFinite(Number(v)) ? null : Number(v); };
  const dr=num('currentDraftRevisionNo'), pr=num('currentPublishedRevisionNo'), tok=o.concurrencyToken??o.ConcurrencyToken;
  if(dr!=null) L.draftRev=dr; if(pr!=null) L.pubRev=pr; if(tok!=null) L.token=tok;
  if(o.lifecycleStatus) L.status=String(o.lifecycleStatus); if(o.lastModifiedAt) L.modAt=String(o.lastModifiedAt);
  const rev=kind==='publish' ? (pr??dr) : (dr??pr);
  if(rev!=null){ L.rev=rev; L.revKind=kind==='publish'&&pr!=null?'published':'draft'; }
  beSave(); agRevPaint(); return rev;
}
/** Workflow nodes (open workflow) still on an older revision of this agent: one line for the result box */
function agRevStale(rec){ const L=be.ag[rec.id]; if(!L||L.rev==null) return ''; const ns=state.nodes.filter(n=>n.type==='agent' && agRevNewer(n.meta) && agRevOf(n.meta).rec===rec); return ns.length ? `\n↻ ${ns.length} Agent node(s) of the open workflow use an older revision — click ↻ on the node to use ${L.rev}` : ''; }
/** The agent behind an Agent node (agentId = the Agents tab GUID, or the backend id) and its link */
function agRevOf(m){
  const id=String(m.agentId||'').trim().toLowerCase(); if(!id) return null;
  let rec=agFind(id), L=rec && be.ag[rec.id];
  if(!L) for(const [g,l] of Object.entries(be.ag)) if(String(l.id).toLowerCase()===id){ rec=agents.items[g]; L=l; break; }
  return L && L.rev!=null ? {rec, L} : null;
}
/** The newer revision this node could use, or null */
function agRevNewer(m){ const x=agRevOf(m); return x && x.L.rev>(Number(m.agentRevisionNo)||0) ? x : null; }
function agRevUse(n){ const x=agRevNewer(n.meta); if(!x) return; n.meta.agentRevisionNo=x.L.rev; save(); if(selected && selected.kind==='node' && selected.id===n.id) renderPanel(true); agRevPaint(); toast(`✓ ${n.name||n.id} now uses revision ${x.L.rev}`,'ok'); }
const agRevTitle=x=>`${x.rec?agName(x.rec):'Agent'} has ${x.L.revKind||'a newer'} revision ${x.L.rev} on the backend`+(x.L.pubRev!=null||x.L.draftRev!=null?` (draft ${x.L.draftRev??'—'}, published ${x.L.pubRev??'—'})`:'');
/** ↻ mark on Agent nodes that use an older revision; click it to use the new one */
function agRevPaint(){
  for(const n of state.nodes){
    if(n.type!=='agent') continue; const el=els.get(n.id); if(!el) continue;
    el.querySelector('.agrev')?.remove(); el.classList.remove('agrev-new');
    const x=agRevNewer(n.meta); if(!x) continue;
    el.classList.add('agrev-new');
    const b=h('button',{class:'agrev',title:agRevTitle(x)+`; this node uses ${Number(n.meta.agentRevisionNo)||0}. Click to use ${x.L.rev}.`},`↻ ${x.L.rev}`);
    b.addEventListener('pointerdown',ev=>ev.stopPropagation());
    b.addEventListener('click',ev=>{ ev.stopPropagation(); agRevUse(n); });
    el.append(b);
  }
}
/** The note in the Agent node panel, or null */
function agRevHint(n){
  const x=agRevNewer(n.meta); if(!x) return null;
  return h('div',{class:'agrevhint'},h('span',{},`↻ ${agRevTitle(x)}. This node uses revision ${Number(n.meta.agentRevisionNo)||0}.`),
    h('button',{class:'btn sm primary',onclick:()=>agRevUse(n)},`Use revision ${x.L.rev}`));
}
const _renderEdgesAgRev=renderEdges;
renderEdges=function(...a){ const r=_renderEdgesAgRev.apply(this,a); agRevPaint(); beWfMark(); return r; };      // nodes are drawn again often: keep the marks
const _saveAgRev=save;
save=function(...a){ const r=_saveAgRev.apply(this,a); agRevPaint(); return r; };      // agentRevisionNo typed in the panel: the mark follows
setTimeout(agRevPaint,0);      // after boot: the agents are loaded after the first drawing

/* --- workflow changes: does the backend need Save draft / Publish? ---
   Save draft keeps a fingerprint of the definition it sent (sentHash, viewport left out: panning is no change), and
   Publish marks that fingerprint as published (pubHash). The open workflow is compared with them (debounced, after each
   edit): changed since the last Save draft → Save draft needed; saved but not published → Publish needed. Revision
   fields in the answers are read like the agent's (currentDraftRevisionNo, currentPublishedRevisionNo, concurrencyToken,
   lifecycleStatus, lastModifiedAt; not seen in a workflow answer yet). */
const beHash=s=>{ let x=0x811c9dc5; for(let i=0;i<s.length;i++){ x^=s.charCodeAt(i); x=Math.imul(x,0x01000193); } return (x>>>0).toString(36)+':'+s.length; };
function beWfHash(){ try{ const d={...beWorkflowBody().body.workflowDefinition}; delete d.viewport; return beHash(JSON.stringify(d)); }catch(e){ return null; } }
function beRevRead(L,d){
  const o=d && typeof d==='object' ? (d.data && typeof d.data==='object' && !Array.isArray(d.data) ? d.data : d) : null; if(!o || !L) return;
  const num=k=>{ const v=o[k]??o[k[0].toUpperCase()+k.slice(1)]; return v==null||v===''||!Number.isFinite(Number(v)) ? null : Number(v); };
  const dr=num('currentDraftRevisionNo'), pr=num('currentPublishedRevisionNo'), tok=o.concurrencyToken??o.ConcurrencyToken;
  if(dr!=null) L.draftRev=dr; if(pr!=null) L.pubRev=pr; if(tok!=null) L.token=tok;
  if(o.lifecycleStatus) L.status=String(o.lifecycleStatus); if(o.lastModifiedAt) L.modAt=String(o.lastModifiedAt);
}
/** {dirty, unpub, tracked} of the open workflow, or null when it is not on the backend */
function beWfState(){
  const L=wfLink(); if(!L) return null;
  if(!L.sentHash) return {tracked:false, L};
  const cur=beWfHash();
  return {tracked:true, L, dirty:cur!=null && cur!==L.sentHash, unpub:L.pubHash!==L.sentHash};
}
let beWfTimer=null;
function beWfMark(){ clearTimeout(beWfTimer); beWfTimer=setTimeout(beWfPaint,400); }
/** The dot on 🔌 Backend, the status line and the highlighted buttons in the dialog */
function beWfPaint(){
  const s=beWfState(), btn=$('#btnBackend');
  const need=s && s.tracked && (s.dirty || s.unpub);
  btn.classList.toggle('be-need',!!need);
  if(btn.dataset.title==null) btn.dataset.title=btn.title;
  btn.title=need ? (s.dirty ? 'This workflow changed since the last Save draft: Save draft, then Publish' : 'The saved draft is not published yet: Publish') : btn.dataset.title;
  const E=beEls; if(!E.wfState) return;
  E.bSave.classList.toggle('need',!!(s && (!s.tracked || s.dirty))); E.bPub.classList.toggle('need',!!(s && s.tracked && !s.dirty && s.unpub));
  if(!s){ E.wfState.textContent=''; E.wfState.className='bestate'; return; }
  const L=s.L, revs=[L.draftRev!=null?`draft ${L.draftRev}`:'', L.pubRev!=null?`published ${L.pubRev}`:'', L.status||'', L.savedAt?`saved ${new Date(L.savedAt).toLocaleString()}`:'', L.pubAt?`published ${new Date(L.pubAt).toLocaleString()}`:''].filter(Boolean).join(' · ');
  E.wfState.className='bestate '+(!s.tracked?'':s.dirty?'dirty':s.unpub?'unpub':'clean');
  E.wfState.textContent=(!s.tracked ? '○ Not tracked yet: Save draft once and the page follows the changes from there.'
    : s.dirty ? '● Changed since the last Save draft — Save draft, then Publish.'
    : s.unpub ? '● Draft saved, not published yet — Publish.' : '✓ Saved and published, no changes since.')+(revs?`\n${revs}`:'');
}
const _saveWf=save;
save=function(...a){ const r=_saveWf.apply(this,a); beWfMark(); return r; };
setTimeout(beWfPaint,0);

/* --- agent changes: does the backend need Update draft / Publish? (same idea as the workflow's beWfState) ---
   Create and Update draft keep a fingerprint of the draft they sent (sentHash), Publish marks it published (pubHash).
   After each edit in the Agents tab the agent is compared with them. */
const beAgHash=rec=>{ try{ return beHash(JSON.stringify(beAgentDraft(rec))); }catch(e){ return null; } };
function beAgSent(rec,kind){ const L=be.ag[rec.id]; if(!L) return; if(kind==='publish'){ if(L.sentHash) L.pubHash=L.sentHash; L.pubAt=Date.now(); } else { L.sentHash=beAgHash(rec); L.savedAt=Date.now(); } beSave(); }
/** {tracked, dirty, unpub, L} of an agent, or null when it is not on the backend */
function beAgState(rec){
  const L=rec && be.ag[rec.id]; if(!L) return null;
  if(!L.sentHash) return {tracked:false, L};
  return {tracked:true, L, dirty:beAgHash(rec)!==L.sentHash, unpub:L.pubHash!==L.sentHash};
}
const agNeed=s=>!!(s && s.tracked && (s.dirty || s.unpub));
/** The small mark on an agent's card in the list */
function agBeBadge(a){
  const s=beAgState(a); if(!agNeed(s)) return null;
  return h('span',{class:'agneed',title:s.dirty?'Changed since the last Update draft: Update draft, then Publish':'Draft not published yet: Publish'},s.dirty?'● Update draft':'● Publish');
}
let beAgTimer=null;
function beAgMark(){ clearTimeout(beAgTimer); beAgTimer=setTimeout(beAgPaint,300); }
/** The status line and highlighted buttons in the open agent's Backend section, the marks in the list, the dot on the Agents tab */
function beAgPaint(){
  const tab=document.querySelector('#tabs .tab[data-tab="agents"]');
  if(tab) tab.classList.toggle('be-need',Object.values(agents.items).some(a=>agNeed(beAgState(a))));
  const box=$('#agBeState'), rec=agents.items[agSelId];
  if(box && rec){
    const s=beAgState(rec);
    $('#agBeUpd')?.classList.toggle('need',!!(s && (!s.tracked || s.dirty)));
    $('#agBePub')?.classList.toggle('need',!!(s && s.tracked && !s.dirty && s.unpub));
    box.className='bestate'+(!s||!s.tracked?'':s.dirty?' dirty':s.unpub?' unpub':' clean');
    box.textContent=!s ? '' : !s.tracked ? '○ Not tracked yet: Update draft once and the page follows the changes from there.'
      : s.dirty ? '● Changed since the last Update draft — Update draft, then Publish.'
      : s.unpub ? '● Draft updated, not published yet — Publish.' : '✓ Updated and published, no changes since.';
  }
  document.querySelectorAll('#agItems .agcard').forEach(c=>{ const a=agents.items[c.dataset.id]; if(!a) return; c.querySelector('.agneed')?.remove(); const b=agBeBadge(a); if(b) c.append(b); });
}
const _saveAgentsBe=saveAgents;
saveAgents=function(...a){ const r=_saveAgentsBe.apply(this,a); beAgMark(); return r; };
setTimeout(beAgPaint,0);
