/* ===================== Activity log: every change, kept as data for AI Review (docs/activity-log.md) =====================
   Each step that Undo knows (js/history.js) is written down as one entry: history.js calls actStep(before, after) with the
   two snapshots, and the entry holds what changed between them (nodes added / removed / moved / edited field by field,
   edges, groups, the picked environment). The history already makes one drag, one click or one stretch of typing one step,
   so the log gets the same steps; consecutive moves of the same nodes within ACT_MERGE_MS are merged into one entry.
   Things that are not undo steps are logged where they happen: workflows created / imported / duplicated / renamed /
   deleted, edits in the Agents and Environments tabs (global bucket), and backend calls that change something (not GET).
   Who did it: source user, ai-edit, ai-review, curl, import or share (actTag() names the source of the next step).
   Secrets stay out: environment values are never logged (only their keys), {{$key}} placeholders are kept as they are,
   values of secret-looking fields (Authorization, api key, token, password, cookie, …) and token-looking text are masked.
   Stored in localStorage ACT_KEY: one bucket per workflow id and "_global"; at most ACT_MAX entries per bucket and about
   ACT_BYTES in all (oldest dropped first). The 📝 Log dialog shows, filters, exports (JSON) and clears it.
   AI Review can send the newest entries of the open workflow ("Include recent changes", off by default). */
const ACT_KEY='wf-activity-v1', ACT_PREF_KEY='wf-activity-pref-v1';
const ACT_MAX=500;            // entries per bucket
const ACT_ROWS=30;            // change rows per entry (the rest is counted in "more")
const ACT_VAL=160;            // characters kept of a before / after value
const ACT_BYTES=1500*1024;    // the whole store, about
const ACT_GLOBAL='_global';
const ACT_MERGE_MS=8000;      // moves of the same nodes this close together: one entry
const ACT_REVIEW_CHARS=6000;  // most text the log adds to an AI Review prompt
let actStore={v:1, items:{}};
let actNext=null;             // {source, type, label, at}: names the next step (actTag)
let actSaveTimer=0, actFailed=false;
let actPref={reviewInclude:false, reviewCount:30};
try{ const r=JSON.parse(localStorage.getItem(ACT_KEY)); if(r && r.items && typeof r.items==='object') actStore={v:1, items:r.items}; }catch(e){}
try{ Object.assign(actPref, JSON.parse(localStorage.getItem(ACT_PREF_KEY))||{}); }catch(e){}
const actPrefSave=()=>{ try{ localStorage.setItem(ACT_PREF_KEY,JSON.stringify(actPref)); }catch(e){} };

/* --- storage --- */
function actPersist(){
  clearTimeout(actSaveTimer); actSaveTimer=0;
  let text=JSON.stringify(actStore);
  while(text.length>ACT_BYTES && actTrimOne()) text=JSON.stringify(actStore);      // over the size cap: oldest entries of the biggest bucket go first
  for(let i=0;i<4;i++){
    try{ localStorage.setItem(ACT_KEY,text); actFailed=false; return; }
    catch(e){ if(!actTrimHalf()) break; text=JSON.stringify(actStore); }       // browser storage full: keep the newer half
  }
  if(!actFailed){ actFailed=true; toast('The activity log could not be saved (browser storage is full). It is kept while the page is open; Export it from 📝 Log.','err'); }
}
const actSaveSoon=()=>{ if(!actSaveTimer) actSaveTimer=setTimeout(actPersist,400); };
function actTrimOne(){
  let big=null; for(const [k,l] of Object.entries(actStore.items)) if(l.length && (!big || l.length>actStore.items[big].length)) big=k;
  if(!big) return false; actStore.items[big].splice(0,Math.max(1,Math.ceil(actStore.items[big].length/20))); return true;
}
function actTrimHalf(){
  let any=false; for(const l of Object.values(actStore.items)) if(l.length>1){ l.splice(0,Math.ceil(l.length/2)); any=true; }
  return any;
}
window.addEventListener('pagehide',()=>{ actAgFlush(); actEnvFlush(); if(actSaveTimer) actPersist(); });

