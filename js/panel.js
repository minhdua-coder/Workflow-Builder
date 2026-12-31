/* ===================== Config panel ===================== */
const panel=$('#panel'), pbody=$('#panelBody');
let panelId=null, curNode=null, panelEdge=null;      // panelEdge: id of the edge the panel shows (js/panel-edge.js)

function hidePanel(){ acClose(); panel.hidden=true; panelId=null; panelEdge=null; panelGroup=null; markScopes(null); }

function renderPanel(force){
  const e = selected && selected.kind==='edge' ? state.edges.find(x=>x.id===selected.id) : null;
  if(e){ panelGroup=null; renderEdgePanel(e,force); return; }
  const g = selected && selected.kind==='group' ? groupById(selected.id) : null;
  if(g){ renderGroupPanel(g,force); return; }      // a group frame or a collapsed block: the group panel (js/groups.js)      // an edge opens the same panel (js/panel-edge.js)
  const n = selected && selected.kind==='node' ? byId(selected.id) : null;
  if(!n){ acClose(); panel.hidden=true; panelId=null; panelEdge=null; panelGroup=null; curNode=null; markScopes(null); return; }
  panelEdge=null; panelGroup=null;
  if(!force && panelId===n.id && !panel.hidden) return;      // clicking the same node again: keep the panel as is and don't lose focus
  const st=pbody.scrollTop, same=panelId===n.id;
  panelId=n.id; panel.hidden=false; buildPanel(n);
  pbody.scrollTop = same ? st : 0;
  markScopes(n);
}

