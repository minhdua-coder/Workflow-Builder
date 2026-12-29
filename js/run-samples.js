/* ===================== Run samples: suggest nodes.<nodeId>.<field> from what the nodes really put out in an earlier run =====================
   Each time a run is read from the backend (Show on canvas, its live refresh, Trigger with Show progress, Get run), the output of every node
   that finished is taken from its events and kept, as a shape with one short sample value per field, in this browser
   (localStorage, key RUN_SAMPLES_KEY), per workflow and per node. A node keeps the shape from the last run that reached it.
   The autocomplete then offers, after nodes.<nodeId>., the fields that node returned (nested objects too), with the type and the sample,
   next to the fields the builder works out from the node's settings. Nothing goes into the exported JSON (docs/run-samples.md). */
const RUN_SAMPLES_KEY='wf-run-samples-v1', RUN_SAMPLES_MAX_WF=30, RUN_SAMPLE_DEPTH=8, RUN_SAMPLE_KEYS=200, RUN_SAMPLE_ITEMS=50;
let runSamples={};
try{ const o=JSON.parse(localStorage.getItem(RUN_SAMPLES_KEY)); if(o && typeof o==='object') runSamples=o; }catch(e){}
function runSamplesSave(){
  const ids=Object.keys(runSamples).sort((a,b)=>(runSamples[b].at||0)-(runSamples[a].at||0));
  for(const id of ids.slice(RUN_SAMPLES_MAX_WF)) delete runSamples[id];      // keep the workflows used last
  try{ localStorage.setItem(RUN_SAMPLES_KEY,JSON.stringify(runSamples)); }
  catch(e){ for(const id of ids.slice(Math.ceil(ids.length/2))) delete runSamples[id]; try{ localStorage.setItem(RUN_SAMPLES_KEY,JSON.stringify(runSamples)); }catch(e2){} }
}

/** keys of an event payload that describe the event, not the node's output */
const RUN_META_KEYS=new Set(['executorid','executorname','nodekey','nodeid','nodename','eventtype','type','event','kind','timestamp','createdat','occurredat',
  'runid','workflowrunid','workflowid','status','durationms','duration','elapsedms','cachehit','iteration','attempt','sequence','seq']);
/** keys that may wrap the output: used only when every other key of the payload is a meta key */
const RUN_WRAP_KEYS=['output','outputs','result','data','value','context','response','payload'];
/** A finished event's payload → the node's output, or undefined when the payload holds nothing to learn from */
function runOutputOf(payload){
  const p=runParse(payload);
  if(p==null || typeof p!=='object' || Array.isArray(p)) return p==null ? undefined : p;
  const keys=Object.keys(p), rest=keys.filter(k=>!RUN_META_KEYS.has(lc(k)));
  if(!rest.length) return undefined;
  if(rest.length===1 && RUN_WRAP_KEYS.includes(lc(rest[0]))) return p[rest[0]];      // {executorId, data:{…}} → {…}
  const o={}; for(const k of rest) o[k]=p[k]; return o;
}
const runTypeOf=v=>v===null ? 'null' : Array.isArray(v) ? 'array' : typeof v==='number' ? (Number.isInteger(v)?'integer':'number') : typeof v;
const runShort=v=>{ const s=typeof v==='string' ? JSON.stringify(v.length>40 ? v.slice(0,40)+'…' : v) : String(v); return s.length>48 ? s.slice(0,48)+'…' : s; };
/** value → shape {t: 'string' | 'integer|null' …, s: sample, k: {name: shape}, n: list length, i: shape of the list's items} */
function runShape(v,depth=0){
  const t=runTypeOf(v), sh={t};
  if(t==='object'){
    if(depth<RUN_SAMPLE_DEPTH){ sh.k={}; for(const [k,x] of Object.entries(v).slice(0,RUN_SAMPLE_KEYS)) sh.k[k]=runShape(x,depth+1); }
  } else if(t==='array'){
    sh.n=v.length;
    if(depth<RUN_SAMPLE_DEPTH) for(const x of v.slice(0,RUN_SAMPLE_ITEMS)) sh.i=sh.i ? runMergeShape(sh.i,runShape(x,depth+1)) : runShape(x,depth+1);
  } else sh.s=runShort(v);
  return sh;
}
/** Two shapes of the same field (two runs of a node in a Loop, two list items) → one: every field of both, every type seen */
function runMergeShape(a,b){
  if(!a) return b; if(!b) return a;
  const sh={t:[...new Set([...a.t.split('|'),...b.t.split('|')])].join('|')};
  if(a.k||b.k){ sh.k={...(a.k||{})}; for(const [k,x] of Object.entries(b.k||{})) sh.k[k]=runMergeShape(sh.k[k],x); }
  if(a.i||b.i) sh.i=runMergeShape(a.i,b.i);
  if(a.n!=null||b.n!=null) sh.n=b.n??a.n;
  const s=b.s??a.s; if(s!=null) sh.s=s;
  return sh;
}
/** What each node of the run put out: Map nodeKey → shape (from its finished events; a node that ran many times: every field seen) */
function runNodeShapes(m){
  const out=new Map(), st=state.nodes.find(n=>n.type==='start');
  for(const r of m.nodes.values()){
    const done=r.events.filter(e=>runEvKind(e.type,m.exec)==='done');      // executor.completed only when the run has executor.* events (js/run-view.js)
    let sh=null;
    for(const e of done){ const o=runOutputOf(e.payload); if(o!==undefined) sh=runMergeShape(sh,runShape(o)); }
    if(sh) out.set(r.key,sh);
  }
  if(st && !out.has(st.id)){      // the Start node's output is the trigger input
    const ti=runParse(runPick(m.d,'triggerInputJson','TriggerInputJson','inputs'));
    if(ti && typeof ti==='object' && !Array.isArray(ti)) out.set(st.id,runShape(ti));
  }
  return out;
}
/** Keep what the nodes of a run put out, for the open workflow (wfLocal). Skipped when the run is of another workflow than the one linked. */
function runSamplesTake(m,wfLocal=lib.currentId){
  if(!m || !wfLocal || wfLocal!==lib.currentId) return 0;
  const link=typeof wfLink==='function' ? wfLink() : null;
  if(m.workflowId && link && link.id && m.workflowId!==link.id) return 0;
  const shapes=runNodeShapes(m); if(!shapes.size) return 0;
  const rec=runSamples[wfLocal]||(runSamples[wfLocal]={nodes:{}}), at=Date.now();
  for(const [k,sh] of shapes) rec.nodes[k]={runId:m.runId||'', at, sh};
  rec.at=at; runSamplesSave();
  return shapes.size;
}
/** The kept shape of node q in the open workflow: {runId, at, sh} or null */
const runSampleOf=q=>runSamples[lib.currentId]?.nodes?.[q.id]||null;
function runSamplesForget(wfLocal=lib.currentId){ delete runSamples[wfLocal]; runSamplesSave(); }
const runAgo=t=>{ const s=(Date.now()-t)/1000; return s<90 ? 'just now' : s<5400 ? `${Math.round(s/60)} min ago` : s<129600 ? `${Math.round(s/3600)} h ago` : `${Math.round(s/86400)} d ago`; };
const runTypeLbl=sh=>sh.t.split('|').map(t=>t==='array' && sh.n!=null ? `array (${sh.n}${sh.i ? ' × '+sh.i.t.replace(/\|/g,' | ') : ''})` : t).join(' | ');

