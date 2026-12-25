/* ===================== Environments tab =====================
   Environments, like Postman's: a name and a list of variables (key, value, on / off). They are kept in this browser only
   (localStorage ENV_KEY), never in the workflow JSON.
   Each workflow picks one environment in the top bar (state.envId: saved with the workflow, part of undo, not exported).
   In any text of any node, {{$key}} is replaced by the value of the picked environment when the JSON is exported
   (Export dialog: what it shows, Copy JSON and Download .json), so the backend never sees {{$…}}. Spec: docs/environments.md */
const ENV_KEY='workflow-builder-envs-v1';
const ENV_REF_RE=/\{\{\s*\$([A-Za-z_][\w.\-]*)\s*\}\}/g;      // {{$baseUrl}}, {{ $api.key }}
const ENV_KEY_RE=/^[A-Za-z_][\w.\-]*$/;
let envs={items:{}}, envSelId=null;

const envUid=()=>'env-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const envList=()=>Object.values(envs.items).sort((a,b)=>a.name.localeCompare(b.name));
const curEnv=()=>state.envId ? envs.items[state.envId]||null : null;
/** key → value of the variables that are on. When a key is listed twice, the first row counts (the editor marks the other). */
function envMap(env){
  const m=new Map();
  if(env) for(const v of env.vars){ const k=v.key.trim(); if(v.enabled!==false && k && !m.has(k)) m.set(k,String(v.value??'')); }
  return m;
}
/** A value written as a JSON list or object (["a","b"], {"k":1}) → that list / object; anything else → undefined (stays text).
    Plain numbers, true / false, null and "quoted" strings are left as text on purpose (docs/environments.md). */