/* --- keeping secrets out --- */
const ACT_SECRET_NAME=/authori[sz]ation|api[-_ .]?key|apikey|token|secret|passw(or)?d|pwd|cookie|credential|private[-_]?key|access[-_]?key|signature|\bsas\b|x-functions-key|subscription-key/i;
const ACT_TOKEN_RES=[
  /\b(Bearer|Basic|Token|Bot|ApiKey|SharedAccessSignature)\s+(?!\{\{)[^\s"',;]{6,}/gi,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,                  // JWT
  /\bdapi[0-9a-f]{16,}(-\d+)?\b/gi,                       // Databricks
  /\bsk-[\w-]{16,}/g, /\bgh[pousr]_\w{20,}/g, /\bxox[abprs]-[\w-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[\w-]{30,}/g
];
const ACT_HIDDEN='•••';
/** Only {{$key}} placeholders (and an auth word) in it: safe to keep as it is */
const actOnlyEnv=s=>!String(s).replace(/\{\{\s*\$[^}]*\}\}/g,'').replace(/^\s*(Bearer|Basic|Token|ApiKey)\s*/i,'').trim();
function actMaskStr(s,name){
  s=String(s);
  if(name && ACT_SECRET_NAME.test(name) && s.trim() && !actOnlyEnv(s)) return ACT_HIDDEN;
  for(const re of ACT_TOKEN_RES) s=s.replace(re,m=>/^(Bearer|Basic|Token|Bot|ApiKey|SharedAccessSignature)\s/i.test(m) ? m.split(/\s+/)[0]+' '+ACT_HIDDEN : ACT_HIDDEN);
  s=s.replace(/([?&;]([^=&#\s]*)=)([^&#\s"']+)/g,(m,a,k,v)=>ACT_SECRET_NAME.test(decodeURIComponent(k)) && !/\{\{/.test(v) ? a+ACT_HIDDEN : m);      // ?api_key=…, &sig=…
  return s;
}
/** A copy of a JSON value with secret-looking strings masked; name = the key (or the header name) the value sits under */
function actMaskDeep(v,name){
  if(typeof v==='string') return actMaskStr(v,name);
  if(Array.isArray(v)) return v.map(x=>actMaskDeep(x,name));
  if(v && typeof v==='object'){
    const nm=typeof v.name==='string' ? v.name : typeof v.key==='string' ? v.key : typeof v.Name==='string' ? v.Name : null;
    return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,actMaskDeep(x,/^(value|Value)$/.test(k) && nm ? nm : k)]));
  }
  return v;
}
/** A value as short text for the log */
function actShow(v,name){
  if(v===undefined) return undefined;
  const m=actMaskDeep(v,name);
  let t=typeof m==='string' ? m : JSON.stringify(m);
  if(t==null) t=String(m);
  return t.length>ACT_VAL ? t.slice(0,ACT_VAL)+`… (${t.length} chars)` : t;
}

/* --- what changed between two snapshots --- */
function actRows(a,b,path,out,name){
  if(a===b) return;
  if(out.list.length>=ACT_ROWS){ if(JSON.stringify(a)!==JSON.stringify(b)) out.more++; return; }
  const oa=a && typeof a==='object', ob=b && typeof b==='object';
  if(oa && ob && Array.isArray(a)===Array.isArray(b)){
    if(Array.isArray(a)){
      if(a.length!==b.length && a.every(x=>typeof x!=='object') && b.every(x=>typeof x!=='object')){ out.list.push({path, before:actShow(a,name), after:actShow(b,name)}); return; }      // a list of plain values: whole
      for(let i=0;i<Math.max(a.length,b.length);i++) actRows(a[i],b[i],`${path}[${i}]`,out,name);
    } else {
      const nm=(typeof b.name==='string' && b.name) || (typeof b.key==='string' && b.key) || (typeof a.name==='string' && a.name) || (typeof a.key==='string' && a.key) || null;
      for(const k of new Set([...Object.keys(a),...Object.keys(b)])) actRows(a[k],b[k],path?`${path}.${k}`:k,out,/^(value|Value)$/.test(k) && nm ? nm : k);
    }
    return;
  }
  if(JSON.stringify(a)===JSON.stringify(b)) return;
  out.list.push({path, before:actShow(a,name), after:actShow(b,name)});
}
const ACT_NODE_SKIP=new Set(['x','y','ctxFrom','size','note']);
const ACT_EDGE_PATH=new Set(['points','route','run','lane']);
const actEdgeKey=e=>e.id || `${e.from}>${e.to}:${e.fromPort??e.port??''}:${e.inPort??''}`;
function actEnvName(id){ if(!id) return '(none)'; const e=typeof envs!=='undefined' && envs.items[id]; return e ? e.name : '(deleted environment)'; }
/** Changes from snapshot text sa to sb: {changes:[{kind, op, id, name, path, before, after}], more, cats:Set} */
function actStateDiff(sa,sb){
  const A=JSON.parse(sa), B=JSON.parse(sb), out={list:[], more:0}, changes=[], cats=new Set();
  const push=c=>{ if(changes.length>=ACT_ROWS){ out.more++; return; } changes.push(c); };
  const nm=(n)=>n ? n.name : '';
  const NA=new Map((A.nodes||[]).map(n=>[n.id,n])), NB=new Map((B.nodes||[]).map(n=>[n.id,n]));
  const added=[...NB.keys()].filter(id=>!NA.has(id)), removed=[...NA.keys()].filter(id=>!NB.has(id)), renamed=new Map();      // new id -> old id
  for(const o of removed){ const a=NA.get(o), c=added.find(id=>!renamed.has(id) && NB.get(id).type===a.type && NB.get(id).x===a.x && NB.get(id).y===a.y); if(c) renamed.set(c,o); }
  const editNode=(a,b)=>{
    if(a.x!==b.x || a.y!==b.y){ cats.add('node.move'); push({kind:'node', op:'move', id:b.id, name:b.name, before:`${a.x},${a.y}`, after:`${b.x},${b.y}`}); }
    if(JSON.stringify(a.size||null)!==JSON.stringify(b.size||null)){ const sz=s=>s ? `${s.w}×${s.h}` : 'default'; cats.add('node.resize'); push({kind:'node', op:'resize', id:b.id, name:b.name, before:sz(a.size), after:sz(b.size)}); }      // docs/node-size.md
    if((a.note||'')!==(b.note||'')){ cats.add('node.note'); push({kind:'node', op:'note', id:b.id, name:b.name, path:'note', before:a.note ? actShow(a.note,'note') : '(none)', after:b.note ? actShow(b.note,'note') : '(none)'}); }      // docs/node-note.md
    const r={list:[], more:0}, strip=n=>Object.fromEntries(Object.entries(n).filter(([k])=>!ACT_NODE_SKIP.has(k) && k!=='id'));
    actRows(strip(a),strip(b),'',r);
    if(r.list.length || r.more) cats.add('node.edit');
    for(const x of r.list) push({kind:'node', op:'edit', id:b.id, name:b.name, path:x.path, before:x.before, after:x.after});
    out.more+=r.more;
  };
  for(const [nid,oid] of renamed){ cats.add('node.edit'); push({kind:'node', op:'rename-id', id:nid, name:nm(NB.get(nid)), before:oid, after:nid}); editNode(NA.get(oid),NB.get(nid)); }
  for(const id of added) if(!renamed.has(id)){ const n=NB.get(id); cats.add('node.add'); push({kind:'node', op:'add', id, name:n.name, after:n.type}); }
  const renamedOld=new Set(renamed.values());
  for(const id of removed) if(!renamedOld.has(id)){ const n=NA.get(id); cats.add('node.delete'); push({kind:'node', op:'remove', id, name:n.name, before:n.type}); }
  for(const [id,b] of NB) if(NA.has(id)) editNode(NA.get(id),b);
  // edges
  const nameOf=id=>nm(NB.get(id)||NA.get(id))||id, eName=e=>`${nameOf(e.from)} → ${nameOf(e.to)}`;
  const EA=new Map((A.edges||[]).map(e=>[actEdgeKey(e),e])), EB=new Map((B.edges||[]).map(e=>[actEdgeKey(e),e]));
  for(const [k,e] of EB) if(!EA.has(k)){ cats.add('edge.connect'); push({kind:'edge', op:'add', id:e.id||k, name:eName(e), after:`${e.from} → ${e.to}`}); }
  for(const [k,e] of EA) if(!EB.has(k)){ cats.add('edge.delete'); push({kind:'edge', op:'remove', id:e.id||k, name:eName(e), before:`${e.from} → ${e.to}`}); }
  for(const [k,b] of EB){
    const a=EA.get(k); if(!a) continue;
    const r={list:[], more:0}; actRows(a,b,'',r); out.more+=r.more;
    for(const x of r.list){
      const head=x.path.split(/[.[]/)[0];
      cats.add(head==='blocked' ? 'edge.block' : head==='style' ? 'edge.style' : /^(label|lbl|lrot)$/.test(head) ? 'edge.label' : ACT_EDGE_PATH.has(head) ? 'edge.reshape' : 'edge.edit');
      push({kind:'edge', op:'edit', id:b.id||k, name:eName(b), path:x.path, before:x.before, after:x.after});
    }
  }
  // groups
  const GA=new Map((A.groups||[]).map(g=>[g.id,g])), GB=new Map((B.groups||[]).map(g=>[g.id,g]));
  for(const [id,g] of GB) if(!GA.has(id)){ cats.add('group'); push({kind:'group', op:'add', id, name:g.name, after:`${(g.nodeIds||[]).length} nodes`}); }
  for(const [id,g] of GA) if(!GB.has(id)){ cats.add('group'); push({kind:'group', op:'remove', id, name:g.name}); }
  for(const [id,b] of GB){ const a=GA.get(id); if(!a) continue; const r={list:[], more:0}; actRows(a,b,'',r); out.more+=r.more; if(r.list.length) cats.add('group'); for(const x of r.list) push({kind:'group', op:'edit', id, name:b.name, path:x.path, before:x.before, after:x.after}); }
  // the picked environment (its name only) and anything else at the top
  if((A.envId||'')!==(B.envId||'')){ cats.add('workflow.env'); push({kind:'workflow', op:'edit', path:'environment', before:actEnvName(A.envId), after:actEnvName(B.envId)}); }
  const skip=new Set(['nodes','edges','groups','envId','view','seq','counters']);
  const r={list:[], more:0}; actRows(Object.fromEntries(Object.entries(A).filter(([k])=>!skip.has(k))),Object.fromEntries(Object.entries(B).filter(([k])=>!skip.has(k))),'',r);
  for(const x of r.list){ cats.add('workflow.edit'); push({kind:'workflow', op:'edit', path:x.path, before:x.before, after:x.after}); }
  return {changes, more:out.more+r.more, cats};
}
const ACT_ORDER=['node.add','node.delete','node.edit','edge.connect','edge.delete','edge.block','edge.label','edge.style','edge.edit','edge.reshape','group','workflow.env','workflow.edit','node.note','node.resize','node.move'];
function actSummary(d){
  const ch=d.changes, q=s=>`"${s}"`, cnt=(k,op)=>ch.filter(c=>c.kind===k && c.op===op);
  const parts=[];
  const add=cnt('node','add'), del=cnt('node','remove'), mv=cnt('node','move'), ed=[...new Map(cnt('node','edit').map(c=>[c.id,c])).values()], rid=cnt('node','rename-id');
  if(add.length) parts.push(add.length===1 ? `Added node ${q(add[0].name)} (${add[0].after})` : `Added ${add.length} nodes`);
  if(del.length) parts.push(del.length===1 ? `Deleted node ${q(del[0].name)}` : `Deleted ${del.length} nodes`);
  if(rid.length) parts.push(rid.length===1 ? `Changed nodeId ${rid[0].before} → ${rid[0].after}` : `Changed ${rid.length} nodeIds`);
  if(ed.length){ const paths=[...new Set(cnt('node','edit').filter(c=>c.id===ed[0].id).map(c=>c.path))]; parts.push(ed.length===1 ? `Edited ${q(ed[0].name)}: ${paths.slice(0,3).join(', ')}${paths.length>3?', …':''}` : `Edited ${ed.length} nodes`); }
  const ea=cnt('edge','add'), er=cnt('edge','remove'), ee=[...new Set(cnt('edge','edit').map(c=>c.id))];
  if(ea.length) parts.push(ea.length===1 ? `Connected ${ea[0].name}` : `Connected ${ea.length} edges`);
  if(er.length) parts.push(er.length===1 ? `Removed edge ${er[0].name}` : `Removed ${er.length} edges`);
  if(ee.length){ const e0=cnt('edge','edit').find(c=>c.id===ee[0]); parts.push(ee.length===1 ? `Edge ${e0.name}: ${[...new Set(cnt('edge','edit').filter(c=>c.id===ee[0]).map(c=>c.path.split(/[.[]/)[0]))].join(', ')}` : `Changed ${ee.length} edges`); }
  const gr=ch.filter(c=>c.kind==='group'); if(gr.length) parts.push(gr.length===1 ? `Group ${q(gr[0].name)}: ${gr[0].op==='edit'?gr[0].path:gr[0].op}` : `Changed groups`);
  const env=ch.find(c=>c.kind==='workflow' && c.path==='environment'); if(env) parts.push(`Environment ${env.before} → ${env.after}`);
  const no=cnt('node','note'); if(no.length) parts.push(no.length===1 ? (no[0].after==='(none)' ? `Deleted the note of ${q(no[0].name)}` : no[0].before==='(none)' ? `Note on ${q(no[0].name)}` : `Edited the note of ${q(no[0].name)}`) : `Notes on ${no.length} nodes`);
  const rs=cnt('node','resize'); if(rs.length) parts.push(rs.length===1 ? `Resized ${q(rs[0].name)} (${rs[0].after})` : `Resized ${rs.length} nodes`);
  if(mv.length && !parts.length) parts.push(mv.length===1 ? `Moved ${q(mv[0].name)}` : `Moved ${mv.length} nodes`);
  else if(mv.length) parts.push(`moved ${mv.length}`);
  if(!parts.length) parts.push('Changed the workflow');
  return parts.slice(0,3).join(' · ')+(parts.length>3?' · …':'');
}

/* --- writing entries --- */
const actWfName=id=>(lib.items[id]&&lib.items[id].name)||'';
/** Name the next step (within 1.5 s): actTag('ai-edit'), actTag('user','arrange','Arrange') */
function actTag(source,type,label){ actNext={source:source||'user', type:type||null, label:label||null, at:Date.now()}; }
function actTake(){ const t=actNext; actNext=null; return t && Date.now()-t.at<1500 ? t : null; }
/** Add one entry. bucket: a workflow id or ACT_GLOBAL */
function actLog(e,bucket){
  bucket=bucket||lib.currentId||ACT_GLOBAL;
  const it={id:'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,6), at:new Date().toISOString(), source:'user', ...e};
  if(bucket!==ACT_GLOBAL){ it.wf=bucket; it.wfName=actWfName(bucket); }
  if(!it.changes) it.changes=[];
  const list=actStore.items[bucket]||(actStore.items[bucket]=[]);
  list.push(it); if(list.length>ACT_MAX) list.splice(0,list.length-ACT_MAX);
  actSaveSoon(); actRenderSoon();
  return it;
}
/** Called by history.js for every undo step (and for undo / redo themselves) */
function actStep(sa,sb,kind){
  if(sa==null || sb==null || sa===sb || !lib.currentId) return;
  let d; try{ d=actStateDiff(sa,sb); }catch(e){ return; }
  const tag=kind ? null : actTake();
  if(!d.changes.length && !d.more) return;
  const cats=[...d.cats].sort((x,y)=>ACT_ORDER.indexOf(x)-ACT_ORDER.indexOf(y));
  let type=kind || (tag && tag.type) || cats[0] || 'workflow.edit';
  if(type==='node.add' && d.changes.filter(c=>c.kind==='node' && c.op==='add').length>1 && !tag) type='node.add-many';
  const sum=actSummary(d), source=tag ? tag.source : 'user';
  const label=kind==='undo' ? 'Undo: '+sum : kind==='redo' ? 'Redo: '+sum : tag && tag.label ? `${tag.label}: ${sum}` : sum;
  const targets=[...new Map(d.changes.filter(c=>c.id && (c.kind==='node' || c.kind==='edge')).map(c=>[c.kind+c.id,{kind:c.kind, id:c.id, name:c.name}])).values()].slice(0,12);
  const list=actStore.items[lib.currentId]||[], last=list[list.length-1];
  // moves of the same nodes close together (several small drags): one entry, first "before", last "after"
  if(type==='node.move' && last && last.type==='node.move' && last.source===source && Date.now()-Date.parse(last.at)<ACT_MERGE_MS
     && last.changes.length===d.changes.length && d.changes.every(c=>c.op==='move' && last.changes.some(o=>o.id===c.id))){
    for(const c of d.changes){ const o=last.changes.find(x=>x.id===c.id); o.after=c.after; }
    last.at=new Date().toISOString(); last.label=sum; actSaveSoon(); actRenderSoon(); return;
  }
  actLog({type, source, label, cats, targets, changes:d.changes, ...(d.more?{more:d.more}:{})});
}

/* --- Agents and Environments tabs: global bucket, checked a moment after the last save --- */
let actAgSnap=null, actAgTimer=0, actEnvSnap=null, actEnvTimer=0;
const actAgNow=()=>{ const m=new Map(); for(const r of Object.values(agents.items)){ try{ m.set(r.id,JSON.stringify(agentToJson(r))); }catch(e){} } return m; };
function actAgFlush(){
  clearTimeout(actAgTimer); actAgTimer=0;
  if(!actAgSnap) return;
  const now=actAgNow(), old=actAgSnap; actAgSnap=now;
  const nameIn=j=>{ try{ const o=JSON.parse(j); return o.Name||o.name||o.DisplayName||''; }catch(e){ return ''; } };
  for(const [id,j] of now){
    if(!old.has(id)){ actLog({type:'agent.create', label:`Agent "${nameIn(j)||id}" created`, targets:[{kind:'agent', id, name:nameIn(j)}], changes:[{kind:'agent', op:'add', id, name:nameIn(j)}]},ACT_GLOBAL); continue; }
    if(old.get(id)===j) continue;
    const r={list:[], more:0}; actRows(JSON.parse(old.get(id)),JSON.parse(j),'',r);
    const nm=nameIn(j)||id;
    actLog({type:'agent.edit', label:`Agent "${nm}": ${[...new Set(r.list.map(x=>x.path.split(/[.[]/)[0]))].slice(0,3).join(', ')}`, targets:[{kind:'agent', id, name:nm}],
      changes:r.list.map(x=>({kind:'agent', op:'edit', id, name:nm, path:x.path, before:x.before, after:x.after})), ...(r.more?{more:r.more}:{})},ACT_GLOBAL);
  }
  for(const [id,j] of old) if(!now.has(id)) actLog({type:'agent.delete', label:`Agent "${nameIn(j)||id}" deleted`, targets:[{kind:'agent', id, name:nameIn(j)}], changes:[{kind:'agent', op:'remove', id, name:nameIn(j)}]},ACT_GLOBAL);
}
/** Environments: names, keys and on / off only. A value change is logged as "value changed", never the value. */
const actEnvNow=()=>{ const m=new Map(); for(const e of Object.values(envs.items)) m.set(e.id,{name:e.name, vars:(e.vars||[]).map(v=>({key:String(v.key||'').trim(), on:v.enabled!==false, h:String(v.value??'')}))}); return m; };
function actEnvFlush(){
  clearTimeout(actEnvTimer); actEnvTimer=0;
  if(!actEnvSnap) return;
  const now=actEnvNow(), old=actEnvSnap; actEnvSnap=now;
  for(const [id,e] of now){
    const o=old.get(id), ch=[];
    if(!o){ actLog({type:'env.create', label:`Environment "${e.name}" created (${e.vars.length} variable${e.vars.length===1?'':'s'})`, targets:[{kind:'env', id, name:e.name}], changes:e.vars.filter(v=>v.key).map(v=>({kind:'env', op:'add', id, name:e.name, path:`vars.${v.key}`}))},ACT_GLOBAL); continue; }
    if(o.name!==e.name) ch.push({kind:'env', op:'edit', id, name:e.name, path:'name', before:o.name, after:e.name});
    const ok=new Map(o.vars.map(v=>[v.key,v])), nk=new Map(e.vars.map(v=>[v.key,v]));
    for(const [k,v] of nk){ if(!k) continue; const p=ok.get(k);
      if(!p) ch.push({kind:'env', op:'add', id, name:e.name, path:`vars.${k}`});
      else { if(p.on!==v.on) ch.push({kind:'env', op:'edit', id, name:e.name, path:`vars.${k}.enabled`, before:p.on?'on':'off', after:v.on?'on':'off'}); if(p.h!==v.h) ch.push({kind:'env', op:'edit', id, name:e.name, path:`vars.${k}.value`, before:'(value not logged)', after:'(changed)'}); } }
    for(const k of ok.keys()) if(k && !nk.has(k)) ch.push({kind:'env', op:'remove', id, name:e.name, path:`vars.${k}`});
    if(ch.length) actLog({type:'env.edit', label:`Environment "${e.name}": ${[...new Set(ch.map(c=>c.path.replace(/\.(value|enabled)$/,'')))].slice(0,3).join(', ')}`, targets:[{kind:'env', id, name:e.name}], changes:ch.slice(0,ACT_ROWS), ...(ch.length>ACT_ROWS?{more:ch.length-ACT_ROWS}:{})},ACT_GLOBAL);
  }
  for(const [id,o] of old) if(!now.has(id)) actLog({type:'env.delete', label:`Environment "${o.name}" deleted`, targets:[{kind:'env', id, name:o.name}], changes:[{kind:'env', op:'remove', id, name:o.name}]},ACT_GLOBAL);
}
{
  const sa=saveAgents; saveAgents=function(){ const r=sa.apply(this,arguments); if(actAgSnap){ clearTimeout(actAgTimer); actAgTimer=setTimeout(actAgFlush,1200); } return r; };
  const se=saveEnvs; saveEnvs=function(){ const r=se.apply(this,arguments); if(actEnvSnap){ clearTimeout(actEnvTimer); actEnvTimer=setTimeout(actEnvFlush,1200); } return r; };
}

/* --- workflows (create, import, duplicate, rename, delete) and backend calls --- */
{
  const nw=newWorkflow; newWorkflow=function(name){ const it=nw.apply(this,arguments); if(it) actLog({type:'workflow.create', label:`Created workflow "${it.name}"`},it.id); return it; };
  const dw=duplicateWorkflow; duplicateWorkflow=function(id){ const before=new Set(Object.keys(lib.items)); const r=dw.apply(this,arguments);
    const nid=Object.keys(lib.items).find(k=>!before.has(k)); if(nid) actLog({type:'workflow.duplicate', label:`Duplicated from "${actWfName(id)}"`, changes:[{kind:'workflow', op:'add', path:'copyOf', after:id}]},nid); return r; };
  const delw=deleteWorkflow; deleteWorkflow=function(id){ const name=actWfName(id), st=lib.items[id]&&lib.items[id].state;
    actLog({type:'workflow.delete', label:`Deleted workflow "${name}"`, changes:[{kind:'workflow', op:'remove', id, name, before:st?`${(st.nodes||[]).length} nodes, ${(st.edges||[]).length} edges`:undefined}]},ACT_GLOBAL);
    delete actStore.items[id]; actSaveSoon(); return delw.apply(this,arguments); };
  const imp=importFromObject; importFromObject=function(obj,name){ const r=imp.apply(this,arguments);
    const list=actStore.items[lib.currentId]||[], last=list[list.length-1];
    const e={type:'workflow.import', source:'import', label:`Imported JSON: ${state.nodes.length} nodes, ${state.edges.length} edges`, changes:[{kind:'workflow', op:'add', path:'nodes', after:String(state.nodes.length)},{kind:'workflow', op:'add', path:'edges', after:String(state.edges.length)}]};
    if(last && last.type==='workflow.create' && Date.now()-Date.parse(last.at)<5000) Object.assign(last,e); else actLog(e);      // the create that the import made is the same act
    actSaveSoon(); actRenderSoon(); return r; };
  const bc=beCall; beCall=async function(method,path,body,opts){
    if(String(method).toUpperCase()==='GET') return bc.apply(this,arguments);
    const p=String(path||''), segs=p.split('/').filter(Boolean), verb=segs.length>2 ? segs[segs.length-1] : segs.length===1 ? 'create' : 'update';
    const area=/^agents?$/.test(segs[0]) ? 'agent' : 'workflow', bucket=area==='agent' ? ACT_GLOBAL : lib.currentId;
    const what=`${method} ${p.split('?')[0]}`;
    const done=(status,err)=>actLog({type:`backend.${area}.${verb}`, label:`Backend ${what} → ${status}${err?' ('+String(err).split('\n')[0].slice(0,120)+')':''}`, source:'user',
      changes:[{kind:'backend', op:String(method).toUpperCase(), path:p.split('?')[0], after:String(status)}]},bucket);
    try{ const r=await bc.apply(this,arguments); done(opts&&opts.stream?'stream':'ok'); return r; }
    catch(e){ if(e.name!=='AbortError'){ const m=/→ (\d{3})/.exec(e.message); done(m?m[1]:'failed', m?null:e.message); } throw e; }
  };
}
/* the name in the top bar and in the Workflows dialog: one entry when the field is left */
let actNameWas=null;
$('#wfName').addEventListener('focus',()=>{ actNameWas=curItem()?.name??null; });
$('#wfName').addEventListener('change',()=>{ const n=curItem()?.name; if(actNameWas!=null && n!=null && n!==actNameWas) actLog({type:'workflow.rename', label:`Renamed "${actNameWas}" → "${n}"`, changes:[{kind:'workflow', op:'edit', path:'name', before:actNameWas, after:n}]}); actNameWas=n??null; });
$('#libList').addEventListener('focusin',ev=>{ if(ev.target.classList && ev.target.classList.contains('nm')) ev.target.dataset.actWas=ev.target.value; });
$('#libList').addEventListener('change',ev=>{
  const t=ev.target; if(!t.classList || !t.classList.contains('nm') || t.dataset.actWas==null) return;
  const it=Object.values(lib.items).find(i=>i.name===t.value); if(!it || t.dataset.actWas===t.value) return;
  actLog({type:'workflow.rename', label:`Renamed "${t.dataset.actWas}" → "${t.value}"`, changes:[{kind:'workflow', op:'edit', path:'name', before:t.dataset.actWas, after:t.value}]},it.id); t.dataset.actWas=t.value;
});
/** Called at the end of boot (main.js): the Agents / Environments tabs as they are now are the starting point */
function actInit(){ actAgSnap=actAgNow(); actEnvSnap=actEnvNow(); }

/* --- reading the log --- */
/** Entries of a scope, oldest first: 'wf' = the open workflow, 'global' = agents / environments / deleted workflows, 'all' */
function actEntries(scope){
  if(scope==='global') return [...(actStore.items[ACT_GLOBAL]||[])];
  if(scope==='all') return Object.values(actStore.items).flat().sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
  return [...(actStore.items[lib.currentId]||[])];
}
/** One entry as one or a few lines of text (AI Review, copy) */
function actLine(e){
  const t=e.at.slice(0,19).replace('T',' ')+'Z';
  const rows=e.changes.slice(0,6).filter(c=>c.path || c.before!=null || c.after!=null).map(c=>`    ${c.kind}${c.id?' '+c.id:''} ${c.op}${c.path?' '+c.path:''}${c.before!=null?' was '+c.before:''}${c.after!=null?' now '+c.after:''}`);
  const more=(e.changes.length>6 ? e.changes.length-6 : 0)+(e.more||0);
  return `- ${t} [${e.type}]${e.source!=='user'?' ('+e.source+')':''} ${e.label}`+(rows.length?'\n'+rows.join('\n'):'')+(more?`\n    … ${more} more change(s)`:'');
}
/** The newest entries of the open workflow for an AI Review prompt, newest last, at most ACT_REVIEW_CHARS. '' when off or empty. */
function actReviewText(){
  if(!actPref.reviewInclude) return '';
  const list=actEntries('wf').slice(-Math.max(1,Math.min(100,actPref.reviewCount|0||30)));
  if(!list.length) return '';
  const lines=[]; let size=0;
  for(let i=list.length-1;i>=0;i--){ const l=actLine(list[i]); if(size+l.length>ACT_REVIEW_CHARS) break; lines.unshift(l); size+=l.length+1; }
  return lines.join('\n');
}

/* --- the 📝 Log dialog --- */
const actDlg=h('div',{id:'act',hidden:''},
  h('div',{class:'shrCard actCard',role:'dialog','aria-label':'Activity log'},
    h('div',{class:'shrHead'},h('b',{},'Activity log'),h('button',{class:'btn',id:'actClose',title:'Close (Esc)'},'×')),
    h('div',{class:'actTools'},
      h('select',{id:'actScope','aria-label':'Which log'},h('option',{value:'wf'},'This workflow'),h('option',{value:'global'},'Agents, environments, deleted workflows'),h('option',{value:'all'},'Everything')),
      h('select',{id:'actType','aria-label':'Action type'}),
      h('select',{id:'actSource','aria-label':'Who did it'}),
      h('input',{id:'actSearch',type:'search',placeholder:'Search…',spellcheck:'false'})),
    h('div',{id:'actList'}),
    h('div',{class:'shrFoot'},h('span',{id:'actCount',class:'note'}),h('span',{class:'sp'}),
      h('button',{class:'btn danger',id:'actClear',title:'Delete the entries of the log shown (This workflow / Agents… / Everything)'},'Clear'),
      h('button',{class:'btn',id:'actCopy',title:'Copy the entries shown as text'},'Copy text'),
      h('button',{class:'btn primary',id:'actExport',title:'Download the entries shown as JSON'},'Export JSON'))));
document.body.append(actDlg);
const actOpenSet=new Set();
let actRenderTimer=0;
const actRenderSoon=()=>{ if(!actDlg.hidden && !actRenderTimer) actRenderTimer=setTimeout(()=>{ actRenderTimer=0; actRender(); },150); };
function actFiltered(){
  const scope=$('#actScope').value, ty=$('#actType').value, so=$('#actSource').value, q=$('#actSearch').value.trim().toLowerCase();
  return actEntries(scope).filter(e=>(!ty || e.type===ty || e.type.startsWith(ty+'.')) && (!so || e.source===so)
    && (!q || (e.label+' '+e.type+' '+e.changes.map(c=>[c.id,c.name,c.path,c.before,c.after].join(' ')).join(' ')).toLowerCase().includes(q)));
}
function actFillSelect(sel,values,all){
  const cur=sel.value; sel.textContent='';
  sel.append(h('option',{value:''},all),...values.map(v=>h('option',{value:v},v)));
  sel.value=values.includes(cur) ? cur : '';
}
const actTime=iso=>{ const d=new Date(iso); return d.toLocaleString('en-GB',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}); };
function actRender(){
  if(actDlg.hidden) return;
  const all=actEntries($('#actScope').value);
  const types=[...new Set(all.flatMap(e=>{ const p=e.type.split('.'); return p.length>1 ? [p[0],e.type] : [e.type]; }))].sort();
  actFillSelect($('#actType'),types,'All actions'); actFillSelect($('#actSource'),[...new Set(all.map(e=>e.source))].sort(),'Anyone');
  const list=actFiltered(), box=$('#actList'), top=box.scrollTop; box.textContent='';
  $('#actCount').textContent=`${list.length} of ${all.length} entr${all.length===1?'y':'ies'}`;
  if(!list.length){ box.append(h('p',{class:'note',style:'padding:22px;text-align:center'},all.length?'No entries match.':'Nothing logged yet. Changes on the canvas, in the panels and in the Agents / Environments tabs appear here.')); return; }
  for(const e of list.slice(-400).reverse()){
    const open=actOpenSet.has(e.id), more=(e.more||0);
    const row=h('div',{class:'actRow'+(open?' open':'')},
      h('div',{class:'actHead',onclick:()=>{ open ? actOpenSet.delete(e.id) : actOpenSet.add(e.id); actRender(); }},
        h('span',{class:'actTime'},actTime(e.at)),
        h('span',{class:'actType'},e.type),
        e.source!=='user' ? h('span',{class:'actSrc'},e.source) : null,
        h('span',{class:'actLabel'},e.label),
        $('#actScope').value!=='wf' && e.wfName ? h('small',{class:'note'},'· '+e.wfName) : null));
    if(open){
      const t=h('table',{class:'actTbl'},h('tr',{},h('th',{},'What'),h('th',{},'Field'),h('th',{},'Before'),h('th',{},'After')));
      for(const c of e.changes) t.append(h('tr',{},
        h('td',{},`${c.kind} ${c.op}`,c.name||c.id ? h('div',{class:'note'},[c.name,c.id&&c.id!==c.name?`(${c.id})`:''].filter(Boolean).join(' ')) : null),
        h('td',{},c.path?h('code',{},c.path):''), h('td',{class:'del'},c.before??''), h('td',{class:'add'},c.after??'')));
      row.append(e.changes.length ? t : h('div',{class:'note'},'No details.'));
      if(more) row.append(h('div',{class:'note'},`… ${more} more change(s) not kept`));
      if(e.targets && e.targets.some(x=>x.kind==='node' && byId(x.id)) && e.wf===lib.currentId)
        row.append(h('div',{class:'jsonbar'},...e.targets.filter(x=>x.kind==='node' && byId(x.id)).slice(0,6).map(x=>h('button',{class:'btn sm',type:'button',onclick:()=>{ closeAct(); revGoto(x.id); }},'Show '+(byId(x.id).name)))));
    }
    box.append(row);
  }
  box.scrollTop=top;
}
function openAct(){ actAgFlush(); actEnvFlush(); histSettle(); actDlg.hidden=false; actRender(); $('#actSearch').focus(); }
function closeAct(){ actDlg.hidden=true; }
function actExport(){
  const list=actFiltered(), sc=$('#actScope').value, name=sc==='wf' ? (curItem()?.name||'workflow') : sc;
  const data={app:'Workflow Builder', kind:'activity-log', version:1, exportedAt:new Date().toISOString(), scope:sc,
    workflow:sc==='wf' ? {id:lib.currentId, name:curItem()?.name||''} : undefined,
    note:'Environment values and secret-looking values are not in the log (masked as •••).', entries:list};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download=`activity-${String(name).replace(/[^\w.-]+/g,'_').slice(0,60)}-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  toast(`✓ Exported ${list.length} entr${list.length===1?'y':'ies'}`,'ok');
}
let actClearArmed=0;
$('#actClose').onclick=closeAct;
$('#actExport').onclick=actExport;
$('#actCopy').onclick=async()=>{ const t=actFiltered().map(actLine).join('\n'); if(await copyText(t)) toast('✓ Copied','ok'); };
$('#actClear').onclick=()=>{
  const b=$('#actClear');
  if(!actClearArmed){ b.textContent='Clear for sure?'; b.classList.add('armed'); actClearArmed=setTimeout(()=>{ actClearArmed=0; b.textContent='Clear'; b.classList.remove('armed'); },3000); return; }
  clearTimeout(actClearArmed); actClearArmed=0; b.textContent='Clear'; b.classList.remove('armed');
  const sc=$('#actScope').value;
  if(sc==='all') actStore.items={}; else if(sc==='global') delete actStore.items[ACT_GLOBAL]; else delete actStore.items[lib.currentId];
  actOpenSet.clear(); actPersist(); actRender(); toast('Activity log cleared');
};
for(const id of ['actScope','actType','actSource']) $('#'+id).addEventListener('change',actRender);
$('#actSearch').addEventListener('input',actRender);
actDlg.addEventListener('pointerdown',e=>{ if(e.target===actDlg) closeAct(); });
actDlg.addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); closeAct(); } else e.stopPropagation(); });
$('#btnLog').onclick=openAct;