function h(tag,attrs={},...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){
    if(k==='class') e.className=v;
    else if(k.startsWith('on')) e.addEventListener(k.slice(2),v);
    else if(k==='value'||k==='checked'||k==='disabled') e[k]=v;
    else if(v!=null && v!==false) e.setAttribute(k,v);
  }
  for(const c of kids.flat()) if(c!=null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

/** Agent node: choose one of the agents created in the Agents tab (sets agentId) */
function agentPicker(n){
  const m=n.meta, rec=agFind(m.agentId), list=Object.values(agents.items).sort((a,b)=>agName(a).localeCompare(agName(b)));
  const pick=h('select',{}, h('option',{value:''}, list.length ? '— choose a created agent —' : '— no agents yet —'),
    list.map(a=>h('option',{value:a.id},`${agName(a)} · ${a.id.slice(0,8)}`)));
  pick.value = rec ? rec.id : '';
  pick.addEventListener('change',()=>{
    if(!pick.value) return; m.agentId=pick.value;
    const a=agFind(m.agentId);
    if(a && a.def.OutputSchema){      // a schema that is switched off is refreshed too, but stays off
      const lost=applyAgentSchema(m);
      if(m.outputSchemaOn) toast('✓ outputSchema copied from the agent'+lostToast(lost),'ok'); else toast('This agent has an OutputSchema, but outputSchema is off on this node');
    }
    commit(); buildPanel(n);
  });
  const note = rec ? `${rec.def.Identity.SchemaName||'(no SchemaName)'} · ${rec.def.Tools.length} tool(s) · ${rec.def.Model.Key||'no model key'}`
    : m.agentId ? '⚠ This GUID is not defined in the Agents tab (fine if the agent lives elsewhere).'
    : 'Pick an agent from the Agents tab, or type a GUID below.';
  return h('div',{class:'fld'}, h('span',{},'Created agent'),
    h('div',{class:'agpick'}, pick, h('button',{class:'btn sm',style:'font-size:12px;padding:5px 10px',disabled:!rec,title:rec?'Open this agent in the Agents tab':'Not an agent from the Agents tab',onclick:()=>{ if(rec){ setTab('agents'); agSelect(rec.id); } }},'Open')),
    h('small',{class:rec?'':'note'},note));
}
/** Shown above the outputSchema editor when the chosen agent defines an OutputSchema (the node's schema follows it) */
function agentSchemaNote(n){
  const a=agFind(n.meta.agentId); if(!a || !a.def.OutputSchema) return null;
  const r=convertAgentSchema(a.def.OutputSchema,n.meta.outputSchema), differs=JSON.stringify(schemaOut(r.schema,true))!==JSON.stringify(schemaOut(n.meta.outputSchema,true));
  return h('div',{class:'note',style:'margin:2px 0 8px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:#f8fafc'},
    `Derived from the OutputSchema of agent "${agName(a)}" and kept in sync when that schema changes (manual edits here are overwritten by the next change; "sensitive", schemaId and version are kept). `,
    differs ? h('b',{style:'color:var(--warn)'},'This node currently differs from the agent. ') : null,
    h('button',{class:'btn',style:'font-size:11.5px;padding:2px 8px;margin-top:4px',onclick:()=>{ const lost=applyAgentSchema(n.meta); commit(); buildPanel(n); toast('✓ outputSchema re-synced from the agent'+lostToast(lost),'ok'); }},'Re-sync now'),
    schemaNotesBox(r.notes));
}
/** outputSchema is optional: the switch decides whether metadata.outputSchema is exported. Switched off, the fields stay in n.meta so they come back when it is switched on again. */
function refreshSchemaIssues(n,box=$('#schIssues')){
  if(!box || n.type!=='agent') return;
  box.textContent=''; const b=schemaIssuesBox(schemaIssues(n.meta.outputSchema)); if(b) box.append(b);
}
function refreshSwitchIssues(n,box=$('#swIssues')){
  if(!box || n.type!=='switch') return;
  box.textContent=''; const b=schemaIssuesBox(switchIssues(n)); if(b) box.append(b);
}
function refreshFileIssues(n,box=$('#fileIssues')){
  if(!box || n.type!=='file') return;
  box.textContent=''; const b=schemaIssuesBox(fileIssues(n)); if(b) box.append(b);
}
function refreshJoinIssues(n,box=$('#joinIssues')){
  if(!box || n.type!=='join') return;
  box.textContent=''; const b=schemaIssuesBox(joinIssues(n)); if(b) box.append(b);
}
function refreshAggIssues(n,box=$('#aggIssues')){
  if(!box || n.type!=='aggregate') return;
  box.textContent=''; const b=schemaIssuesBox(aggregateIssues(n)); if(b) box.append(b);
}
function refreshFilterIssues(n,box=$('#fltIssues'),outBox=$('#fltOutIssues')){
  if(n.type!=='filter' && n.type!=='split' && !hasInputs(n)) return;
  const show=(el,list)=>{ if(!el) return; el.textContent=''; const b=schemaIssuesBox(list); if(b) el.append(b); };
  show(box, hasInputs(n) ? mergeIssues(n) : n.type==='split' ? splitIssues(n) : conditionIssues(n));
  if(n.type==='filter') show(outBox, filterOutIssues(n));
}
/** How the Agent outputSchema is shown in the panel: json (the default) or yaml text. Kept per browser. */
const SCHEMA_VIEW_KEY='workflow-builder-schema-view';
let schemaView='json'; try{ const v=localStorage.getItem(SCHEMA_VIEW_KEY); if(['json','yaml'].includes(v)) schemaView=v; }catch(e){}
/** outputSchema as JSON or YAML text: what is shown is exactly what the export writes. Valid text is applied while typing; invalid text is kept on screen and nothing changes. */
function schemaTextEditor(n,fmt,onApplied,readOnly){
  const m=n.meta, t=h('textarea',{spellcheck:'false',class:'schText',readonly:readOnly?'':null}), msg=h('div',{class:'schMsg'});
  t.value=schemaToText(m.outputSchema,fmt);
  t.rows=Math.min(28,Math.max(10,t.value.split('\n').length+1));
  const show=(kind,text)=>{ msg.className='schMsg '+kind; msg.textContent=text; };
  const ok=()=>show('ok',readOnly ? `Read only while "Empty schema" is checked — this is the outputSchema the export writes` : `✓ Valid ${fmt.toUpperCase()} — this is the outputSchema the export writes`);
  const hl=h('pre',{class:'schHl','aria-hidden':'true'});
  const paint=()=>{ hl.innerHTML=highlightSchemaText(t.value,fmt)+'\n '; hl.scrollTop=t.scrollTop; hl.scrollLeft=t.scrollLeft; };
  t.addEventListener('scroll',()=>{ hl.scrollTop=t.scrollTop; hl.scrollLeft=t.scrollLeft; });
  const read=()=>{
    paint();
    try{
      const r=schemaFromText(t.value,fmt);
      m.outputSchema=r.schema; t.classList.remove('invalid'); t.dataset.bad='';
      if(r.warnings.length) show('warn','⚠ '+r.warnings.join('\n⚠ ')); else ok();
      commit(); onApplied&&onApplied();
    }catch(e){ t.classList.add('invalid'); t.dataset.bad='1'; show('err',e.message+'\nNot applied yet — the node keeps its last valid outputSchema.'); }
  };
  t.addEventListener('input',read);
  t.addEventListener('keydown',e=>{      // Tab indents by two spaces (Esc first, then Tab, to leave the box)
    if(e.key==='Escape'){ t.dataset.esc='1'; return; }
    if(e.key==='Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && t.dataset.esc!=='1'){ e.preventDefault(); t.setRangeText('  ',t.selectionStart,t.selectionEnd,'end'); read(); return; }
    t.dataset.esc='';
  });
  ok(); paint();
  return h('div',{class:'schTextBox'},h('div',{class:'schEd'},hl,t),msg);
}
function outputSchemaSec(n){
  const m=n.meta, box=h('div');
  const draw=()=>{
    box.textContent='';
    if(!m.outputSchemaOn){
      box.append(h('small',{class:'note'},'Off — the outputSchema key is left out of the JSON and the output is only { "text": "…" }, read as context.text by the next node.'
        +(m.outputSchema.fields.length ? ' The fields you had are kept and come back when you switch it on.' : '')));
      return;
    }
    if(schemaView==='yaml' && !hasYaml()) schemaView='json';
    const noteBox=h('div'), issues=h('div',{id:'schIssues'});
    const drawNote=()=>{ noteBox.textContent=''; const x=agentSchemaNote(n); if(x) noteBox.append(x); };
    let body;
    const views=h('div',{class:'segbtns schViews'}, [['json','JSON'],['yaml','YAML']].map(([v,label])=>{
      const b=h('button',{type:'button',class:'btn sm'+(schemaView===v?' on':''),disabled:v==='yaml'&&!hasYaml(),
        title:v==='yaml'&&!hasYaml()?'YAML needs vendor/js-yaml next to index.html':'Show and edit the outputSchema as '+label},label);
      b.onclick=()=>{
        if(v===schemaView) return;
        const bad=body && body.querySelector('textarea.schText[data-bad="1"]');
        if(bad){ toast('Fix the error in the text first — switching now would drop what you typed','err'); return; }
        schemaView=v; try{ localStorage.setItem(SCHEMA_VIEW_KEY,v); }catch(e){}
        draw();
      };
      return b;
    }));
    const ec=h('input',{type:'checkbox',id:'outSchemaEmpty',checked:!!m.outputSchemaEmpty});
    ec.addEventListener('change',()=>{ setSchemaEmpty(m,ec.checked); commit(); draw(); });
    const emptyRow=h('div',{style:'margin:0 0 8px'}, h('label',{class:'chk',title:'Export fields: [] and allowAdditionalFields: true, keep schemaId and version. Uncheck to get the fields back.'},ec,'Empty schema (accept any fields)'),
      m.outputSchemaEmpty ? h('small',{class:'note',style:'display:block'},'Exported as fields: [] with allowAdditionalFields: true; schemaId and version stay as they are. The fields are put aside (and still follow the agent) and come back when you uncheck this box.') : null);
    body = schemaTextEditor(n,schemaView,drawNote,!!m.outputSchemaEmpty);
    if(m.outputSchemaEmpty) noteBox.textContent=''; else drawNote();
    box.append(emptyRow, noteBox, views, issues, body);
    refreshSchemaIssues(n,issues);
  };
  const i=h('input',{type:'checkbox',id:'outSchemaOn',checked:!!m.outputSchemaOn});
  i.addEventListener('change',()=>{
    m.outputSchemaOn=i.checked;
    if(i.checked && !m.outputSchema.fields.length) applyAgentSchema(m);
    draw(); commit();
  });
  draw();
  return sec('outputSchema — returned result (optional)',[h('label',{class:'chk'},i,'Include outputSchema'),box]);
}
/** Agent result cache (docs/node-agent-cache.md): on / off, and how long the backend keeps a result. Off = no cache key in the JSON. */
function cacheSec(n){
  const m=n.meta; if(!m.cache) m.cache=newCache();
  const c=m.cache, box=h('div'), issues=h('div');
  const showIssues=()=>{ issues.textContent=''; const l=cacheIssues(n); if(l.length) issues.append(h('div',{class:'note err'},'⚠ '+l.join('\n'))); };
  const draw=()=>{
    box.textContent='';
    if(!c.enabled){
      box.append(h('small',{class:'note'},'Off — every run calls the model. The cache key is left out of the JSON.'));
      return;
    }
    const known=CACHE_TTL_PRESETS.some(([v])=>v===c.ttlSeconds || (v!==null && Number(c.ttlSeconds)===v && String(c.ttlSeconds).trim()!==''));
    const pick=h('select',{id:'cacheTtl'}, CACHE_TTL_PRESETS.map(([v,t])=>h('option',{value:v===null?'none':String(v)},t)), h('option',{value:'custom'},'Custom (seconds)…'));
    pick.value = c.ttlSeconds===null ? 'none' : known ? String(Number(c.ttlSeconds)) : 'custom';
    const secs=h('input',{type:'number',id:'cacheTtlSecs',min:1,step:1,placeholder:'seconds',value:c.ttlSeconds===null?'':c.ttlSeconds});
    const row=h('div',{style:'display:grid;gap:8px'},pick,secs);
    const custom=on=>{ secs.hidden=!on; row.style.gridTemplateColumns=on?'1fr 110px':'1fr'; };
    custom(pick.value==='custom');
    pick.addEventListener('change',()=>{
      if(pick.value==='none') c.ttlSeconds=null;
      else if(pick.value==='custom'){ custom(true); if(c.ttlSeconds===null) c.ttlSeconds=CACHE_TTL_DEFAULT; secs.value=c.ttlSeconds; secs.focus(); }
      else c.ttlSeconds=Number(pick.value);
      custom(pick.value==='custom'); if(pick.value!=='custom') secs.value = c.ttlSeconds===null ? '' : c.ttlSeconds;
      showIssues(); commit();
    });
    secs.addEventListener('input',()=>{ c.ttlSeconds = secs.value==='' ? '' : Number(secs.value); showIssues(); commit(); });
    box.append(
      h('label',{class:'fld'},h('span',{},'Keep a result for (ttlSeconds)'),row),
      issues,
      h('small',{class:'note'},'Before calling the model the backend builds a key from the agent and its version, the model settings, the prompt values after {{ }} and node references are filled in, the files (by content) and the outputSchema. '
        +'Same key and not expired → the saved result is returned and the model is not called. Change any of these and the agent runs again. Errors and results that fail the outputSchema are never saved. '
        +'To force a fresh call for one run, tick "Bypass cache" in Backend → Trigger.'));
    showIssues();
  };
  const i=h('input',{type:'checkbox',id:'cacheOn',checked:!!c.enabled});
  i.addEventListener('change',()=>{ c.enabled=i.checked; if(c.enabled && String(c.ttlSeconds).trim()==='') c.ttlSeconds=CACHE_TTL_DEFAULT; draw(); commit(); });
  draw();
  return sec('Cache — reuse the result when the input is unchanged',[h('label',{class:'chk'},i,'Use cached result'),box]);
}
function agIdInput(n){
  const i=tin(n.meta,'agentId',{ph:'Agent GUID'});
  i.addEventListener('change',()=>{      // after typing: refresh the picker / note, and take the agent's output schema when it has one
    if(applyAgentSchema(n.meta)) commit();
    buildPanel(n);
  });
  return i;
}

function refreshJson(n){
  const ta=$('#jsonEdit'); if(!ta) return;
  try{ if(document.activeElement!==ta) ta.value=JSON.stringify(nodeToJson(n),null,2); }   // don't overwrite while the user is typing in it
  catch(e){ const er=$('#jsonErr'); er.textContent='⚠ '+e.message; er.className='note err'; }
}
/** Apply edited node JSON. Accepts the full node object ({displayName, metadata, position, nodeId}) or just the metadata object. */
function applyNodeJson(n,text){
  let j; try{ j=JSON.parse(text); }catch(e){ throw new Error('Invalid JSON: '+e.message); }
  if(!j || typeof j!=='object' || Array.isArray(j)) throw new Error('Expected a JSON object');
  const full=['metadata','nodeType','displayName','position','nodeId'].some(k=>k in j);
  const nt=TYPES[n.type].nt;
  if(full && j.nodeType && j.nodeType!==nt) throw new Error(`nodeType must be "${nt}" — a node's type cannot be changed`);
  const md=full ? (j.metadata ?? {}) : j;
  if(!md || typeof md!=='object' || Array.isArray(md)) throw new Error('"metadata" must be an object');
  if(full && j.nodeId && j.nodeId!==n.id && byId(j.nodeId)) throw new Error(`nodeId "${j.nodeId}" already exists`);
  if(full && j.nodeId && j.nodeId!==n.id && !NODE_ID_RE.test(j.nodeId)) throw new Error(`nodeId "${j.nodeId}" is not valid: use letters without accents, digits, _ and - (no spaces or dots)`);
  if((n.type==='filter' || n.type==='split') && aliasOf(md)!==aliasOf(n.meta))      // another itemAlias: conditions still written with the old one follow it
    for(const c of [md, ...(Array.isArray(md.cases)?md.cases:[])].flatMap(x=>Array.isArray(x?.conditions)?x.conditions:[])) if(typeof c?.path==='string') c.path=swapAlias(c.path,aliasOf(n.meta),aliasOf(md));
  if(n.type==='aggregate' && aliasOf(md)!==aliasOf(n.meta) && typeof md.valuePath==='string') md.valuePath=swapAlias(md.valuePath,aliasOf(n.meta),aliasOf(md));      // valuePath follows the new itemAlias too
  if(n.type==='join' && Array.isArray(md.keys)) for(const side of ['left','right']){      // another leftAlias / rightAlias: key paths still written with the old one follow it
    const from=joinAlias(n.meta,side), to=String(md[side+'Alias']??'').trim()||from;
    if(to!==from) md.keys.forEach(k=>{ if(k && typeof k[side+'Key']==='string') k[side+'Key']=swapAlias(k[side+'Key'],from,to); });
  }
  const meta=metaFromJson(n.type,md,j);        // keys that are left out fall back to their defaults
  if(n.type==='agent' && !meta.outputSchemaOn){ meta.outputSchema=n.meta.outputSchema;      // key removed = switched off; keep the fields (and the "Empty schema" box) for when it is switched on again
    if(n.meta.outputSchemaEmpty){ meta.outputSchemaEmpty=true; meta.outputSchemaKept=n.meta.outputSchemaKept; } }
  else if(n.type==='agent' && meta.outputSchemaEmpty && n.meta.outputSchemaEmpty && n.meta.outputSchemaKept)      // still empty: the schema put aside stays, with the schemaId / version from the JSON
    meta.outputSchemaKept={...n.meta.outputSchemaKept, schemaId:meta.outputSchema.schemaId, version:meta.outputSchema.version, description:meta.outputSchema.description};
  if(n.type==='agent' && !meta.cache.enabled && n.meta.cache) meta.cache.ttlSeconds=n.meta.cache.ttlSeconds;      // cache key removed = off; keep the chosen time for when it is switched on again
  const otherAgent=n.type==='agent' && lc(meta.agentId)!==lc(n.meta.agentId);
  n.meta=meta;
  if(otherAgent) applyAgentSchema(n.meta);      // pointed at another agent: its OutputSchema applies, as when the agent is picked
  if(full){
    if(typeof j.displayName==='string') n.name=j.displayName;
    const pos=j.position||{}, x=pos.X??pos.x, y=pos.Y??pos.y;
    if(Number.isFinite(x) && Number.isFinite(y)){ n.x=Math.round(x); n.y=Math.round(y); placeNode(n); }
    if('size' in j || 'Size' in j) sizeFromJson(n,j);      // size: null = default size; left out = kept as it is (docs/node-size.md)
    if('note' in j || 'Note' in j) setNote(n,noteIn(j));      // note: null or "" = no note; left out = kept as it is (docs/node-note.md)
  }
  if(n.type==='loop'){      // body nodes must exist, be regular nodes, and belong to a single Loop
    n.meta.bodyNodeIds=[...new Set(n.meta.bodyNodeIds)].filter(b=>b!==n.id && byId(b) && byId(b).type!=='loop' && !TYPES[byId(b).type].fixed);
    state.nodes.forEach(x=>{ if(x!==n && x.type==='loop') x.meta.bodyNodeIds=x.meta.bodyNodeIds.filter(b=>!n.meta.bodyNodeIds.includes(b)); });
  }
  if(hasCases(n)) ensureCases(n);
  if(hasInputs(n)) ensureInputs(n);      // a branch with an edge cannot be left out
  els.get(n.id).querySelector('b').textContent=n.name || TYPES[n.type].label;
  if(full && j.nodeId && j.nodeId!==n.id) renameNode(n.id,j.nodeId);   // also rebuilds the panel
  else buildPanel(n);
  renderEdges(); save();
}
let commitHook=null;          // set while the Agents editor is on screen: shared controls then call this instead
function commit(){
  if(commitHook) return commitHook();
  const n=curNode; if(!n) return;
  els.get(n.id).querySelector('b').textContent = n.name || TYPES[n.type].label;
  save(); refreshJson(n); refreshScopes(); refreshSchemaIssues(n); refreshFilterIssues(n); refreshSwitchIssues(n); refreshIfIssues(n); refreshFileIssues(n); refreshAggIssues(n); refreshJoinIssues(n);
}

/* --- control builders --- */
const lbl=(text,control,hint)=>h('label',{class:'fld'}, h('span',{},text), control, hint?h('small',{},hint):null);
const acAttr=ac=>ac ? {'data-ac':ac, autocomplete:'off'} : {};      // which suggestions a field gets — see "Variable autocomplete"
function tin(obj,key,o={}){
  const i=h('input',{type:o.number?'number':'text', value:obj[key]??'', placeholder:o.ph||'', spellcheck:'false', list:o.list, ...acAttr(o.ac)});
  if(o.min!=null) i.min=o.min;
  if(o.step!=null) i.step=o.step;
  i.addEventListener('input',()=>{ obj[key]= o.number ? (i.value===''?'':Number(i.value)) : i.value; commit(); });
  return i;
}
function tarea(obj,key,o={}){
  const t=h('textarea',{value:obj[key]??'',placeholder:o.ph||'',spellcheck:'false'});
  if(o.rows) t.rows=o.rows;
  t.addEventListener('input',()=>{ obj[key]=t.value; commit(); });
  return t;
}
function sel(obj,key,opts,after){
  const s=h('select',{}, opts.map(o=>h('option',{value:o},o)));
  if(!opts.includes(obj[key])) s.append(h('option',{value:obj[key]},obj[key]));
  s.value=obj[key];
  s.addEventListener('change',()=>{ obj[key]=s.value; commit(); after&&after(); });
  return s;
}
function chk(obj,key,text,cls='chk'){
  const i=h('input',{type:'checkbox',checked:!!obj[key]});
  i.addEventListener('change',()=>{ obj[key]=i.checked; commit(); });
  return h('label',{class:cls}, i, text);
}
const sec=(title,kids,open=true)=>{ const d=h('details',{},h('summary',{},title),kids); if(open) d.open=true; return d; };

/** List of rows: cols = [{key, ph, type:'select'?, opts}] */
function listEditor(arr,cols,make,addText){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((row,i)=>{
      const r=h('div',{class:'lrow'});
      r.style.gridTemplateColumns=`repeat(${cols.length},minmax(0,1fr)) 26px`;
      cols.forEach(c=>r.append(c.opts ? sel(row,c.key,c.opts) : tin(row,c.key,{ph:c.ph,ac:c.ac})));
      r.append(h('button',{class:'xbtn',title:'Remove row',onclick:()=>{ arr.splice(i,1); draw(); commit(); }},'×'));
      box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(make()); draw(); commit(); }},'+ '+addText));
  };
  draw(); return box;
}
/** Selects an edge from the Switch panel (its label can cover a short edge completely, and clicking the label opens the panel). */
const edgeLink=e=>h('button',{class:'linkbtn',type:'button',title:'Select this edge on the canvas to change its style or path',onclick:()=>{ edgeBar.classList.remove('top'); select({kind:'edge',id:e.id}); }},'Edit edge');
/** Shortcut to Block from here on the edge of output p (case index or 'default') of a Switch / Conditional Split / If/Else (js/branches.js).
 *  Shown only when the output is connected; it blocks or unblocks that output's edge, exactly like the button in the edge panel. */
