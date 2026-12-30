/* ===================== Share link: the whole workflow packed into one URL (docs/share-link.md) =====================
 * Share (top bar) packs the open workflow into the part of the URL after "#": `#wf=` + a letter + base64url.
 *   z = the JSON compressed with deflate-raw (CompressionStream), j = plain JSON (a browser without CompressionStream).
 * The part after "#" never reaches a server: GitHub Pages only sees the page address. Opening the link on another
 * device decodes it and asks before it adds the workflow to that device's list, as a new workflow.
 * In the link: the editor state (nodes with their config, edges, positions, groups, labels, view, counters) and the
 * agents the Agent nodes point at (Agents tab JSON). Not in the link: environments (no definitions, no values, the
 * picked environment is dropped), Backend settings (wf-backend-v1), AI settings (wf-llm-v1), run samples, undo history. */
const SHARE_PARAM='wf';
const SHARE_APP='workflow-builder';
const SHARE_VER=1;
const SHARE_PAGES='https://minhdua-coder.github.io/Workflow-Builder/';      // the address used when the page is opened from disk (file://)
const SHARE_LONG=8000;          // longer links may be cut by chat apps and mail clients
const SHARE_MAX=1900000;        // about the most a browser address bar takes (Chrome: 2 MB)

/* --- bytes <-> base64url --- */
function shareB64(bytes){
  let s=''; for(let i=0;i<bytes.length;i+=0x8000) s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function shareUnB64(str){
  if(!/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('the link has characters that do not belong in it (was it cut or changed?)');
  const s=atob(str.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((str.length+3)%4));
  const b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i);
  return b;
}
async function shareStream(bytes,squeeze){
  const t=squeeze ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(t)).arrayBuffer());
}
/** object → the code after "#wf=" */
async function shareEncode(obj){
  const raw=new TextEncoder().encode(JSON.stringify(obj));
  if(typeof CompressionStream==='function'){ try{ return 'z'+shareB64(await shareStream(raw,true)); }catch(e){} }
  return 'j'+shareB64(raw);
}
/** the code after "#wf=" → the checked object. Throws an Error with a message for the user. */
async function shareDecode(code){
  code=String(code||'').trim();
  const kind=code[0], body=code.slice(1);
  if(kind!=='z' && kind!=='j') throw new Error('this is not a Workflow Builder share link');
  if(!body) throw new Error('the link is empty');
  let bytes;
  try{ bytes=shareUnB64(body); }catch(e){ throw new Error(e.message.startsWith('the link') ? e.message : 'the link is damaged (was it cut or changed?)'); }
  if(kind==='z'){
    if(typeof DecompressionStream!=='function') throw new Error('this browser cannot open compressed links. Update it (Chrome 80+, Safari 16.4+, Firefox 113+) and open the link again');
    try{ bytes=await shareStream(bytes,false); }catch(e){ throw new Error('the link is damaged or cut off (it could not be unpacked). Ask for the link again, or for an Export JSON file'); }
  }
  let obj;
  try{ obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }catch(e){ throw new Error('the link is damaged (its content is not readable)'); }
  if(!isObj(obj) || obj.app!==SHARE_APP) throw new Error('this is not a Workflow Builder share link');
  if(!(Number(obj.v)>=1)) throw new Error('the link has no version');
  if(Number(obj.v)>SHARE_VER) throw new Error(`the link was made by a newer Workflow Builder (format ${obj.v}). Reload the page (Ctrl+F5) and open it again`);
  if(!validState(obj.state)) throw new Error('the link holds no workflow (no Start node)');
  obj.agents=Array.isArray(obj.agents) ? obj.agents : [];
  obj.name=strOr(obj.name).trim().slice(0,80) || 'Shared workflow';
  return obj;
}
/** short fingerprint of a link, to notice a link that was opened before on this device */
function shareKey(code){ let h=0x811c9dc5; for(let i=0;i<code.length;i++){ h^=code.charCodeAt(i); h=Math.imul(h,0x01000193); } return (h>>>0).toString(36)+'.'+code.length.toString(36); }

/* --- what goes into the link --- */
const shareAgentIds=st=>[...new Set(((st&&st.nodes)||[]).filter(n=>n.type==='agent' && n.meta && String(n.meta.agentId||'').trim()).map(n=>String(n.meta.agentId).trim().toLowerCase()))];
function sharePayload(){
  save(true);
  const st=JSON.parse(JSON.stringify(state));
  delete st.envId;      // environments stay on each device (anh Đua, 30 Dec 2026): not the picked one either
  const ids=shareAgentIds(st), ags=ids.map(agFind).filter(Boolean).map(agentToJson);
  return {payload:{app:SHARE_APP, v:SHARE_VER, name:curItem()?.name||'Workflow', created:new Date().toISOString(), state:st, agents:ags},
    missing:ids.length-ags.length};
}
const shareBase=()=>location.protocol==='file:' ? SHARE_PAGES : location.origin+location.pathname;
const fmtKb=n=>n<1024 ? n+' B' : (n/1024).toFixed(n<10240?1:0)+' KB';