function envJson(v){
  const t=String(v??'').trim();
  if(!/^[\[{]/.test(t)) return undefined;
  try{ const x=JSON.parse(t); return x && typeof x==='object' ? x : undefined; }catch(e){ return undefined; }
}
const envLooksJson=v=>/^[\[{]/.test(String(v??'').trim());
/** the key when the whole string is one placeholder and nothing else ("{{$list}}", "{{ $list }}"), else null */
const envOnlyRef=s=>{ const m=/^\{\{\s*\$([A-Za-z_][\w.\-]*)\s*\}\}$/.exec(String(s).trim()); return m ? m[1] : null; };
/** Every {{$key}} of every string (and object key) of a JSON value replaced by the environment's value.
    A string that is exactly one {{$key}} whose value is a JSON list / object gets that list / object (its real type, no quotes);
    inside a list, such an item whose value is a JSON list is replaced by that list's items (so an "in" condition gets a flat list).
    Everything else is filled in as text. Returns {value, used, missing}: the keys filled in, the keys left as they were. */
function resolveEnv(data,env){
  const m=envMap(env), used=new Set(), missing=new Set();
  const str=s=>s.replace(ENV_REF_RE,(all,k)=>{ if(m.has(k)){ used.add(k); return m.get(k); } missing.add(k); return all; });
  const typed=s=>{ const k=envOnlyRef(s); if(k==null || !m.has(k)) return undefined; const x=envJson(m.get(k)); if(x!==undefined) used.add(k); return x; };
  const walk=v=>{
    if(typeof v==='string'){ const x=typed(v); return x!==undefined ? x : str(v); }
    if(Array.isArray(v)) return v.flatMap(e=>{ if(typeof e==='string'){ const x=typed(e); if(Array.isArray(x)) return x; if(x!==undefined) return [x]; } return [walk(e)]; });
    if(v && typeof v==='object') return Object.fromEntries(Object.entries(v).map(([k,x])=>[str(k),walk(x)]));
    return v;
  };
  return {value:walk(data), used, missing};
}
const envKeysIn=text=>{ const s=new Set(); String(text).replace(ENV_REF_RE,(a,k)=>{ s.add(k); return a; }); return s; };
/** Validate: every {{$key}} of a node that the picked environment cannot fill (docs/environments.md) */
function envIssues(){
  const env=curEnv(), m=envMap(env), out=[];
  for(const n of state.nodes){
    let keys; try{ keys=envKeysIn(JSON.stringify(nodeToJson(n))); }catch(e){ continue; }
    for(const k of keys){
      if(m.has(k)) continue;
      const off=env && env.vars.some(v=>v.key.trim()===k);
      out.push({n,msg: state.envId && !env ? `{{$${k}}}: the environment picked for this workflow was deleted — pick another one in the top bar`
        : !env ? `{{$${k}}}: no environment is picked for this workflow (top bar), so it stays as it is in the export`
        : off ? `{{$${k}}} is switched off in environment "${env.name}"`
        : `{{$${k}}} is not defined in environment "${env.name}"`});
    }
    if(!env) continue;
    // a field that is only {{$key}} and a value that starts like JSON but does not parse: it would go in as text
    const bad=new Set(), walk=v=>{ if(typeof v==='string'){ const k=envOnlyRef(v); if(k!=null && m.has(k) && envLooksJson(m.get(k)) && envJson(m.get(k))===undefined) bad.add(k); }
      else if(v && typeof v==='object') Object.values(v).forEach(walk); };
    try{ walk(nodeToJson(n)); }catch(e){}
    for(const k of bad) out.push({n,msg:`{{$${k}}}: its value in "${env.name}" starts like JSON but is not valid JSON, so it goes into the export as text. Write a list as ["a","b"] (double quotes)`});
    // in / notIn with a placeholder whose value is not a JSON list: the list gets one item, the text
    for(const c of (n.meta && typeof conditionLists==='function' ? conditionLists(n.meta).flat() : [])){
      if(!c || (c.operator!=='in' && c.operator!=='notIn')) continue;
      const k=envOnlyRef(c.value);
      if(k==null || !m.has(k) || bad.has(k) || Array.isArray(envJson(m.get(k)))) continue;
      out.push({n,msg:`{{$${k}}} in a "${c.operator}" condition: its value in "${env.name}" is not a JSON list, so the list gets one item, the whole text. Write it as ["a","b","c"]`});
    }
  }
  return out;
}

/* --- storage --- */
function saveEnvs(){
  try{ localStorage.setItem(ENV_KEY,JSON.stringify({items:envs.items})); }
  catch(e){ toast('Could not save environments to the browser (storage is blocked or full).\nUse "Export all" to keep a copy.','err'); }
  updateEnvCount(); renderEnvPick();
}
function loadEnvs(){
  try{
    const raw=JSON.parse(localStorage.getItem(ENV_KEY));
    for(const r of Object.values(raw&&raw.items||{})){ try{ const e=normalizeEnv(r); envs.items[e.id]=e; }catch(err){} }
  }catch(e){}
  envSelId=envList()[0]?.id||null;
}
const updateEnvCount=()=>{ const c=Object.keys(envs.items).length; $('#envCount').textContent=c?`(${c})`:''; };
/** number of saved workflows that picked this environment */
const envRefs=id=>Object.values(lib.items).filter(it=>(it.id===lib.currentId ? state : it.state||{}).envId===id).length;

/* --- JSON in / out (Postman environment format, so Postman exports can be imported as they are) --- */
/** One environment from JSON: {id?, name, values:[{key, value, enabled?}]} (Postman) · values / variables as an object {key: value} · our own stored record {vars:[…]} */
function normalizeEnv(j){
  if(!isObj(j)) throw new Error('An environment must be a JSON object');
  if(Array.isArray(j.nodes) || j.workflowDefinition) throw new Error('This looks like a workflow, not an environment — use Import JSON in the Workflow tab');
  const raw=j.vars ?? ci(j,'values') ?? ci(j,'variables') ?? [];
  const rows=Array.isArray(raw) ? raw : isObj(raw) ? Object.entries(raw).map(([key,value])=>({key,value})) : null;
  if(!rows) throw new Error('"values" must be an array of {key, value} or an object');
  const vars=rows.filter(isObj).map(v=>({key:strOr(ci(v,'key')), value:typeof ci(v,'value')==='string' ? ci(v,'value') : ci(v,'value')==null ? '' : JSON.stringify(ci(v,'value')), enabled:ci(v,'enabled')!==false}));
  const name=strOr(ci(j,'name')).trim()||'Environment';
  const id=strOr(ci(j,'id')).trim()||envUid();
  return {id, name, vars, created:j.created||Date.now(), updated:j.updated||Date.now()};
}
const envToJson=e=>({id:e.id, name:e.name, values:e.vars.map(v=>({key:v.key, value:v.value, type:'default', enabled:v.enabled!==false})), _postman_variable_scope:'environment'});
/** Import one environment, an array, or { environments:[…] }. The same id as an existing environment replaces it. */
function importEnvs(obj){
  const arr=Array.isArray(obj) ? obj : isObj(obj) && Array.isArray(obj.environments) ? obj.environments : [obj];
  if(!arr.length) throw new Error('No environments found in the JSON');
  const norm=arr.map((e,i)=>{ try{ return normalizeEnv(e); }catch(err){ throw new Error(arr.length>1?`Environment #${i+1}: ${err.message}`:err.message); } });
  let added=0, updated=0;
  for(const e of norm){ const old=envs.items[e.id]; if(old){ e.created=old.created; updated++; } else added++; e.updated=Date.now(); envs.items[e.id]=e; envSelId=e.id; }
  saveEnvs(); setTab('envs');
  toast(`✓ Imported ${norm.length} environment(s): ${added} new`+(updated?`, ${updated} replaced (same id)`:''),'ok');
}

/* --- picker in the top bar: the environment of the open workflow --- */
const ENV_MANAGE='__manage';
function renderEnvPick(){
  const s=$('#envPick'); if(!s) return;
  const id=state.envId||'', list=envList();
  s.textContent='';
  s.append(h('option',{value:''},'No environment'));
  if(id && !envs.items[id]) s.append(h('option',{value:id},'⚠ Deleted environment'));
  for(const e of list) s.append(h('option',{value:e.id},'Env: '+e.name));
  s.append(h('option',{value:ENV_MANAGE},'Manage environments…'));
  s.value=id;
  s.classList.toggle('on',!!curEnv()); s.classList.toggle('bad',!!id && !envs.items[id]);
  if(typeof envHlRefresh==='function') envHlRefresh();      // colours of {{$key}} in the node panel (js/env-highlight.js)
  s.title=curEnv() ? `Environment "${curEnv().name}": its values fill {{$…}} when this workflow is exported` : 'Pick the environment whose values fill {{$…}} when this workflow is exported';
}
$('#envPick').addEventListener('change',e=>{
  const v=e.target.value;
  if(v===ENV_MANAGE){ renderEnvPick(); if(state.envId && envs.items[state.envId]) envSelId=state.envId; setTab('envs'); return; }
  if(v) state.envId=v; else delete state.envId;
  renderEnvPick(); save();
  toast(v ? `This workflow now uses environment "${envs.items[v]?.name}"` : 'This workflow uses no environment: {{$…}} stay as they are in the export');
});

/* --- tab: list --- */
function renderEnvsUI(){ updateEnvCount(); renderEnvItems(); renderEnvEditor(); }
function renderEnvItems(){
  const box=$('#envItems'); box.textContent='';
  const list=envList();
  if(!list.length) box.append(h('div',{class:'agempty',style:'white-space:pre-line'},'No environments yet.\nClick “＋ New environment” or “Import JSON”.'));
  for(const e of list){
    const n=e.vars.filter(v=>v.key.trim()).length, inUse=e.id===state.envId;
    box.append(h('div',{class:'agcard'+(e.id===envSelId?' on':''),onclick:()=>{ envSelId=e.id; renderEnvItems(); renderEnvEditor(); }},
      h('b',{},e.name), h('small',{},`${n} variable(s)`+(inUse?' · used by the open workflow':''))));
  }
}
$('#envNew').onclick=()=>{
  const used=new Set(Object.values(envs.items).map(e=>e.name)); let i=1; while(used.has(i===1?'New environment':`New environment ${i}`)) i++;
  const e={id:envUid(), name:i===1?'New environment':`New environment ${i}`, vars:[{key:'',value:'',enabled:true}], created:Date.now(), updated:Date.now()};
  envs.items[e.id]=e; envSelId=e.id; saveEnvs(); renderEnvsUI();
  const f=$('#envEditor [data-first]'); if(f){ f.focus(); f.select(); }
};
$('#envImport').onclick=()=>openImp('env');
$('#envExportAll').onclick=()=>{
  const list=envList();
  if(!list.length) return toast('There are no environments to export','err');
  showExp('Export all environments (JSON array)',JSON.stringify(list.map(envToJson),null,2),`${list.length} environment(s) · ⚠ values are in plain text`,'environments');
};

/* --- tab: editor --- */
function envTouch(e){ e.updated=Date.now(); saveEnvs(); }
function renderEnvEditor(){
  const box=$('#envEditor'), st=box.scrollTop; box.textContent='';
  if(!document.body.classList.contains('tab-envs')) return;
  const e=envs.items[envSelId];
  if(!e){ box.append(h('div',{class:'agempty',style:'white-space:pre-line;padding-top:80px'},'Select an environment on the left, or create a new one.\nWrite {{$key}} in any node field; Export fills in the value of the environment that the workflow picks.')); return; }
  const name=h('input',{type:'text',class:'envname',value:e.name,spellcheck:'false',maxlength:80,title:'Rename the environment'}); name.dataset.first='1';
  name.addEventListener('input',()=>{ e.name=name.value; envTouch(e); renderEnvItems(); });
  name.addEventListener('change',()=>{ if(!name.value.trim()){ e.name=name.value='Environment'; envTouch(e); renderEnvItems(); } });

  const rows=h('tbody');
  const marks=()=>{      // invalid and repeated keys
    const seen=new Set();
    [...rows.children].forEach((tr,i)=>{
      const v=e.vars[i], k=v.key.trim(), inp=tr.querySelector('.k'), msg=tr.querySelector('.envmsg');
      const bad=k && !ENV_KEY_RE.test(k), dup=k && seen.has(k); if(k) seen.add(k);
      inp.classList.toggle('invalid',!!(bad||dup));
      msg.textContent=bad ? 'Use letters, digits, _ . - (start with a letter or _)' : dup ? 'Listed above already — this row is not used' : '';
      tr.classList.toggle('off',v.enabled===false);
    });
  };
  const addRow=v=>{
    const on=h('input',{type:'checkbox',checked:v.enabled!==false,title:'On: used when exporting. Off: kept here but not filled in'});
    const k=h('input',{type:'text',class:'k',value:v.key,placeholder:'baseUrl',spellcheck:'false',autocomplete:'off'});
    const val=h('input',{type:'text',class:'v',value:v.value,placeholder:'https://api.example.com',spellcheck:'false',autocomplete:'off'});
    const ref=h('code',{class:'envref',title:'Click to copy'});
    const showRef=()=>{ ref.textContent=v.key.trim() ? `{{$${v.key.trim()}}}` : ''; };
    ref.addEventListener('click',async()=>{ if(ref.textContent && await copyText(ref.textContent)) toast(`✓ ${ref.textContent} copied — paste it into a node field`,'ok'); });
    on.addEventListener('change',()=>{ v.enabled=on.checked; marks(); envTouch(e); });
    k.addEventListener('input',()=>{ v.key=k.value; showRef(); marks(); envTouch(e); renderEnvItems(); });
    val.addEventListener('input',()=>{ v.value=val.value; envTouch(e); });
    const del=h('button',{class:'btn sm',title:'Remove this variable',onclick:()=>{ const i=e.vars.indexOf(v); if(i>=0) e.vars.splice(i,1); tr.remove(); marks(); envTouch(e); renderEnvItems(); }},'×');
    const tr=h('tr',{}, h('td',{},on), h('td',{},k,h('small',{class:'envmsg'})), h('td',{},val), h('td',{},ref), h('td',{},del));
    showRef(); rows.append(tr); return tr;
  };
  e.vars.forEach(addRow);
  const refs=envRefs(e.id), inUse=state.envId===e.id;

  box.append(h('div',{class:'agwrap'},
    h('div',{class:'aghead'}, name,
      inUse ? h('span',{class:'envuse'},'✓ Used by the open workflow')
        : h('button',{class:'btn',title:'Pick this environment for the workflow open in the Workflow tab',onclick:()=>{ state.envId=e.id; save(); renderEnvPick(); renderEnvsUI(); toast(`The open workflow now uses "${e.name}"`,'ok'); }},'Use in open workflow'),
      h('button',{class:'btn',onclick:()=>{
        const c={...normalizeEnv(envToJson(e)), id:envUid(), name:e.name+' (copy)', created:Date.now(), updated:Date.now()};
        envs.items[c.id]=c; envSelId=c.id; saveEnvs(); renderEnvsUI(); toast('Duplicated','ok');
      }},'Duplicate'),
      h('button',{class:'btn',onclick:()=>showExp(`Export environment — ${e.name}`,JSON.stringify(envToJson(e),null,2),'Postman environment format · ⚠ values are in plain text',slugify(e.name,'environment'))},'Export JSON'),
      h('button',{class:'btn danger',onclick:()=>{
        if(!confirm(`Delete environment "${e.name}"?`+(refs?`\n\n${refs} workflow(s) picked it. They keep the pick and Validate reports it until another environment is picked (importing this environment again with the same id brings it back).`:''))) return;
        delete envs.items[e.id]; envSelId=envList()[0]?.id||null; saveEnvs(); renderEnvsUI();
      }},'Delete')),
    h('p',{class:'note'},`Write `,h('code',{},'{{$key}}'),` in any node field (URL, header, body, prompt…). When a workflow that picked this environment is exported, the builder puts the value in its place, so the backend gets plain values. `+(refs?`Picked by ${refs} workflow(s).`:'No workflow picks it yet.')),
    h('div',{class:'envwarn'},'⚠ Values go into the exported JSON as plain text (Copy JSON, Download .json). Anything secret you put here ends up in that file. For secrets the backend keeps, use {{secret:name}} instead. Environments are kept only in this browser: use Export JSON to move them.'),
    h('table',{class:'envtbl'}, h('thead',{},h('tr',{},h('th',{},''),h('th',{},'Key'),h('th',{},'Value'),h('th',{},'Write in a field'),h('th',{},''))), rows),
    h('div',{class:'jsonbar'}, h('button',{class:'btn',onclick:()=>{ const v={key:'',value:'',enabled:true}; e.vars.push(v); const tr=addRow(v); marks(); envTouch(e); tr.querySelector('.k').focus(); }},'＋ Add variable'))));
  marks();
  box.scrollTop=st;
}

loadEnvs(); updateEnvCount();