function offBtn(n,p,redraw){
  const has=state.edges.some(e=>e.from===n.id && e.port===p), on=caseBlocked(n,p);
  if(!has) return h('span',{class:'offbtn-none'});
  return h('button',{class:'xbtn offbtn'+(on?' on':''),type:'button','aria-pressed':String(on),
    title:on ? 'Blocked from here: this output and everything after it are grey and left out of the exported JSON. Click to unblock' : 'Block from here for debugging: this output and everything after it do not run, turn grey and are left out of the exported JSON',
    onclick:()=>{ setOutputBlocked(n,p,!on); redraw(); }},h('i',{class:'blk-ic'}));
}
const offNote=(n,p)=>caseBlocked(n,p) ? [h('b',{class:'offtag'},'blocked'),' · left out of the export · '] : [];
/** Switch: each row = one case ↔ one outgoing edge (same index). Editing the label / value updates the edge right away. */
function casesEditor(n){
  const m=n.meta, box=h('div');
  const draw=()=>{
    box.textContent='';
    m.cases.forEach((c,i)=>{
      const edge=state.edges.find(e=>e.from===n.id && e.port===i), tgt=edge && byId(edge.to);
      const r=h('div',{class:'lrow'+(caseOff(n,i)?' case-off':'')}); r.style.gridTemplateColumns='minmax(0,1fr) 78px minmax(0,1fr) 26px 26px';
      const li=tin(c,'label',{ph:'label'}), vi=tin(c,'value',{ph:'match value'}), cur=caseOp(c);
      const op=h('select',{title:'equals: the value is this text · is null: the value exists and is null',style:'padding-left:6px;padding-right:2px'},
        [['equals','equals'],[IS_NULL,'is null'],...(['equals',IS_NULL].includes(cur) ? [] : [[cur,cur]])].map(([v,t])=>h('option',{value:v},t))); op.value=cur;
      const showVal=()=>{ const no=isNullCase(c); vi.disabled=no; vi.value=no ? '' : c.value; vi.placeholder=no ? '—' : 'match value'; }; showVal();
      op.addEventListener('change',()=>{ if(op.value==='equals') delete c.operator; else c.operator=op.value; showVal(); renderEdges(); commit(); });
      [li,vi].forEach(x=>x.addEventListener('input',renderEdges));
      r.append(li,op,vi,offBtn(n,i,draw),h('button',{class:'xbtn',title:'Remove case (and its edge)',onclick:()=>{ removeCase(n,i); draw(); commit(); }},'×'));
      box.append(r,h('small',{class:'note',style:'display:block;margin:-2px 0 8px 2px'},...offNote(n,i),...(tgt ? [`output-${i} → ${tgt.name} · `,edgeLink(edge)] : [`output-${i} · not connected to any node`])));
      if(pendingFocus && pendingFocus.id===n.id && pendingFocus.idx===i){ pendingFocus=null; setTimeout(()=>li.focus(),0); }
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ m.cases.push({label:'',value:''}); draw(); commit(); }},'+ Add case'));
    const de=state.edges.find(e=>e.from===n.id && e.port==='default'), dt=de && byId(de.to);
    box.append(h('div',{class:'dfltbox'+(caseOff(n,'default')?' case-off':''),style:'margin-top:10px;padding:7px 9px;border:1px solid var(--warn);border-radius:8px;background:#fffaf0;font-size:12px'},
      offBtn(n,'default',draw),h('b',{},'default'),' — fixed output (SourceHandle "default"), used when no case matches',
      h('div',{class:'note'},...offNote(n,'default'),...(dt ? [`default → ${dt.name} · `,edgeLink(de)] : ['Not connected — drag from the orange "default" dot at the bottom of the node']))));
  };
  draw(); return box;
}
/** Conditional Split: one card per case = label + conditions ↔ one outgoing edge (same index). Checked from top to bottom, so a case can be moved. */
function splitCasesEditor(n){
  const m=n.meta, box=h('div');
  const draw=()=>{
    box.textContent='';
    const move=(i,j)=>{ moveCase(n,i,j); draw(); commit(); };
    m.cases.forEach((c,i)=>{
      const edge=state.edges.find(e=>e.from===n.id && e.port===i), tgt=edge && byId(edge.to), li=tin(c,'label',{ph:`label of case ${i+1}`});
      const top=h('div',{class:'top'},li,
        h('button',{class:'xbtn mv',title:'Move up — checked earlier',disabled:i===0,onclick:()=>move(i,i-1)},'↑'),
        h('button',{class:'xbtn mv',title:'Move down — checked later',disabled:i===m.cases.length-1,onclick:()=>move(i,i+1)},'↓'),
        offBtn(n,i,draw),
        h('button',{class:'xbtn',title:'Remove case (and its edge)',onclick:()=>{ removeCase(n,i); draw(); commit(); }},'×'));
      top.style.gridTemplateColumns='minmax(0,1fr) 26px 26px 26px 26px';
      const body=h('div',{}, lbl('matchMode',sel(c,'matchMode',['all','any'])), conditionsEditor(c.conditions,m));
      for(const ev of ['input','change','click']) body.addEventListener(ev,renderEdges);      // the edge can show the conditions
      li.addEventListener('input',renderEdges);
      box.append(h('div',{class:'fcard'+(caseOff(n,i)?' case-off':'')},top,body,h('small',{class:'note',style:'display:block;margin-top:6px'},
        ...offNote(n,i),...(tgt ? [`output-${i} → ${tgt.name} · `,edgeLink(edge)] : [`output-${i} · not connected: items of this case go nowhere`]))));
      if(pendingFocus && pendingFocus.id===n.id && pendingFocus.idx===i){ pendingFocus=null; setTimeout(()=>li.focus(),0); }
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ m.cases.push(newCase(n)); draw(); renderEdges(); commit(); }},'+ Add case'));
    const de=state.edges.find(e=>e.from===n.id && e.port==='default'), dt=de && byId(de.to);
    box.append(h('div',{class:'dfltbox'+(caseOff(n,'default')?' case-off':''),style:'margin-top:10px;padding:7px 9px;border:1px solid var(--warn);border-radius:8px;background:#fffaf0;font-size:12px'},
      offBtn(n,'default',draw),h('b',{},'default'),' — fixed output (SourceHandle "default"), gets the items that match no case',
      h('div',{class:'note'},...offNote(n,'default'),...(dt ? [`default → ${dt.name} · `,edgeLink(de)] : ['Not connected: those items go nowhere. To use them, drag from the orange "default" dot at the bottom of the node']))));
  };
  draw(); return box;
}
/** Merge: one row per branch = its name ↔ one incoming edge (same index) */
function mergeInputsEditor(n){
  const ins=n.meta.inputs, box=h('div');
  const draw=()=>{
    box.textContent='';
    const move=(i,j)=>{ moveInput(n,i,j); draw(); commit(); };
    ins.forEach((x,i)=>{
      const e=inEdge(n,i), src=e && byId(e.from), lab=e && edgeLabel(e), a=tin(x,'alias',{ph:'name of the branch'});
      a.addEventListener('input',renderEdges);      // the name is shown at the dot
      const gone=inputGone(n,i), r=h('div',{class:'lrow'+(gone?' case-off':'')},a,
        h('button',{class:'xbtn mv',title:'Move up',disabled:i===0,onclick:()=>move(i,i-1)},'↑'),
        h('button',{class:'xbtn mv',title:'Move down',disabled:i===ins.length-1,onclick:()=>move(i,i+1)},'↓'),
        h('button',{class:'xbtn',title:'Remove branch (and its edge)',onclick:()=>{ const c=inEdge(n,i), s=c && byId(c.from); if(c) state.edges=state.edges.filter(y=>y!==c); cutInput(n,i); if(hasCases(s)) trimCases(s); renderEdges(); draw(); commit(); }},'×'));
      r.style.gridTemplateColumns='minmax(0,1fr) 26px 26px 26px';
      box.append(r,h('small',{class:'note',style:'display:block;margin:-2px 0 8px 2px'},
        ...(gone ? [h('b',{class:'offtag'},gone==='blocked' ? 'blocked' : 'not connected'),' · left out of the export · '] : []),
        src ? [`input-${i} ← ${src.name}${lab ? ` (${lab.text})` : ''} · `,edgeLink(e)] : `input-${i} · no node connected`));
    });
    if(!ins.length) box.append(h('small',{class:'note'},'No branch yet.'));
  };
  draw(); return box;
}
/** List of strings (agent Tags, Guardrails) */
function strList(arr,ph,addText){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((v,i)=>{
      const inp=h('input',{type:'text',value:v,placeholder:ph,spellcheck:'false'});
      inp.addEventListener('input',()=>{ arr[i]=inp.value; commit(); });
      const r=h('div',{class:'lrow'},inp,h('button',{class:'xbtn',title:'Remove row',onclick:()=>{ arr.splice(i,1); draw(); commit(); }},'×'));
      r.style.gridTemplateColumns='minmax(0,1fr) 26px'; box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(''); draw(); commit(); }},'+ '+addText));
  };
  draw(); return box;
}
/** Set Variable rows: name · source (valuePath | value) · valuePath / constant */
function mappingsEditor(arr){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((v,i)=>{
      const r=h('div',{class:'lrow'}); r.style.gridTemplateColumns='minmax(0,1fr) 104px minmax(0,1.3fr) 26px';
      const op=h('select',{},['sourcePath','literal'].map(o=>h('option',{value:o},o))); op.value=v.source;
      op.addEventListener('change',()=>{ v.source=op.value; draw(); commit(); });
      r.append(tin(v,'targetField',{ph:'targetField'}),op,tin(v,v.source,{ph:v.source==='literal'?'constant, e.g. 0 · true · "text"':'context.customer.id · global.x',ac:v.source==='literal'?undefined:'path'}),
        h('button',{class:'xbtn',title:'Remove mapping',onclick:()=>{ arr.splice(i,1); draw(); commit(); }},'×'));
      box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(newMapping()); draw(); commit(); }},'+ Add mapping'));
  };
  draw(); return box;
}
/** itemAlias of Filter / Conditional Split / Aggregate: the condition paths (Aggregate: valuePath) follow a new name while it is typed; redraw = show them again. An invalid name is undone on leaving the field. */
function aliasInput(m,redraw){
  let last=aliasOf(m);
  const i=tin(m,'itemAlias',{ph:'item'});
  const follow=()=>{
    const a=String(m.itemAlias).trim(); if(a===last || !ALIAS_RE.test(a) || ALIAS_TAKEN.includes(lc(a))) return;
    for(const c of conditionLists(m).flat()) c.path=swapAlias(c.path,last,a);
    if(typeof m.valuePath==='string') m.valuePath=swapAlias(m.valuePath,last,a);      // Aggregate
    last=a; redraw(); commit();
  };
  i.addEventListener('input',follow);
  i.addEventListener('change',()=>{ const a=i.value.trim(); m.itemAlias=i.value=ALIAS_RE.test(a) && !ALIAS_TAKEN.includes(lc(a)) ? a : last; follow(); commit(); });
  return i;
}
/** Join leftAlias / rightAlias: the key paths of that side follow a new name while it is typed; redraw = show them again. An invalid name is undone on leaving the field. */
function joinAliasInput(m,side,redraw){
  const k=side+'Alias'; let last=joinAlias(m,side);
  const ok=a=>ALIAS_RE.test(a) && !ALIAS_TAKEN.includes(lc(a)) && lc(a)!==NODES;
  const i=tin(m,k,{ph:side});
  const follow=()=>{
    const a=String(m[k]).trim(); if(a===last || !ok(a)) return;
    m.keys.forEach(x=>{ x[side+'Key']=swapAlias(x[side+'Key'],last,a); });
    last=a; redraw(); commit();
  };
  i.addEventListener('input',follow);
  i.addEventListener('change',()=>{ const a=i.value.trim(); m[k]=i.value=ok(a) ? a : last; follow(); commit(); });
  return i;
}
/** Join keys: leftKey = rightKey per row; every row must be equal for a pair. A name typed without the alias gets it when the field is left. */
function joinKeysEditor(m){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    m.keys.forEach((row,i)=>{
      const r=h('div',{class:'lrow'}); r.style.gridTemplateColumns='minmax(0,1fr) 14px minmax(0,1fr) 26px';
      const field=side=>{
        const a=joinAlias(m,side), inp=tin(row,side+'Key',{ph:a+'.customerId',ac:'item'}); inp.dataset.side=side;
        inp.title=`${a} = the ${side} item itself · ${a}.field = a field of it`;
        inp.addEventListener('change',()=>{      // typed without the alias (customerId) → left.customerId; a data scope (global.x) is left as typed and reported
          const t=plainPath(row[side+'Key']); if(!t || /^(global|input|context|secret|nodes)[.:]/i.test(t) || hasAlias(t,a)) return;
          row[side+'Key']=inp.value=toAliasPath(t,a); commit();
        });
        return inp;
      };
      r.append(field('left'),h('span',{style:'align-self:center;text-align:center;color:var(--muted)'},'='),field('right'),
        h('button',{class:'xbtn',title:'Remove key',onclick:()=>{ m.keys.splice(i,1); draw(); commit(); }},'×'));
      box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ m.keys.push(newJoinKey(m)); draw(); commit(); }},'+ Add key'));
  };
  draw(); return {box, draw};
}
/** Filter conditions: path · operator · value (value is disabled for operators that need none) */
function conditionsEditor(arr,m){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((c,i)=>{
      const r=h('div',{class:'lrow'}); r.style.gridTemplateColumns='minmax(0,1fr) 118px minmax(0,1fr) 26px';
      const val=tin(c,'value',{ph:'value'}); val.disabled=FILTER_NO_VALUE.includes(c.operator);
      const op=h('select',{},FILTER_OPS.map(o=>h('option',{value:o},o))); op.value=c.operator;
      op.addEventListener('change',()=>{ c.operator=op.value; val.disabled=FILTER_NO_VALUE.includes(c.operator); commit(); });
      const pi=tin(c,'path',{ph:aliasOf(m)+'.status',ac:'item'});
      pi.title=`${aliasOf(m)} = the item itself · ${aliasOf(m)}.field = a field of it`;
      pi.addEventListener('change',()=>{      // typed without the alias (status) → item.status; a data scope (global.x) is left as typed and reported
        const t=plainPath(c.path); if(!t || /^(global|input|context|secret)[.:]/i.test(t) || hasAlias(t,aliasOf(m))) return;
        c.path=pi.value=toAliasPath(t,aliasOf(m)); commit();
      });
      r.append(pi,op,val,h('button',{class:'xbtn',title:'Remove condition',onclick:()=>{ arr.splice(i,1); draw(); commit(); }},'×'));
      box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(newCondition()); draw(); commit(); }},'+ Add condition'));
  };
  draw(); return box;
}
/** Field tree (recursive for object / array) */
function fieldsEditor(arr,full){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((f,i)=>{
      const card=h('div',{class:'fcard'});
      card.append(h('div',{class:'top'}, tin(f,'name',{ph:'name'}), sel(f,'type',FIELD_TYPES,draw),
        h('button',{class:'xbtn',title:'Remove field',onclick:()=>{ arr.splice(i,1); draw(); commit(); }},'×')));
      const flags=h('div',{class:'flags'}, chk(f,'required','required',''));
      if(full) flags.append(chk(f,'sensitive','sensitive',''));
      if(full && f.type==='object') flags.append(chk(f,'allowAdditionalFields','allowAdditionalFields',''));
      card.append(flags);
      if(full) card.append(tin(f,'description',{ph:'description'}));
      if(f.type==='object') card.append(h('div',{class:'sub'}, h('small',{},'Child fields'), fieldsEditor(f.fields,full)));
      if(f.type==='array') card.append(itemsEditor(f,full));
      box.append(card);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(newField()); draw(); commit(); }},'+ Add field'));
  };
  draw(); return box;
}
/** Elements of an array: item type, plus child fields (object) or the inner items (array) */
function itemsEditor(f,full){
  const box=h('div',{class:'sub'});
  const draw=()=>{
    box.textContent='';
    const it=f.items, pick=h('select',{class:'itemtype'}, h('option',{value:''},'— choose —'), FIELD_TYPES.map(t=>h('option',{value:t},t)));
    pick.value=it&&it.type||'';
    pick.addEventListener('change',()=>{ if(!f.items) f.items={...newField(),name:'item'}; f.items.type=pick.value; draw(); commit(); });
    box.append(lbl('Item type (items)',pick));
    if(!it) return;
    if(it.type==='object'){
      if(full) box.append(chk(it,'allowAdditionalFields','allowAdditionalFields'));
      box.append(h('small',{},'Fields of each item'), fieldsEditor(it.fields,full));
    }
    if(it.type==='array') box.append(itemsEditor(it,full));
  };
  draw(); return box;
}
const schemaEditor=(s,full)=>h('div',{},
  lbl('schemaId',tin(s,'schemaId')),
  h('div',{class:'grid2'}, lbl('version',tin(s,'version',{number:true,min:1})), full?lbl('description',tin(s,'description')):null),
  chk(s,'allowAdditionalFields','allowAdditionalFields'),
  fieldsEditor(s.fields,full));