/* --- Share dialog --- */
let shareLink='';
async function openShare(){
  flushAgentSync();
  const {payload,missing}=sharePayload();
  const raw=JSON.stringify(payload).length;
  const code=await shareEncode(payload);
  shareLink=shareBase()+'#'+SHARE_PARAM+'='+code;
  const nA=payload.agents.length, st=payload.state;
  $('#shrWhat').textContent=`"${payload.name}": ${st.nodes.length} nodes, ${st.edges.length} edges`+((st.groups||[]).length?`, ${st.groups.length} group(s)`:'')+(nA?`, ${nA} agent(s) its Agent nodes use`:'')+'.';
  $('#shrText').value=shareLink;
  const len=shareLink.length, msg=$('#shrMsg'), lines=[];
  lines.push(`Link: ${len.toLocaleString('en-US')} characters (workflow ${fmtKb(raw)}${code[0]==='z'?', compressed':', not compressed: this browser has no CompressionStream'}).`);
  if(missing) lines.push(`${missing} Agent node(s) point at an agent that is not in the Agents tab, so it is not in the link.`);
  if(location.protocol==='file:') lines.push(`This page is opened from disk, so the link opens the site ${SHARE_PAGES}`);
  let warn=false;
  if(len>SHARE_MAX){ warn=true; lines.push('Too long for a browser address bar: use Export JSON to send this workflow.'); $('#shrCopy').disabled=true; }
  else { $('#shrCopy').disabled=false; if(len>SHARE_LONG){ warn=true; lines.push(`Long link: some chat apps and mail clients cut links over about ${SHARE_LONG.toLocaleString('en-US')} characters. If it does not open on the other device, send it as a file (Download .txt) or use Export JSON.`); } }
  msg.textContent=lines.join('\n'); msg.classList.toggle('warn',warn);
  $('#shr').hidden=false; $('#shrCopy').focus();
}
function closeShare(){ $('#shr').hidden=true; }
async function shareCopy(){
  const ta=$('#shrText');
  try{ await navigator.clipboard.writeText(shareLink); }
  catch(e){ ta.focus(); ta.select(); try{ if(!document.execCommand('copy')) throw e; }catch(e2){ toast('Could not copy: select the link and copy it by hand','err'); return; } }
  toast(`✓ Link copied (${shareLink.length.toLocaleString('en-US')} characters)`,'ok');
}
function shareDownload(){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([shareLink+'\n'],{type:'text/plain'}));
  a.download=(curItem()?.name||'workflow').replace(/[^\w\- ]+/g,'_').trim()+' - share link.txt'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