/* Suggestions: the fields the nodes put out in the last run, added to nodeVars (js/node-refs.js) */
const _nodeVarsNoRun=nodeVars;
nodeVars=function(r){
  const out=_nodeVarsNoRun(r);
  if(!runSamples[lib.currentId]) return out;
  const ups=upstreamOf(r).filter(q=>q.type!=='end');
  for(const q of ups){
    const rec=runSampleOf(q); if(!rec || !rec.sh) continue;
    const seenRun=`last run (${runAgo(rec.at)})`, have=new Map(out.filter(v=>v.scope===NODES && !v.node).map(v=>[lc(v.path),v]));
    const add=[];
    const walk=(sh,pre)=>{ for(const [name,x] of Object.entries(sh.k||{})){
      if(!/^[A-Za-z_$][\w$-]*$/.test(name)) continue;      // a name that a path cannot hold
      const path=pre+name, typ=runTypeLbl(x), sample=x.s!=null ? ': '+x.s : '', v=have.get(lc(path));
      if(v){ v.from+=` · ${seenRun}${sample}`; if(!v.type || v.type==='—') v.type=typ; v.seen=true; }
      else add.push({scope:NODES, path, type:typ, item:x.i ? x.i.t.replace(/\|/g,' | ') : '', from:`${seenRun} of "${q.name}"${sample}`, seen:true,
        children:x.i?.k ? Object.entries(x.i.k).map(([n,c])=>({name:n, type:c.t, children:[]})) : []});
      if(x.t==='object') walk(x,path+'.');      // a list's items need an index: not offered (docs/node-references.md)
    } };
    walk(rec.sh,q.id+'.');
    const head=out.find(v=>v.scope===NODES && v.node && v.path===q.id);
    if(head) head.from+=` · fields from the ${seenRun}`;
    if(!add.length) continue;
    const open=out.findIndex(v=>v.scope===NODES && !v.node && v.path===q.id+'.');      // "fields are not known — type the name" stays last
    const at=open>=0 ? open : out.map(v=>v.scope===NODES && (v.path===q.id || lc(v.path).startsWith(lc(q.id)+'.'))).lastIndexOf(true)+1;
    out.splice(at,0,...add);
  }
  return out;
};