function renameNode(oldId,newId){
  const n=byId(oldId); n.id=newId;
  const refs=renameNodeRefs(oldId,newId);      // nodes.<old>.x → nodes.<new>.x everywhere
  state.edges.forEach(e=>{ if(e.from===oldId) e.from=newId; if(e.to===oldId) e.to=newId; });
  state.nodes.forEach(x=>{ if(x.type==='loop') x.meta.bodyNodeIds=x.meta.bodyNodeIds.map(b=>b===oldId?newId:b); });
  renameInGroups(oldId,newId);
  const el=els.get(oldId); els.delete(oldId); els.set(newId,el); el.dataset.id=newId;
  selected={kind:'node',id:newId}; panelId=newId;
  save(); renderEdges(); buildPanel(n);
  if(refs) toast(`nodeId "${oldId}" → "${newId}": ${refs} reference${refs>1?'s':''} (${NODES}.${newId}…) updated`,'ok');
}

function buildPanel(n){
  acClose(); curNode=n; const cfg=TYPES[n.type], m=n.meta;
  panel.classList.remove('edgemode','groupmode'); $('#panelSub').textContent='Node config'; $('#panelDup').hidden=false;
  $('#panelTitle').textContent=cfg.label;
  $('#panelIc').innerHTML=cfg.icon;
  panel.style.setProperty('--c',cfg.color);
  pbody.textContent='';
  if(nodeOff(n)) pbody.append(h('p',{class:'note offnote'},'This node is after a blocked edge: it is greyed and left out of the exported JSON. To run it again, select the blocked edge (red and white bar) and press Unblock.'));

  const idIn=h('input',{type:'text',value:n.id,spellcheck:'false'});
  idIn.addEventListener('change',()=>{
    const v=idIn.value.trim();
    if(!v||v===n.id){ idIn.value=n.id; return; }
    if(byId(v)){ toast('nodeId "'+v+'" already exists','err'); idIn.value=n.id; return; }
    if(!NODE_ID_RE.test(v)){ toast(`nodeId "${v}" is not valid: use letters without accents, digits, _ and - (no spaces or dots), so that ${NODES}.<nodeId> can read it`,'err'); idIn.value=n.id; return; }
    renameNode(n.id,v);
  });
  pbody.append(noteSection(n));      // Note to oneself, first so it is seen when the node is opened (js/node-note.js)
  pbody.append(sec('General',[
    lbl('nodeId',idIn,`Unique identifier — used in edges, bodyNodeIds and by later nodes to read this node's output: ${NODES}.${n.id}.<field>. Renaming it updates those references.`),
    lbl('displayName',tin(n,'name')),
    h('div',{class:'grid2'},
      lbl('nodeCode',h('input',{type:'text',value:'workflow.'+cfg.nt,disabled:true})),
      lbl('nodeType',h('input',{type:'text',value:cfg.nt,disabled:true}))),
    sidesField(n),      // input left / top, output right / bottom (js/port-sides.js)
    sizeField(n)        // width × height (js/node-size.js)
  ]));
  if(n.type!=='start' && n.type!=='end') pbody.append(scopeSection(n));

  switch(n.type){
    case 'start':
      pbody.append(
        sec('inputSchema — workflow input',schemaEditor(m.inputSchema,false)),
        sec('inputDefaults — default values',[
          listEditor(m.inputDefaults,[{key:'key',ph:'field name'},{key:'value',ph:'en / true / 10'}],()=>({key:'',value:''}),'Add default'),
          h('small',{class:'note'},'true / false / numbers are stored with their type; everything else is a string.')]));
      break;

    case 'http':
      pbody.append(
        sec('Request',[
          h('div',{style:'display:flex;gap:6px;flex-wrap:wrap'},
            h('button',{class:'btn sm',title:'Fill method, url, headers and body of this node from a curl command (docs/curl-import.md)',onclick:()=>openCurl('',n.id)},'Paste curl…'),
            h('button',{class:'btn sm',title:'Copy this request as a bash curl command. {{$KEY}} stay as they are, so it is safe to share (docs/curl-import.md)',onclick:()=>copyCurl(n,false)},'Copy curl'),
            /\{\{\s*\$/.test(JSON.stringify([m.url,m.headers,m.body])) ? h('button',{class:'btn sm',title:'Copy as curl with the values of the picked environment filled in: real tokens, for running it in a terminal. Do not share it',onclick:()=>copyCurl(n,true)},'Copy curl with env values') : null),
          h('div',{style:'display:grid;grid-template-columns:92px 1fr;gap:8px'},
            lbl('method',sel(m,'method',HTTP_METHODS,()=>buildPanel(n))), lbl('url',tin(m,'url',{ph:'https://…/api/v1/…',ac:'tpl'}))),
          lbl('responsePath',tin(m,'responsePath',{ph:'$'}),'JSONPath that extracts data from the response')]),
        sec('headers',listEditor(m.headers,[{key:'name',ph:'Authorization'},{key:'value',ph:'Bearer secret:…',ac:'tpl'}],()=>({name:'',value:''}),'Add header')),
        sec('queryBindings',[
          listEditor(m.queryBindings,[{key:'key',ph:'lang'},{key:'value',ph:'input.language',ac:'path'}],()=>({key:'',value:''}),'Add query'),
          h('small',{class:'note'},'param → data path (e.g. input.language)')]));
      if(m.method!=='GET'){
        const ta=h('textarea',{spellcheck:'false',...acAttr('tpl'),placeholder:'{\n  "policyNumber": "{{input:policynumber}}"\n}'}); ta.value=m.body;
        const check=()=>{ let ok=true; if(ta.value.trim()){ try{ JSON.parse(ta.value); }catch(e){ ok=false; } } ta.classList.toggle('invalid',!ok); };
        ta.addEventListener('input',()=>{ m.body=ta.value; check(); commit(); }); check();
        pbody.append(sec('body (JSON)',[ta,h('small',{class:'note'},'Supports placeholders such as {{input:field}}, {{global:name}}. Type {{ to pick a variable.')]));
      }
      pbody.append(
        sec('executionPolicy',h('div',{class:'grid2'},
          lbl('maxRetries',tin(m.executionPolicy,'maxRetries',{number:true,min:0})),
          lbl('retryDelayMs',tin(m.executionPolicy,'retryDelayMs',{number:true,min:0})))));
      break;

    case 'agent':
      pbody.append(
        sec('Agent',[
          agentPicker(n),
          lbl('agentId',agIdInput(n)),
          h('div',{class:'grid2'},
            lbl('agentRevisionNo',tin(m,'agentRevisionNo',{number:true,min:0})),
            lbl('bindingMode',tin(m,'bindingMode',{list:'bindingModes'}))),
          typeof agRevHint==='function' ? agRevHint(n) : null]),      // a newer revision on the backend (js/backend.js)
        sec('promptPaths',[listEditor(m.promptPaths,[{key:'alias',ph:'policyNumber'},{key:'path',ph:'global.policyNumber',ac:'path'}],newPathRow,'Add path'),
          h('small',{class:'note'},'alias → path: values injected into the agent prompt (global.x or context.x), each under its alias. A path that does not exist makes the node fail (NODE_EXECUTION_FAILED).')]),
        sec('filePaths — files the agent looks at',[listEditor(m.filePaths,[{key:'alias',ph:'document'},{key:'path',ph:'context.fileUrl',ac:'path'}],newPathRow,'Add file'),
          h('small',{class:'note'},'Optional. alias → path to a file link, or to a list of links (image or PDF). The backend downloads the file and attaches it for the model; the prompt refers to it by its alias. With no entries the key is left out of the JSON.')]),
        outputSchemaSec(n),
        cacheSec(n),
        h('datalist',{id:'bindingModes'},h('option',{value:'reference'})));
      break;

    case 'loop': {
      const others=state.nodes.filter(x=>x.id!==n.id && x.type!=='start' && x.type!=='end');
      const pick=others.length ? h('div',{class:'pick'}, others.map(o=>{
        const i=h('input',{type:'checkbox',checked:m.bodyNodeIds.includes(o.id)});
        i.addEventListener('change',()=>{
          m.bodyNodeIds = i.checked ? [...m.bodyNodeIds.filter(b=>b!==o.id), o.id] : m.bodyNodeIds.filter(b=>b!==o.id);
          state.nodes.forEach(x=>{ if(x!==n && x.type==='loop') x.meta.bodyNodeIds=x.meta.bodyNodeIds.filter(b=>!(i.checked && b===o.id)); });   // a node belongs to only one Loop
          renderEdges();
          commit();
        });
        return h('label',{},i,h('span',{},`${o.name} `,h('small',{style:'color:var(--muted)'},`(${o.id})`)));
      })) : h('small',{class:'note'},'There are no other nodes to put in the loop yet — add some nodes first.');
      pbody.append(
        sec('Loop',[
          lbl('mode',tin(m,'mode',{list:'loopModes'})),
          lbl('collectionPath',tin(m,'collectionPath',{ph:'$.data',ac:'path'}),'JSONPath to the array to iterate over'),
          h('div',{class:'grid2'}, lbl('itemAlias',tin(m,'itemAlias',{ph:'currentItem'})), lbl('indexAlias',tin(m,'indexAlias',{ph:'currentIndex'}))),
          h('small',{class:'note'},'No separate loop scope: at every iteration the first node of the body gets context = { itemAlias, indexAlias, accumulator? }; global is unchanged. The loop output is results[] (plus accumulator for Reduce / DoUntil). globalOutputs cannot be used inside the body.'),
          lbl('maxIterations',tin(m,'maxIterations',{number:true,min:1})),
          chk(m,'continueOnIterationError','continueOnIterationError — keep going when an iteration fails (true/false)')]),
        sec('bodyNodeIds — nodes that run on every iteration',[pick,h('small',{class:'note'},'The body can contain several nodes: connect body → node 1 → node 2 → … → back to the Loop (continue). A node connected after a body node is added here automatically.')]),
        h('datalist',{id:'loopModes'},h('option',{value:'SequentialForEach'})));
      break; }

    case 'tool':
      pbody.append(
        sec('MCP Tool',lbl('toolRegistryId',tin(m,'toolRegistryId',{ph:'GUID of the tool in the registry'}))),
        sec('argumentBindings',[
          listEditor(m.argumentBindings,[{key:'key',ph:'request'},{key:'value',ph:'context',ac:'path'}],()=>({key:'',value:''}),'Add argument'),
          h('small',{class:'note'},'tool argument name → data source (e.g. context)')]));
      break;

    case 'filter': {
      const issues=h('div',{id:'fltIssues'}), outIssues=h('div',{id:'fltOutIssues'}); refreshFilterIssues(n,issues,outIssues);
      const conds=h('div'), drawConds=()=>conds.replaceChildren(conditionsEditor(m.conditions,m)); drawConds();
      pbody.append(
        sec('Source list',[
          lbl('collectionPath',tin(m,'collectionPath',{ph:'$.data.items',ac:'path'}),'Path of the input list to filter'),
          lbl('itemAlias',aliasInput(m,drawConds),'Name of the current item in the conditions: item → item.status. Rename it and the conditions follow.')]),
        sec('Filter conditions',[issues,
          lbl('matchMode',sel(m,'matchMode',['all','any']),'all = every condition must match (AND) · any = at least one (OR)'),
          conds,
          h('small',{class:'note'},'path starts with the itemAlias: item.status, item.address.city, or item alone to test the item itself (lists of plain values). A name typed without the alias gets it when you leave the field. true / false / numbers are typed; wrap in double quotes to keep text ("123"). in / notIn take comma-separated values.')]),
        sec('Output',[outIssues,
          lbl('limit (optional)',tin(m,'limit',{ph:'empty = keep all'}),'Keep at most the first N items that match, in list order. Whole number of 1 or more; empty = no limit, and the key is left out of the JSON.'),
          lbl('outputVariable',tin(m,'outputVariable',{ph:'filteredItems'}),'Field of this node\'s output that holds the filtered list — the next node reads it as context.<name>'),
          h('small',{class:'note'},'The output also has firstItem: the first matching item, or null when nothing matches. The next node reads context.firstItem, no [0] needed. When it is null, a path inside it such as context.firstItem.id does not exist, and a node that reads a missing path fails. To branch on it, put a Switch on context.firstItem with an "is null" case.'),
          h('small',{class:'note'},'The result goes to context for the next node only. To keep the list for every later node, write it to global with globalOutputs below (path filteredItems), or read it later as nodes.<nodeId>.filteredItems.'),
          h('small',{class:'note'},'No JSON sample exists for this node — the structure is a guess; adjust it if your backend differs.')]));
      break; }

    case 'split': {
      const issues=h('div',{id:'fltIssues'}); refreshFilterIssues(n,issues);
      const cases=h('div'), drawCases=()=>cases.replaceChildren(splitCasesEditor(n)); drawCases();
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Divides a list over several branches. Each item goes to the first case it matches, from top to bottom; items that match no case go to default. Several branches can get items in the same run; a branch without items is skipped.'),
        sec('Source list',[
          lbl('collectionPath',tin(m,'collectionPath',{ph:'$.data.items',ac:'path'}),'Path of the input list to split'),
          lbl('itemAlias',aliasInput(m,()=>{ drawCases(); renderEdges(); }),'Name of the current item in the conditions: item → item.status. Rename it and the conditions follow.')]),
        sec('cases',[issues,
          cases,
          h('small',{class:'note'},'Drag from an empty dot of the node to another node → a case is added when needed. Case i ↔ SourceHandle output-i, the same as for a Switch.'),
          h('small',{class:'note'},'matchMode: all = every condition must match (AND) · any = at least one (OR). path starts with the itemAlias: item.status, item.address.city, or item alone to test the item itself (lists of plain values). A name typed without the alias gets it when you leave the field. true / false / numbers are typed; wrap in double quotes to keep text ("123"). in / notIn take comma-separated values.')]),
        sec('Output of each branch',[
          lbl('outputVariable',tin(m,'outputVariable',{ph:'items'}),'Field that holds the items of the branch, always a list — the first node of every branch reads it as context.<name>'),
          h('small',{class:'note'},'The output also has firstItem: the first item of the branch. A branch without items is skipped, so in a branch that runs the list has at least one item and context.firstItem.id can be read.'),
          h('small',{class:'note'},'A branch gets only these two keys, not the rest of the context. Read a value from before the split by its node: nodes.<nodeId>.<field> (type nodes. for suggestions), or keep it with globalOutputs and read global.<name>.'),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-conditional-split.md).')]));
      break; }

    case 'fork': {
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Splits the flow into several branches without any condition: every branch runs, and every branch receives the same data, the context this node received, unchanged. Put a Merge after the branches to wait for all of them and read each result under its own name.'),
        sec('Branches',[forkEditor(n),
          h('small',{class:'note'},'Drag from the empty dot of the node to another node → a branch is added. Branch i ↔ SourceHandle output-i.'),
          h('small',{class:'note'},'If a branch fails, the run fails and the Merge does not start. Parallel: branches already running are stopped. Sequential: later branches do not start. Inside a Loop body continueOnIterationError decides as usual.'),
          h('small',{class:'note'},'A branch cannot read the nodes of another branch (nodes.<nodeId>), not even in sequential mode: read them after the Merge.'),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-fork.md).')]));
      break; }

    case 'merge': {
      const issues=h('div',{id:'fltIssues'}); refreshFilterIssues(n,issues);
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Waits until every branch that runs has finished, then continues once. A branch that did not run is not waited for. The next node reads the result of each branch under its own name: context.<name>.<field>.'),
        sec('inputs — branches',[issues,
          mergeInputsEditor(n),
          h('small',{class:'note'},'Drag from a node to the Merge to add a branch. Branch i ↔ TargetHandle input-i. The order only changes how the edges are drawn, not the result.'),
          h('small',{class:'note'},'The next node reads by these names, so after renaming a branch change context.<name> there too; Validate lists the places that no longer fit.'),
          h('small',{class:'note'},'A branch that did not run gives null: context.<name> exists, but a path inside it such as context.<name>.id does not, and a node that reads a missing path fails.'),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-merge.md).')]));
      break; }

    case 'join': {
      const issues=h('div',{id:'joinIssues'}); refreshJoinIssues(n,issues);
      const keys=joinKeysEditor(m), la=joinAlias(m,'left'), ra=joinAlias(m,'right'), name=m.outputVariable.trim()||'items';
      const list=side=>[
        lbl(side+'CollectionPath',tin(m,side+'CollectionPath',{ph:side==='left'?'context.selfies':`${NODES}.aggregate-1.values`,ac:'path'}),`Path of the ${side} list: context.<field>, global.<name> or ${NODES}.<nodeId>.<field>`),
        lbl(side+'Alias',joinAliasInput(m,side,keys.draw),`Name of the ${side} item: used in the key paths (${joinAlias(m,side)}.customerId) and as its key in each pair of the output. Rename it and the keys follow.`)];
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Pairs the items of two lists whose keys are equal, like JOIN in SQL. Example: each selfie with the ID card of the same customerId → { selfie, idCard }. The two lists are read by path, so they can come from any earlier node.'),
        sec('Mode',[issues,
          lbl('mode',sel(m,'mode',JOIN_MODES),'byKey: pair items whose keys are equal. Appending two lists and pairing by position will be added here later.')]),
        sec('Left list',list('left')),
        sec('Right list',list('right')),
        sec('Keys — every pair must be equal',[keys.box,
          h('small',{class:'note'},'An item whose key is missing, null or "" is never paired. 1 and "1" are equal; text is compared exactly (upper and lower case differ).')]),
        sec('Matching',[
          lbl('joinType',sel(m,'joinType',JOIN_TYPES),'inner: only items that found a partner · left: also every left item without one (right = null) · right: the other way round · full: both'),
          lbl('multipleMatches',sel(m,'multipleMatches',JOIN_MULTI),'When a left item matches several right items — all: one pair per match (as in SQL) · first: only the first right item in list order')]),
        sec('Output',[
          lbl('outputVariable',tin(m,'outputVariable',{ph:'items'}),'Field of this node\'s output that holds the list of pairs — the next node reads it as context.<name>'),
          h('small',{class:'note'},`Each pair is { ${la}: …, ${ra}: … }. The output also has ${JOIN_COUNT} (number of pairs), ${JOIN_UNMATCHED_LEFT} and ${JOIN_UNMATCHED_RIGHT} (the items of each list that found no partner, whatever the joinType). Later nodes read ${NODES}.${n.id}.${name}.`),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-join.md).')]));
      break; }

    case 'aggregate': {
      const issues=h('div',{id:'aggIssues'}); refreshAggIssues(n,issues);
      const vp=h('div'), drawVp=()=>{
        const i=tin(m,'valuePath',{ph:aliasOf(m)+'.url',ac:'item'});
        i.title=`${aliasOf(m)} = the item itself · ${aliasOf(m)}.field = a field of it`;
        i.addEventListener('change',()=>{      // typed without the alias (url) → item.url; a data scope (global.x) is left as typed and reported
          const t=plainPath(m.valuePath); if(!t || /^(global|input|context|secret|nodes)[.:]/i.test(t) || hasAlias(t,aliasOf(m))) return;
          m.valuePath=i.value=toAliasPath(t,aliasOf(m)); commit();
        });
        vp.replaceChildren(lbl('valuePath',i,`What to take from each item: ${aliasOf(m)}.url, ${aliasOf(m)}.file.fileId, or ${aliasOf(m)} for the item itself. A name typed without the alias gets it when you leave the field.`));
      }; drawVp();
      const name=m.outputVariable.trim()||'values';
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Collects one field of every item of a list into one list, like Aggregate in n8n. Use it when the number of items is only known at run time, e.g. to turn context.documents (each with a url) into a list of links for the filePaths of an Agent.'),
        sec('Source list',[issues,
          lbl('collectionPath',tin(m,'collectionPath',{ph:'context.documents',ac:'path'}),`Path of the input list: context.<field>, global.<name> or ${NODES}.<nodeId>.<field> — after a Loop: ${NODES}.<loopId>.results`),
          lbl('itemAlias',aliasInput(m,drawVp),'Name of the current item in valuePath: item → item.url. Rename it and valuePath follows.')]),
        sec('Field to collect',[vp,
          chk(m,'skipEmpty','skipEmpty — leave out items where the value is missing, null or "" (off: a missing value is kept as null, so value i belongs to item i)'),
          chk(m,'flatten','flatten — when the value is itself a list, add its elements one by one instead of the list (one level)'),
          chk(m,'unique','unique — keep only the first of equal values')]),
        sec('Output',[
          lbl('outputVariable',tin(m,'outputVariable',{ph:'values'}),'Field of this node\'s output that holds the list — the next node reads it as context.<name>'),
          h('small',{class:'note'},`The output also has ${AGG_COUNT}: how many values the list holds (0 when the list is empty; the node still succeeds). Later nodes read ${NODES}.${n.id}.${name}, for example as the path of an Agent filePaths entry.`),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-aggregate.md).')]));
      break; }

    case 'file': {
      const issues=h('div',{id:'fileIssues'}), pdf=m.operation==='pdfPages'; refreshFileIssues(n,issues);
      pbody.append(...[
        h('p',{class:'note',style:'margin:12px 0 0'},'Works on one file and puts out a new file; the source file is not changed. Files move between nodes as a file object { fileId, fileName, mimeType, size }: the backend keeps the bytes in its own storage and finds them by fileId.'),
        sec('File',[issues,
          lbl('operation',sel(m,'operation',Object.keys(FILE_OPS),()=>buildPanel(n)),FILE_OPS[m.operation]||'This operation is not known to the builder; it is exported as it is.'),
          lbl('filePath',tin(m,'filePath',{ph:`${NODES}.http-1.${FILE_OUT}`,ac:'path'}),`Path of the file object to read: ${NODES}.<nodeId>.<field>, context.<field> or global.<name>. Type ${NODES}. for suggestions.`)]),
        pdf ? sec('Pages',[
          h('div',{class:'grid2'},
            lbl('skip',tin(m,'skip',{ph:'0'}),'Pages to leave out at the start. Empty = 0.'),
            lbl('take',tin(m,'take',{ph:'empty = all the rest'}),'Pages to keep after that. Empty = every page that is left; the key is then left out of the JSON.')),
          h('small',{class:'note'},'Example: a 10-page PDF with skip 2 and take 3 keeps pages 3, 4 and 5. A take larger than what is left keeps what is left. When skip leaves no page, or the file is not a PDF, the node fails.')]) : null,
        sec('Output',[
          h('small',{class:'note'},`The next node reads context.${FILE_OUT} (the new file object) and context.${FILE_PAGES} (how many pages it has). Later nodes read ${NODES}.${n.id}.${FILE_OUT}.`),
          h('small',{class:'note'},'New node: the backend has to implement it first (docs/node-file.md).')])].filter(Boolean));      // no Pages section for another operation
      break; }

    case 'setvar':
      pbody.append(sec('mappings',[
        mappingsEditor(m.mappings),
        h('small',{class:'note'},'Each mapping sets one field (targetField) of a NEW output object, from a path (sourcePath, e.g. context.customer.id or global.policyNumber) or a constant (literal). Constants: true / false / numbers are typed, {…} / […] are parsed as JSON, wrap in double quotes to keep text ("123").'),
        h('small',{class:'note'},'A sourcePath that starts with = is a function expression, e.g. =last(split(context.q, \'.\')) or =upper(trim(global.name)); type = for the functions. Works in every path field, and as {{= … }} in HTTP url, headers and body (docs/expressions.md).'),
        h('small',{class:'note'},'The result is this node\'s output → the context of the NEXT node only. Set Variable does not write to global: to keep a value for later nodes, add it under globalOutputs below.'),
        h('small',{class:'note'},'Structure follows the backend description (mappings: targetField + sourcePath | literal); the exact key name for constants (literal) is unconfirmed.')]));
      break;

    case 'ifelse': {
      const issues=h('div',{id:'ifIssues'}); refreshIfIssues(n,issues);
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Checks the conditions and sends the data it received, unchanged, to the true or the false output. The next node reads the same context as this node. The backend checks only this one branch, so the node always has two ways out.'),
        sec('Branch (true)',[issues, ifEditor(n),
          h('small',{class:'note'},'property is the path of the value to test, as in every other path field: context.<field>, global.<name> (input.<name> is the same), or nodes.<nodeId>.<field>. Type for suggestions. value is exported as text; GreaterThan / LessThan compare as numbers.'),
          h('small',{class:'note'},'A property that does not exist at run time does not stop the run: the condition is not met (IsEmpty is met). Contains: text contains value, or a list holds an item equal to value. IsEmpty: missing, null, "", [] or {}.'),
          h('small',{class:'note'},'When the branch does not run, a Merge after it gets "not taken" for it (null under its branch name). Spec: docs/node-if-else.md.')]));
      break; }

    case 'switch': {
      const swIssues=h('div',{id:'swIssues'}); refreshSwitchIssues(n,swIssues);
      pbody.append(
        h('p',{class:'note',style:'margin:12px 0 0'},'Output: the context this node received, unchanged, plus matchedCase = { label, value, isDefault }. The next node reads context.matchedCase.label. On the default branch: label "default", value null, isDefault true. On an "is null" case: its label, value null, isDefault false.'),
        sec('Condition',[lbl('expressionPath',tin(m,'expressionPath',{ph:'$.status',ac:'path'}),'Value used to branch'),
          lbl('defaultCase',tin(m,'defaultCase',{ph:'(optional) default branch'}))]),
        sec('cases',[
          swIssues,
          casesEditor(n),
          h('small',{class:'note'},'Cases are checked from top to bottom; the first match is taken. "is null" matches when the value at expressionPath exists and is null. To branch when a Filter found nothing, set expressionPath to context.firstItem (not to a field inside it) and add an "is null" case; the other branches can then read context.firstItem.id safely.'),
          h('small',{class:'note'},'Drag from the empty dot of the Switch to a node → a new case is added automatically; fill in its label + match value, both are shown on the edge. Case i ↔ SourceHandle output-i. The orange "default" dot at the bottom is always there (SourceHandle "default").'),
          h('small',{class:'note'},'No JSON sample exists for this node — the structure is a guess; adjust it if your backend differs.')]));
      break; }

    case 'end':
      pbody.append(h('p',{class:'note',style:'margin:12px 0'},'Finish node — it has no config of its own (metadata: {}).'));
      break;
  }
  if(GLOBAL_OUT_TYPES.includes(n.type)){ if(!Array.isArray(m.globalOutputs)) m.globalOutputs=[];
    pbody.append(globalOutputsSec(n, n.type==='setvar' || m.globalOutputs.length>0)); }      // any node can write globals under an alias (docs/global-outputs.md)
  pbody.append(aiSec(n));      // AI edit: change this node with a prompt (js/ai-edit.js, docs/ai-edit.md)
  const jsonEd=h('textarea',{id:'jsonEdit',spellcheck:'false',...acAttr(n.type==='http'?'tpl':null)}), jsonErr=h('div',{id:'jsonErr',class:'note'});
  pbody.append(sec('Node JSON',[
    h('small',{class:'note'},'Edit configs / properties as JSON, then click Apply. Paste a full node object (displayName, metadata, position, nodeId) or just the metadata object. Keys left out fall back to their defaults.'+(n.type==='agent' ? ' Without the outputSchema key, outputSchema is switched off.' : '')
      +(hasCases(n) ? ' This view lists every case, blocked ones too; Export leaves the blocked ones out and numbers the rest again.' : '')
      +(hasInputs(n) ? ' This view lists every branch, blocked and unconnected ones too; Export leaves those out and numbers the rest again (input-0, input-1, …).' : '')),
    jsonEd,
    h('div',{class:'jsonbar'},
      h('button',{class:'btn sm',onclick:async()=>{ const ok=await copyText(jsonEd.value,jsonEd); jsonErr.textContent=ok?'✓ Copied':'Copy failed'; jsonErr.className='note '+(ok?'ok':'err'); }},'Copy'),
      h('button',{class:'btn sm',onclick:()=>{ jsonEd.blur(); refreshJson(n); jsonErr.textContent='Reset to the current node JSON'; jsonErr.className='note'; }},'Reset'),
      h('button',{class:'btn primary sm',onclick:()=>{
        try{ applyNodeJson(n,jsonEd.value); toast('✓ Node JSON applied','ok'); }
        catch(e){ jsonErr.textContent='⚠ '+e.message; jsonErr.className='note err'; }
      }},'Apply')),
    jsonErr],true));
  refreshJson(n);
}