/* --- opening a link --- */
let shareIn=null;      // {obj, key, agents:{add:[], same:[], differ:[], bad:0}}
/** Agents in the link compared with this device's Agents tab */
function shareAgentPlan(list){
  const plan={add:[],same:[],differ:[],bad:0};
  for(const j of list){
    let n; try{ n=normalizeAgent(j); }catch(e){ plan.bad++; continue; }
    if(!n.id){ plan.bad++; continue; }
    const old=agents.items[n.id];
    if(!old) plan.add.push(n);
    else if(JSON.stringify(agentToJson(old))===JSON.stringify(agentToJson({id:n.id,def:n.def,extra:n.extra}))) plan.same.push(n);
    else plan.differ.push(n);
  }
  return plan;
}
const shareClearHash=()=>{ if(location.hash){ try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){ location.hash=''; } } };
/** Called at start-up and when the address changes: a "#wf=" link opens the dialog */
async function checkShareLink(){
  const m=/^#wf=(.*)$/s.exec(location.hash||'');
  if(!m) return false;
  let code=m[1]; try{ code=decodeURIComponent(code); }catch(e){}
  shareClearHash();      // reloading the page must not ask again
  let obj;
  try{ obj=await shareDecode(code); }
  catch(e){ toast('Could not open the shared link: '+e.message,'err'); return false; }
  const key=shareKey(code), plan=shareAgentPlan(obj.agents);
  shareIn={obj,key,plan};
  const st=obj.state, seen=Object.values(lib.items).find(it=>it.sharedKey===key);
  $('#shrInWhat').textContent=`"${obj.name}": ${st.nodes.length} nodes, ${st.edges.length} edges`+((st.groups||[]).length?`, ${st.groups.length} group(s)`:'')+(obj.agents.length?`, ${obj.agents.length} agent(s)`:'')+'.';
  const box=$('#shrInAgents'); box.textContent='';
  if(plan.add.length) box.append(h('div',{},`${plan.add.length} agent(s) will be added to the Agents tab: ${plan.add.map(n=>n.def.Identity.DisplayName||n.def.Identity.SchemaName||n.id).join(', ')}.`));
  if(plan.same.length) box.append(h('div',{},`${plan.same.length} agent(s) are already here, the same as in the link.`));
  if(plan.differ.length) box.append(
    h('div',{},`${plan.differ.length} agent(s) are already here with other content: ${plan.differ.map(n=>agName(agents.items[n.id])).join(', ')}.`),
    h('label',{class:'shr-opt'}, h('input',{type:'checkbox',id:'shrInReplace'}), ' Replace my copy with the one in the link (Agent nodes in my other workflows that use it follow it too). Unticked: I keep my copy.'));
  if(plan.bad) box.append(h('div',{class:'warn'},`${plan.bad} agent(s) in the link could not be read and are skipped.`));
  box.hidden=!box.childElementCount;
  const prev=$('#shrInSeen');
  prev.hidden=!seen;
  if(seen){ $('#shrInSeenName').textContent=seen.name; $('#shrInOpenOld').onclick=()=>{ closeShareIn(); if(seen.id!==lib.currentId) openWorkflow(seen.id); else toast(`"${seen.name}" is already open`,'ok'); }; }
  $('#shrIn').hidden=false; $('#shrInGo').focus();
  return true;
}
function closeShareIn(){ $('#shrIn').hidden=true; shareIn=null; }
/** Add the shared workflow to this device's list as a new workflow and open it. The open workflow is saved first and stays as it is. */
function shareOpen(){
  if(!shareIn) return;
  const {obj,key,plan}=shareIn, replace=!!($('#shrInReplace')&&$('#shrInReplace').checked);
  closeShareIn();
  if(lib.currentId) save(true);
  // agents first, so the Agents tab knows them when the workflow opens
  for(const n of plan.add) agents.items[n.id]=mkRec(n.id,n);
  if(replace) for(const n of plan.differ){ const old=agents.items[n.id]; agents.items[n.id]=mkRec(n.id,n,old&&old.created); }
  if(plan.add.length || (replace && plan.differ.length)){ saveAgents(); renderAgentsUI(); }
  const used=new Set(Object.values(lib.items).map(i=>i.name));
  let name=obj.name; for(let i=1; used.has(name); i++) name=`${obj.name} (shared${i>1?' '+i:''})`;
  const st=JSON.parse(JSON.stringify(obj.state)); delete st.envId;
  upgradeState(st);
  const id=uid(), now=Date.now();
  lib.items[id]={id, name, created:now, updated:now, state:st, sharedKey:key};
  activate(id);
  if(replace) for(const n of plan.differ) syncAgentNodes(agents.items[n.id]);      // after the new workflow is in the list, so its nodes follow too
  fit(); save(true); histReset();
  actLog({type:'workflow.import', source:'share', label:`Opened from a share link: ${state.nodes.length} nodes, ${state.edges.length} edges`},id);      // js/activity-log.js
  toast(`✓ Opened the shared workflow as "${name}"\n${state.nodes.length} nodes, ${state.edges.length} edges`+(plan.add.length?`\n${plan.add.length} agent(s) added to the Agents tab`:'')+(plan.differ.length?`\n${plan.differ.length} agent(s) ${replace?'replaced by the link':'kept as they were on this device'}`:''),'ok');
}

$('#btnShare').onclick=()=>{ openShare().catch(e=>toast('Could not make the link: '+e.message,'err')); };
$('#shrClose').onclick=closeShare; $('#shrDone').onclick=closeShare;
$('#shrCopy').onclick=shareCopy;
$('#shrDownload').onclick=shareDownload;
$('#shr').addEventListener('pointerdown',e=>{ if(e.target.id==='shr') closeShare(); });
$('#shr').addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); closeShare(); } });
$('#shrInClose').onclick=closeShareIn; $('#shrInCancel').onclick=closeShareIn;
$('#shrInGo').onclick=shareOpen;
$('#shrIn').addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); closeShareIn(); } });
window.addEventListener('hashchange',()=>{ checkShareLink(); });      // a link pasted into a tab that already has the page open
