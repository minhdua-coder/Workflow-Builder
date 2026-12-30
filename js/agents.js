/* ===================== Agents tab ===================== */
/* Agent definitions live in their own localStorage key. Each stored record: {id, created, updated, json} where json is the exported agent JSON.
   The GUID is exported as the top-level "AgentId" (the sample agent JSON has no id field). */
const AG_KEY='workflow-builder-agents-v1';
const GUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let agents={items:{}}, agSelId=null, agFilter='';

/** UUID v7 style (time-ordered), falls back to random bytes when crypto is unavailable */
function genGuid(){
  const b=new Uint8Array(16);
  if(window.crypto&&crypto.getRandomValues) crypto.getRandomValues(b); else for(let i=0;i<16;i++) b[i]=Math.random()*256;
  let t=Date.now(); for(let i=5;i>=0;i--){ b[i]=t%256; t=Math.floor(t/256); }
  b[6]=(b[6]&15)|0x70; b[8]=(b[8]&63)|0x80;
  const x=[...b].map(v=>v.toString(16).padStart(2,'0')).join('');
  return `${x.slice(0,8)}-${x.slice(8,12)}-${x.slice(12,16)}-${x.slice(16,20)}-${x.slice(20)}`;
}
const isObj=v=>v!==null && typeof v==='object' && !Array.isArray(v);
/** case-insensitive property lookup */
const ci=(o,k)=>{ if(!isObj(o)) return undefined; if(k in o) return o[k]; const l=k.toLowerCase(), f=Object.keys(o).find(x=>x.toLowerCase()===l); return f===undefined?undefined:o[f]; };
const strOr=(v,d='')=>v==null?d:String(v);
const strArr=v=>Array.isArray(v)?v.map(String):[];
const arrOr=v=>Array.isArray(v)?v:[];
/** JSON Schema for the agent's output: an object, or null. A JSON string is parsed. */
function schemaObj(v){
  if(typeof v==='string'){ if(!v.trim()) return null; try{ v=JSON.parse(v); }catch(e){ throw new Error('OutputSchema is not valid JSON: '+e.message); } }
  if(v==null) return null;
  if(!isObj(v)) throw new Error('OutputSchema must be a JSON object (a JSON Schema) or null');
  return v;
}
/* ---- Agent OutputSchema (JSON Schema) → the node's outputSchema ----
 * Two different structures:
 *   agent: {type, properties:{name:{…}}, required:[names], additionalProperties, items, $ref …}
 *   node : {schemaId, version, description, allowAdditionalFields, fields:[{name,type,required,sensitive,description, fields + allowAdditionalFields (object) | items (array)}]}
 * The agent's schema is only read, never changed. Whatever the node structure has no place for is reported in `notes` ([{path,what}]) and never exported.
 * Values the agent does not state (schemaId, version, sensitive, additionalProperties when absent) stay as they are on the node, matched by field path.
 * The mapping table is in docs/data-scopes.md. */
const SCH_TYPE_ALIAS={int:'integer',long:'integer',float:'number',double:'number',decimal:'number',bool:'boolean',list:'array'};
const SCH_SILENT=['type','properties','required','items','prefixItems','additionalProperties','unevaluatedProperties','description','sensitive','x-sensitive','nullable',
  '$schema','$id','id','$anchor','$comment','$defs','definitions','title','example','examples','deprecated','readOnly','writeOnly','strict'];   // converted, reported separately, or plain annotations
const SCH_MAX_FIELDS=2000;
/** {name, strict, schema:{…}} · {type:"json_schema", json_schema:{schema}} · {format:{schema}} → the schema itself */
function unwrapSchema(js){
  for(let i=0;i<5 && isObj(js);i++){
    if(['properties','$ref','allOf','anyOf','oneOf','fields','items'].some(k=>k in js)) break;
    let inner=js.json_schema??js.jsonSchema??js.schema??js.Schema??(isObj(js.format)?js.format:undefined);
    if(typeof inner==='string'){ try{ inner=JSON.parse(inner); }catch(e){} }
    if(!isObj(inner)) break;
    js = inner.description==null && js.description!=null && !('$ref' in inner) ? {...inner, description:js.description} : inner;
  }
  return js;
}
/** A schema already written in the node's own shape (fields:[…]) → JSON Schema, so that one converter handles both */
function fromNodeShape(s){
  if(!isObj(s) || !Array.isArray(s.fields)) return s;
  const {fields,allowAdditionalFields,...rest}=s, named=fields.filter(f=>isObj(f) && f.name!=null);
  const own=f=>{
    const {name,required,fields:kids,items,allowAdditionalFields:al,...o}=f, ap=typeof al==='boolean' ? {additionalProperties:al} : {};
    if(String(o.type).toLowerCase()==='array'){
      if(isObj(items)) return {...o, items:own(items)};
      return Array.isArray(kids)&&kids.length ? {...o, items:fromNodeShape({type:'object',fields:kids,allowAdditionalFields:al})} : {...o,...ap};
    }
    return Array.isArray(kids)&&kids.length ? fromNodeShape({...o,fields:kids,allowAdditionalFields:al}) : {...o,...ap};
  };
  return {...rest, type:'object', properties:Object.fromEntries(named.map(f=>[String(f.name),own(f)])), required:named.filter(f=>f.required===true).map(f=>String(f.name)),
    ...(typeof allowAdditionalFields==='boolean' ? {additionalProperties:allowAdditionalFields} : {})};
}
const schTypes=k=>(Array.isArray(k.type)?k.type:k.type==null?[]:[k.type]).map(t=>String(t).trim().toLowerCase()).map(t=>SCH_TYPE_ALIAS[t]||t);
/** Types of a schema without `type`, read from its other keywords */
function schGuess(k){
  if(isObj(k.properties) || Array.isArray(k.required) || k.additionalProperties!==undefined || k.patternProperties) return ['object'];
  if(k.items!==undefined || k.prefixItems) return ['array'];
  const vals=Array.isArray(k.enum) ? k.enum : 'const' in k ? [k.const] : null;
  if(vals) return [...new Set(vals.map(v=>v===null?'null':Array.isArray(v)?'array':typeof v==='number'?(Number.isInteger(v)?'integer':'number'):typeof v))];
  if(['format','pattern','minLength','maxLength'].some(x=>x in k)) return ['string'];
  if(['minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf'].some(x=>x in k)) return ['number'];
  return [];
}
const schKinds=k=>{ const t=schTypes(k); return t.length ? t : schGuess(k); };
/** Convert. prev = the node's current outputSchema (its own values are kept). Returns {schema, notes}. */
function convertAgentSchema(js,prev){
  const notes=[], note=(path,what)=>{ if(!notes.some(x=>x.path===path&&x.what===what)) notes.push({path,what}); };
  const root=fromNodeShape(unwrapSchema(js));
  let count=0;
  const lookup=ref=>{
    if(typeof ref!=='string' || ref[0]!=='#') return undefined;
    for(const base of [root,js]){
      let c=base;
      try{ for(const p of ref.slice(1).split('/').slice(1)) c=c==null?undefined:c[decodeURIComponent(p).replace(/~1/g,'/').replace(/~0/g,'~')]; }catch(e){ c=undefined; }
      if(isObj(c)) return c;
    }
  };
  /** both must hold (allOf, or keywords next to a $ref) — a wins for texts */
  const both=(a,b)=>{
    const o={...b,...a};
    if(isObj(a.properties)&&isObj(b.properties)){
      o.properties={...a.properties};
      for(const [n,p] of Object.entries(b.properties)) o.properties[n]=Object.hasOwn(a.properties,n) ? {allOf:[a.properties[n],p]} : p;
    }
    if(Array.isArray(a.required)||Array.isArray(b.required)) o.required=[...new Set([...arrOr(a.required),...arrOr(b.required)])];
    if(isObj(a.items)&&isObj(b.items)) o.items={allOf:[a.items,b.items]};
    if(a.additionalProperties===false||b.additionalProperties===false) o.additionalProperties=false;
    const ta=schTypes(a), tb=schTypes(b);
    if(ta.length&&tb.length){ const t=ta.filter(x=>tb.includes(x)||(x==='integer'&&tb.includes('number'))); o.type=t.length?t:ta; }
    return o;
  };
  /** one of several (anyOf / oneOf with more than one real alternative) */
  const either=(list,kw,path)=>{
    const kinds=[...new Set(list.flatMap(schKinds))].filter(t=>t!=='null'), objs=list.filter(k=>schKinds(k).includes('object'));
    if(kinds.length===1 && kinds[0]==='object'){
      const props={};
      for(const k of objs) for(const [n,p] of Object.entries(isObj(k.properties)?k.properties:{}))
        props[n]=!Object.hasOwn(props,n) || JSON.stringify(props[n])===JSON.stringify(p) ? p : {anyOf:[props[n],p]};
      const o={type:'object', properties:props, required:objs.map(k=>arrOr(k.required)).reduce((a,b)=>a.filter(x=>b.includes(x)))};
      if(objs.every(k=>k.additionalProperties===false)) o.additionalProperties=false; else if(objs.some(k=>k.additionalProperties===true)) o.additionalProperties=true;
      note(path,`the choice between ${objs.length} object shapes (${kw}) — their fields are merged, required only when every shape requires it`);
      return o;
    }
    const vals=list.map(k=>Array.isArray(k.enum)?k.enum:'const' in k?[k.const]:null);
    if(vals.every(Boolean)) return {type:kinds, enum:[...new Set(vals.flat())]};
    note(path,`the choice between ${list.length} alternatives (${kw})`);
    return {...list[0], type:kinds};
  };
  /** Resolve $ref / allOf / anyOf / oneOf on this level → {k: plain keywords, seen: refs already open (to stop recursion)} */
  const flat=(s,path,seen)=>{
    if(!isObj(s)) return {k:{},seen};
    const {$ref,allOf,anyOf,oneOf,...own}=s; let k=fromNodeShape(own);
    if($ref!==undefined){
      const t=lookup($ref);
      if(!t) note(path,`the reference "${$ref}" (not found in this schema)`);
      else if(seen.includes($ref)){ note(path,`deeper levels of the recursive reference "${$ref}"`); k=both(k,{type:schKinds(t).length?schKinds(t):['object'], additionalProperties:true}); }
      else{ const r=flat(t,path,[...seen,$ref]); k=both(k,r.k); seen=r.seen; }
    }
    for(const x of arrOr(allOf)){ const r=flat(x,path,seen); k=both(k,r.k); seen=[...new Set([...seen,...r.seen])]; }
    for(const [kw,list] of [['anyOf',anyOf],['oneOf',oneOf]]) if(Array.isArray(list)){
      const rs=list.map(x=>flat(x,path,seen)), real=rs.filter(r=>{ const t=schKinds(r.k); return !(t.length===1&&t[0]==='null'); });
      if(real.length<rs.length) k={...k,nullable:true};
      if(!real.length) continue;
      seen=[...new Set(real.flatMap(r=>r.seen))];
      k=both(k, real.length===1 ? real[0].k : either(real.map(r=>r.k),kw,path));
    }
    return {k,seen};
  };
  const typeOf=(k,path)=>{
    const all=schKinds(k); if(all.includes('null')||k.nullable===true) note(path,'null is allowed');
    const ts=all.filter(t=>t!=='null'); let t=ts[0];
    if(ts.length>1){ if(ts.every(x=>x==='integer'||x==='number')) t='number'; else{ note(path,`more than one type (${ts.join(', ')}) — set to any`); return 'any'; } }
    if(!t) return 'any';
    if(!FIELD_TYPES.includes(t)){ note(path,`type "${t}" — set to string`); return 'string'; }
    return t;
  };
  const short=v=>{ const t=JSON.stringify(v)??String(v); return t.length>80 ? t.slice(0,77)+'…' : t; };
  /** report the keywords the node structure cannot hold */
  const leftovers=(k,path)=>{
    if(Array.isArray(k.enum)) note(path,`allowed values (${k.enum.slice(0,8).map(short).join(', ')}${k.enum.length>8?', …':''})`);
    if('const' in k) note(path,`fixed value ${short(k.const)}`);
    if(isObj(k.additionalProperties)&&Object.keys(k.additionalProperties).length) note(path,'the schema of additional properties — only "extra fields allowed" is kept');
    for(const x of Object.keys(k)) if(!SCH_SILENT.includes(x) && x!=='enum' && x!=='const') note(path, isObj(k[x])||Array.isArray(k[x]) ? x : `${x} ${short(k[x])}`);
  };
  /** additionalProperties → true / false, or undefined when the agent does not say */
  const extra=k=>{ const a=k.additionalProperties??k.unevaluatedProperties; return typeof a==='boolean' ? a : isObj(a) ? true : undefined; };
  /** one property (or the items of an array) → node field; was = the same field on the node, if there is one */
  const field=(name,raw,p,seen,was,required)=>{
    const {k:q,seen:sn}=flat(raw,p,seen), t=typeOf(q,p), sens=q.sensitive??q['x-sensitive'];
    const f=Object.assign(newField(),{name, type:t, required:required||(isObj(raw)&&raw.required===true), description:strOr(q.description),
      sensitive:typeof sens==='boolean' ? sens : !!(was&&was.sensitive)});
    leftovers(q,p);
    if(t==='object'){
      f.fields=children(q,p,sn,was&&was.fields);
      f.allowAdditionalFields=extra(q) ?? (was&&was.type==='object' ? was.allowAdditionalFields!==false : true);
    } else if(t==='array'){
      if(q.prefixItems||Array.isArray(q.items)) note(p,'item types by position');
      else if(q.items!==undefined) f.items=field('item',q.items,p+'[]',sn,was&&was.items,false);
    }
    return f;
  };
  const children=(k,path,seen,prevFields)=>{
    const props=isObj(k.properties)?k.properties:{}, req=arrOr(k.required), out=[];
    for(const r of req) if(!Object.hasOwn(props,r)) note(path?path+'.'+r:String(r),'listed in required, but not defined in properties');
    for(const [name,raw] of Object.entries(props)){
      const p=path?path+'.'+name:name;
      if(!name.trim()){ note(path||'(top level)','a property with an empty name'); continue; }
      if(++count>SCH_MAX_FIELDS){ note('(whole schema)',`fields after the first ${SCH_MAX_FIELDS}`); break; }
      out.push(field(name,raw,p,seen,arrOr(prevFields).find(f=>f.name===name),req.includes(name)));
    }
    return out;
  };
  const {k,seen}=flat(root,'(top level)',['#']), kinds=schKinds(k).filter(t=>t!=='null');
  const out=newSchema(strOr(k.schemaId)||(prev&&prev.schemaId)||'agent.output',false);
  out.version=Number(k.version)||Number(prev&&prev.version)||1;
  if(!kinds.includes('object')){      // nothing a list of named fields could describe: leave the node's fields alone
    note('(top level)', kinds.length ? `the result is of type ${kinds.join(' / ')} — a node outputSchema can only list the fields of an object, so the node keeps its own fields`
      : 'no properties found (is this a JSON Schema?) — the node keeps its own fields');
    out.fields=JSON.parse(JSON.stringify(prev&&prev.fields||[])); out.description=strOr(k.description)||(prev&&prev.description)||'';
    out.allowAdditionalFields=out.fields.length ? !!prev.allowAdditionalFields : true;
    return {schema:out,notes};
  }
  if(kinds.length>1||schKinds(k).includes('null')||k.nullable===true) typeOf({...k,type:['object',...schKinds(k).filter(t=>t!=='object')]},'(top level)');
  const {schemaId,version,...rest}=k; leftovers(rest,'(top level)');
  out.description=strOr(k.description);
  out.fields=children(k,'',seen,prev&&prev.fields);
  out.allowAdditionalFields = extra(k) ?? (out.fields.length ? !!(prev&&prev.allowAdditionalFields) : true);      // an object without any field stays open, otherwise nothing could pass
  return {schema:out,notes};
}
/** Put a converted agent OutputSchema into an Agent node's meta. With "Empty schema" checked (m.outputSchemaEmpty) the node keeps its empty schema
    and the agent's schema goes to m.outputSchemaKept, the copy that comes back when the box is unchecked. Returns the notes. */
function putAgentSchema(m,agentSchema){
  const empty=!!m.outputSchemaEmpty, r=convertAgentSchema(agentSchema, empty ? (m.outputSchemaKept||m.outputSchema) : m.outputSchema);
  if(empty) m.outputSchemaKept=r.schema; else m.outputSchema=r.schema;
  return r.notes;
}
/** Take the agent's OutputSchema into one Agent node's meta. The "Include outputSchema" switch and the "Empty schema" box are never touched. Returns the notes, or null when the agent is unknown / has no schema. */
function applyAgentSchema(m){
  const a=agFind(m.agentId); if(!a || !a.def.OutputSchema) return null;
  return putAgentSchema(m,a.def.OutputSchema);
}
/* "Empty schema" box of the Agent node (docs/data-scopes.md): the exported outputSchema is { schemaId, version, description, allowAdditionalFields: true, fields: [] }.
   m.outputSchemaEmpty and m.outputSchemaKept live in the browser only (saved workflow, undo); the export writes just the empty schema. */
const emptySchemaOf=s=>({...s, allowAdditionalFields:true, fields:[]});
const isEmptySchema=s=>!!s && s.allowAdditionalFields===true && Array.isArray(s.fields) && !s.fields.length;
function setSchemaEmpty(m,on){
  if(on===!!m.outputSchemaEmpty) return;
  if(on){ m.outputSchemaKept=m.outputSchema; m.outputSchema=emptySchemaOf(m.outputSchema); m.outputSchemaEmpty=true; }
  else { const k=m.outputSchemaKept; if(k) m.outputSchema={...k, schemaId:m.outputSchema.schemaId, version:m.outputSchema.version, description:m.outputSchema.description}; delete m.outputSchemaKept; delete m.outputSchemaEmpty; }
}
const lostToast=notes=>notes&&notes.length ? `\n${notes.length} detail(s) could not be carried over — see the node panel` : '';
/** "Not carried over" box for the panels (null when everything fits) */
function schemaNotesBox(notes){
  if(!notes.length) return null;
  const by=new Map(); notes.forEach(x=>by.set(x.path,[...(by.get(x.path)||[]),x.what]));
  const rows=[...by], max=12, li=([p,w])=>h('li',{style:'margin:2px 0;overflow-wrap:anywhere'},h('code',{},p),' — '+w.join('; '));
  return h('div',{class:'schlost',style:'margin:6px 0 0;padding:7px 9px;border:1px solid var(--warn);border-radius:8px;background:#fffaf0;font-size:12px;color:var(--text)'},
    h('b',{},'Not carried over to the node'), h('div',{style:'font-size:11px;color:var(--muted);margin-top:2px'},'The node outputSchema has no place for these. The agent keeps them.'),
    h('ul',{style:'margin:4px 0 0;padding-left:16px'},rows.slice(0,max).map(li)),
    rows.length>max ? h('details',{},h('summary',{style:'cursor:pointer'},`${rows.length-max} more`),h('ul',{style:'margin:4px 0 0;padding-left:16px'},rows.slice(max).map(li))) : null);
}
/** Broken rules of the outputSchema (the backend or OpenAI would reject it); null when there are none */
function schemaIssuesBox(list){
  if(!list.length) return null;
  return h('div',{class:'schbad',style:'margin:6px 0 8px;padding:7px 9px;border:1px solid var(--bad);border-radius:8px;background:#fff5f6;font-size:12px;color:var(--text)'},
    h('b',{},'Fix before running'), h('ul',{style:'margin:4px 0 0;padding-left:16px'},list.slice(0,12).map(x=>h('li',{style:'margin:2px 0;overflow-wrap:anywhere'},x.replace(/^outputSchema: /,''))), list.length>12?h('li',{},`${list.length-12} more — see Validate`):null));
}
/** Copy this agent's OutputSchema into every Agent node (in all saved workflows) that points at its GUID. Returns the number of nodes updated. */
function syncAgentNodes(rec){
  rec._sch=JSON.stringify(rec.def.OutputSchema);
  if(!rec.def.OutputSchema) return 0;
  histSettle();
  let c=0;
  for(const it of Object.values(lib.items)) for(const n of ((it.state&&it.state.nodes)||[])){
    if(n.type==='agent' && n.meta && String(n.meta.agentId||'').trim().toLowerCase()===rec.id){ putAgentSchema(n.meta,rec.def.OutputSchema); c++; }
  }
  if(c){ persist(); histRebase(); }      // following the Agents tab is not an undo step
  return c;
}
/** Push every agent schema that changed since the last sync */
const flushAgentSync=()=>Object.values(agents.items).forEach(r=>{ if(r._sch!==JSON.stringify(r.def.OutputSchema)) syncAgentNodes(r); });
const AG_KNOWN=['agentid','id','version','identity','agenttype','instructions','outputschema','outputjsonschema','model','channels','skills','tools','knowledge','connectedagents','memory','harness'];
const agFind=id=>agents.items[String(id||'').trim().toLowerCase()];
const agName=a=>a.def.Identity.DisplayName||a.def.Identity.SchemaName||'Untitled agent';

/** Parse an agent JSON object into the editable form {id|null, def, extra}. Missing keys fall back to defaults; unknown top-level keys are kept in `extra`. */
function normalizeAgent(j){
  if(!isObj(j)) throw new Error('Expected an agent object');
  if(Array.isArray(j.nodes) || j.workflowDefinition) throw new Error('This looks like a workflow, not an agent — use Import JSON in the Workflow tab');
  const idn=ci(j,'Identity'), ins=ci(j,'Instructions'), mod=ci(j,'Model'), mem=ci(j,'Memory');
  if(!isObj(idn) && !isObj(ins) && !isObj(mod)) throw new Error('Not an agent JSON — expected Identity / Instructions / Model');
  let id=[ci(j,'AgentId'),ci(j,'Id'),ci(idn,'AgentId'),ci(idn,'Id')].find(v=>v!=null && String(v).trim()!=='');
  id = id==null ? null : String(id).trim().toLowerCase();
  if(id!==null && !GUID_RE.test(id)) throw new Error(`AgentId "${id}" is not a valid GUID`);
  const num=v=>(v==null||v===''||!Number.isFinite(Number(v))) ? '' : Number(v);
  const ver=Number(ci(j,'Version'));
  const rp=ci(mem,'RetentionPolicy');
  const def={
    Version: Number.isFinite(ver)&&ver>0 ? ver : 1,
    Identity:{SchemaName:strOr(ci(idn,'SchemaName')), DisplayName:strOr(ci(idn,'DisplayName')), Description:strOr(ci(idn,'Description')), Tags:strArr(ci(idn,'Tags'))},
    AgentType:strOr(ci(j,'AgentType'),'Agent'),
    Instructions:{SystemPrompt:strOr(ci(ins,'SystemPrompt')), ResponseStyle:strOr(ci(ins,'ResponseStyle')), Guardrails:strArr(ci(ins,'Guardrails'))},
    OutputSchema:schemaObj(ci(j,'OutputSchema')??ci(j,'OutputJsonSchema')),
    Model:{Provider:strOr(ci(mod,'Provider')), Key:strOr(ci(mod,'Key')), Temperature:num(ci(mod,'Temperature')), MaxTokens:num(ci(mod,'MaxTokens'))},
    Channels:arrOr(ci(j,'Channels')), Skills:arrOr(ci(j,'Skills')),
    Tools:arrOr(ci(j,'Tools')).map(t=>({ToolRegistryId:strOr(ci(t,'ToolRegistryId')), BindingMode:strOr(ci(t,'BindingMode'),'tool'), DisplayName:strOr(ci(t,'DisplayName'))})),
    Knowledge:arrOr(ci(j,'Knowledge')), ConnectedAgents:arrOr(ci(j,'ConnectedAgents')),
    Memory:{Enabled:ci(mem,'Enabled')===true||ci(mem,'Enabled')==='true', RetentionPolicy: rp==null ? '' : (typeof rp==='string' ? rp : JSON.stringify(rp))},
    Harness: ci(j,'Harness')===undefined ? null : ci(j,'Harness'),
  };
  const extra={}; for(const k of Object.keys(j)) if(!AG_KNOWN.includes(k.toLowerCase())) extra[k]=j[k];
  return {id, def, extra};
}
/** Canonical agent JSON (key order of the sample; AgentId first; empty numbers / retention policy → null) */
function agentToJson(rec){
  const d=rec.def, nul=v=>(v===''||v==null||!Number.isFinite(Number(v))) ? null : Number(v);
  return Object.assign({
    AgentId:rec.id,
    Version:Number(d.Version)>0?Number(d.Version):1,
    Identity:{SchemaName:d.Identity.SchemaName, DisplayName:d.Identity.DisplayName, Description:d.Identity.Description, Tags:[...d.Identity.Tags]},
    AgentType:d.AgentType,
    Instructions:{SystemPrompt:d.Instructions.SystemPrompt, ResponseStyle:d.Instructions.ResponseStyle, Guardrails:[...d.Instructions.Guardrails]},
    OutputSchema:d.OutputSchema,
    Model:{Provider:d.Model.Provider, Key:d.Model.Key, Temperature:nul(d.Model.Temperature), MaxTokens:nul(d.Model.MaxTokens)},
    Channels:d.Channels, Skills:d.Skills,
    Tools:d.Tools.map(t=>({ToolRegistryId:t.ToolRegistryId, BindingMode:t.BindingMode, DisplayName:t.DisplayName})),
    Knowledge:d.Knowledge, ConnectedAgents:d.ConnectedAgents,
    Memory:{Enabled:!!d.Memory.Enabled, RetentionPolicy:d.Memory.RetentionPolicy===''?null:d.Memory.RetentionPolicy},
    Harness:d.Harness,
  }, rec.extra||{});
}
const mkRec=(id,n,created)=>({id, created:created||Date.now(), updated:Date.now(), def:n.def, extra:n.extra, _sch:JSON.stringify(n.def.OutputSchema)});      // _sch = the schema the nodes were last synced with
function saveAgents(){
  const items={}; for(const r of Object.values(agents.items)) items[r.id]={id:r.id,created:r.created,updated:r.updated,json:agentToJson(r)};
  try{ localStorage.setItem(AG_KEY,JSON.stringify({items})); }
  catch(e){ toast('Could not save agents to the browser (storage is blocked or full).\nUse "Export all" to keep a copy.','err'); }
  updateAgCount();
}
function loadAgents(){
  try{
    const raw=JSON.parse(localStorage.getItem(AG_KEY));
    for(const r of Object.values(raw&&raw.items||{})){
      try{ const n=normalizeAgent(r.json); const id=(n.id||r.id||genGuid()).toLowerCase(); agents.items[id]=Object.assign(mkRec(id,n,r.created),{updated:r.updated||Date.now()}); }catch(e){}
    }
  }catch(e){}
  agSelId=Object.keys(agents.items)[0]||null;
}
/** number of workflow nodes (in every saved workflow) that point at this agent GUID */
const agRefs=id=>Object.values(lib.items).reduce((c,it)=>c+(((it.state&&it.state.nodes)||[]).filter(n=>n.type==='agent' && n.meta && String(n.meta.agentId||'').trim().toLowerCase()===id).length),0);
const updateAgCount=()=>{ const c=Object.keys(agents.items).length; $('#agCount').textContent=c?`(${c})`:''; };

/** Create / update agents from parsed JSON: one object, an array, or { agents:[…] }. Missing AgentId → generated; an existing AgentId → that agent is overwritten. */
function importAgents(obj){
  const arr=Array.isArray(obj) ? obj : (isObj(obj)&&Array.isArray(obj.agents)) ? obj.agents : [obj];
  if(!arr.length) throw new Error('No agents found in the JSON');
  const norm=arr.map((a,i)=>{ try{ return normalizeAgent(a); }catch(e){ throw new Error(arr.length>1?`Agent #${i+1}: ${e.message}`:e.message); } });
  let added=0, updated=0, last=null;
  for(const n of norm){
    const id=n.id||genGuid(), old=agents.items[id];
    agents.items[id]=mkRec(id,n,old&&old.created); old?updated++:added++; last=id;
    syncAgentNodes(agents.items[id]);      // also for a new agent: imported workflows may already point at its GUID
  }
  agSelId=last; saveAgents(); setTab('agents');
  toast(`✓ Imported ${norm.length} agent(s): ${added} new`+(updated?`, ${updated} updated (same AgentId)`:''),'ok');
}

/* --- tabs --- */
function setTab(t){
  const ag=t==='agents', en=t==='envs';      // Environments tab: js/environments.js
  flushAgentSync();
  document.body.classList.toggle('tab-agents',ag);
  document.body.classList.toggle('tab-envs',en);
  $('#agentsView').hidden=!ag; $('#envsView').hidden=!en; $('#app').hidden=ag||en;
  document.querySelectorAll('#tabs .tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));
  if(ag){ select(null); renderAgentsUI(); } else commitHook=null;
  if(en){ select(null); renderEnvsUI(); } else renderEnvPick();
}
document.querySelectorAll('#tabs .tab').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));

/* --- list --- */
function renderAgentsUI(){ updateAgCount(); renderAgList(); renderAgEditor(); }
function renderAgList(){
  const box=$('#agItems'); box.textContent='';
  const q=agFilter.trim().toLowerCase();
  const list=Object.values(agents.items).filter(a=>!q || (agName(a)+' '+a.def.Identity.SchemaName+' '+a.id).toLowerCase().includes(q)).sort((a,b)=>agName(a).localeCompare(agName(b)));
  if(!list.length) box.append(h('div',{class:'agempty',style:'white-space:pre-line'}, Object.keys(agents.items).length ? 'No agent matches the search.' : 'No agents yet.\nClick “＋ New agent” or “Import JSON”.'));
  for(const a of list) box.append(h('div',{class:'agcard'+(a.id===agSelId?' on':''),'data-id':a.id,onclick:()=>agSelect(a.id)},
    h('b',{},agName(a)), h('small',{},a.def.Identity.SchemaName||'—'),
    h('small',{},h('code',{},a.id.slice(0,8)+'…'),` · ${a.def.Tools.length} tool(s)`),
    typeof agBeBadge==='function' ? agBeBadge(a) : null));      // needs Update draft / Publish (js/backend.js)
}
function agSelect(id){ agSelId=id; renderAgList(); renderAgEditor(); }
$('#agSearch').addEventListener('input',e=>{ agFilter=e.target.value; renderAgList(); });
$('#agNew').onclick=()=>{
  const n=normalizeAgent({Identity:{DisplayName:'New agent'}, Model:{Provider:'AzureAIFoundry',Key:'chatgpt-gpt-5.2'}});
  const rec=mkRec(genGuid(),n); agents.items[rec.id]=rec; agSelId=rec.id; agFilter=''; $('#agSearch').value='';
  saveAgents(); renderAgentsUI();
  const f=$('#agEditor [data-first]'); if(f){ f.focus(); f.select(); }
};
$('#agImport').onclick=()=>openImp('agent');
$('#agExportAll').onclick=()=>{
  const list=Object.values(agents.items).sort((a,b)=>agName(a).localeCompare(agName(b)));
  if(!list.length) return toast('There are no agents to export','err');
  showExp('Export all agents (JSON array)',JSON.stringify(list.map(agentToJson),null,2),`${list.length} agent(s)`,'agents');
};

/* --- editor --- */
/** Change an agent's GUID. Returns an error message, or '' on success. */
function agChangeId(rec,v){
  v=String(v).trim().toLowerCase();
  if(v===rec.id) return '';
  if(!GUID_RE.test(v)) return 'Not a valid GUID (expected xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)';
  if(agents.items[v]) return 'Another agent already uses this GUID';
  const refs=agRefs(rec.id);
  if(refs && !confirm(`${refs} workflow node(s) point to the current GUID and will NOT be updated.\nChange the GUID anyway?`)) return 'Cancelled';
  delete agents.items[rec.id]; rec.id=v; agents.items[v]=rec; agSelId=v; rec.updated=Date.now(); syncAgentNodes(rec);      // nodes may already point at the new GUID
  saveAgents(); renderAgList(); return '';
}
function agCommit(){
  const rec=agents.items[agSelId]; if(!rec) return;
  rec.updated=Date.now(); saveAgents(); renderAgList();
  const t=$('#agTitle'); if(t) t.textContent=agName(rec);
  const ta=$('#agJson'); if(ta && document.activeElement!==ta) ta.value=JSON.stringify(agentToJson(rec),null,2);
  if(!(document.activeElement && document.activeElement.id==='agSchema')) flushAgentSync();     // schema changed → push it to the Agent nodes using this agent. While typing, wait until the field is left: a half-typed name would drop that field's own settings on the node
}
/** Replace an agent from edited JSON text (an AgentId in it renames the agent) */
function applyAgentJson(rec,text){
  let j; try{ j=JSON.parse(text); }catch(e){ throw new Error('Invalid JSON: '+e.message); }
  const n=normalizeAgent(j);
  if(n.id && n.id!==rec.id){ const e=agChangeId(rec,n.id); if(e) throw new Error(e); }
  rec.def=n.def; rec.extra=n.extra; rec.updated=Date.now(); saveAgents();
  syncAgentNodes(rec);
}
/** JSON textarea for fields that stay raw (Channels, Skills, Knowledge, ConnectedAgents, Harness) */
function jsonField(obj,key){
  const t=h('textarea',{value:JSON.stringify(obj[key],null,2),spellcheck:'false'}); t.rows=3; t.style.minHeight='56px';
  t.addEventListener('input',()=>{
    try{ const v=JSON.parse(t.value); if(key!=='Harness' && !Array.isArray(v)) throw new Error('array'); obj[key]=v; t.classList.remove('invalid'); commit(); }
    catch(e){ t.classList.add('invalid'); }
  });
  return lbl(key,t,key==='Harness'?'Any JSON value, or null':'JSON array');
}
const OUT_EXAMPLE={type:'object',properties:{name:{type:'string'},age:{type:'integer'},occupation:{type:'string'}},required:['name','age','occupation']};
/** Editor for OutputSchema: a JSON Schema object; empty → null */
function outSchemaField(d){
  const t=h('textarea',{id:'agSchema',spellcheck:'false',placeholder:'{ "type": "object", "properties": { … }, "required": [ … ] }  — empty → null'});
  t.value=d.OutputSchema?JSON.stringify(d.OutputSchema,null,2):''; t.rows=10;
  const msg=h('small',{class:'note'},'Leave empty for no structured output (exported as null).'), lost=h('div');
  const drawLost=()=>{ lost.textContent=''; if(!d.OutputSchema) return; const c=convertAgentSchema(d.OutputSchema,null); lost.append(...[schemaIssuesBox(schemaIssues(c.schema)),schemaNotesBox(c.notes)].filter(Boolean)); };
  const apply=()=>{
    try{ d.OutputSchema=schemaObj(t.value); t.classList.remove('invalid'); msg.textContent=d.OutputSchema?'✓ Valid JSON object':'Leave empty for no structured output (exported as null).'; msg.className='note'; drawLost(); commit(); }
    catch(e){ t.classList.add('invalid'); msg.textContent='⚠ '+e.message; msg.className='note err'; }
  };
  t.addEventListener('input',apply);
  t.addEventListener('blur',()=>setTimeout(flushAgentSync));
  drawLost();
  return h('div',{},t,msg,lost,h('div',{class:'jsonbar'},
    h('button',{class:'btn',onclick:()=>{ t.value=JSON.stringify(OUT_EXAMPLE,null,2); apply(); }},'Insert example'),
    h('button',{class:'btn',onclick:()=>{ try{ const v=schemaObj(t.value); t.value=v?JSON.stringify(v,null,2):''; }catch(e){} }},'Format')));
}
function renderAgEditor(){
  const box=$('#agEditor'), st=box.scrollTop; box.textContent='';
  if(!document.body.classList.contains('tab-agents')) return;
  const rec=agents.items[agSelId];
  if(!rec){ commitHook=null; box.append(h('div',{class:'agempty',style:'white-space:pre-line;padding-top:80px'},'Select an agent on the left, or create a new one.\nEach agent has a GUID — type your own or let it be generated.')); return; }
  commitHook=agCommit;
  const d=rec.def, idn=d.Identity, ins=d.Instructions, mod=d.Model, mem=d.Memory;

  const idIn=h('input',{type:'text',value:rec.id,spellcheck:'false',placeholder:'GUID — leave empty to generate'}), idErr=h('small',{class:'note err'});
  const setId=v=>{ const e=agChangeId(rec,v); if(e && e!=='Cancelled'){ idErr.textContent=e; return; } idErr.textContent=''; idIn.value=rec.id; agCommit(); };
  idIn.addEventListener('change',()=>setId(idIn.value.trim()||genGuid()));
  const dn=tin(idn,'DisplayName'); dn.dataset.first='1';

  const jsonTa=h('textarea',{id:'agJson',spellcheck:'false'}), jsonMsg=h('div',{class:'note',id:'agJsonMsg'});
  jsonTa.value=JSON.stringify(agentToJson(rec),null,2);
  const say=(t,k)=>{ jsonMsg.textContent=t; jsonMsg.className='note '+(k||''); };
  const jsonSec=sec('Agent JSON',[jsonTa,jsonMsg,h('div',{class:'jsonbar'},
    h('button',{class:'btn',onclick:()=>{ jsonTa.value=JSON.stringify(agentToJson(rec),null,2); say(''); }},'Reset'),
    h('button',{class:'btn',onclick:async()=>{ if(await copyText(jsonTa.value,jsonTa)) toast('✓ JSON copied to clipboard','ok'); }},'Copy'),
    h('button',{class:'btn primary',onclick:()=>{
      try{ applyAgentJson(rec,jsonTa.value); toast('✓ Agent JSON applied','ok'); renderAgList(); renderAgEditor(); const s=$('#agJsonSec'); if(s) s.open=true; }
      catch(e){ say('⚠ '+e.message,'err'); }
    }},'Apply'))],false);
  jsonSec.id='agJsonSec';

  box.append(h('div',{class:'agwrap'},
    h('div',{class:'aghead'}, h('h2',{id:'agTitle'},agName(rec)),
      h('button',{class:'btn',onclick:()=>{
        const n=normalizeAgent(agentToJson(rec)); n.id=null; n.def.Identity.DisplayName=(idn.DisplayName||'Agent')+' (copy)'; if(idn.SchemaName) n.def.Identity.SchemaName=idn.SchemaName+'_copy';
        const c=mkRec(genGuid(),n); agents.items[c.id]=c; agSelId=c.id; saveAgents(); renderAgentsUI(); toast('Duplicated — the copy has a new GUID','ok');
      }},'Duplicate'),
      h('button',{class:'btn',onclick:()=>showExp(`Export agent — ${agName(rec)}`,JSON.stringify(agentToJson(rec),null,2),`AgentId ${rec.id}`,slugify(idn.SchemaName||idn.DisplayName,'agent'))},'Export JSON'),
      h('button',{class:'btn danger',onclick:()=>{
        const refs=agRefs(rec.id);
        if(!confirm(`Delete agent "${agName(rec)}"?`+(refs?`\n\n${refs} workflow node(s) reference this GUID; they keep the GUID but it will no longer be defined here.`:''))) return;
        delete agents.items[rec.id]; agSelId=Object.keys(agents.items)[0]||null; saveAgents(); renderAgentsUI();
      }},'Delete')),
    agBackendSec(rec),      // create / update / publish on the backend (js/backend.js)
    sec('Identifier — AgentId',[
      h('div',{class:'idrow'},idIn,h('button',{class:'btn',title:'Replace the GUID with a freshly generated one',onclick:()=>setId(genGuid())},'Generate')),
      idErr,
      h('small',{class:'note'},'Type a GUID if you already have one, or leave it generated. Exported as the top-level "AgentId" key; workflow Agent nodes reference this value as agentId.')]),
    sec('Identity',[
      lbl('SchemaName',tin(idn,'SchemaName',{ph:'agent_ocr'})),
      lbl('DisplayName',dn),
      lbl('Description',tarea(idn,'Description',{rows:3})),
      h('div',{class:'fld'},h('span',{},'Tags'),strList(idn.Tags,'tag','Add tag')),
      h('div',{class:'grid2'}, lbl('Version',tin(d,'Version',{number:true,min:1})), lbl('AgentType',tin(d,'AgentType')))]),
    sec('Instructions',[
      lbl('SystemPrompt',tarea(ins,'SystemPrompt',{rows:10})),
      lbl('ResponseStyle',tin(ins,'ResponseStyle')),
      h('div',{class:'fld'},h('span',{},'Guardrails'),strList(ins.Guardrails,'guardrail','Add guardrail'))]),
    sec('OutputSchema — JSON Schema of the result',[outSchemaField(d)]),
    sec('Model',[
      h('div',{class:'grid2'}, lbl('Provider',tin(mod,'Provider',{ph:'AzureAIFoundry'})), lbl('Key',tin(mod,'Key',{ph:'chatgpt-gpt-5.2'}))),
      h('div',{class:'grid2'}, lbl('Temperature',tin(mod,'Temperature',{number:true,min:0,step:'any'}),'Empty → null'), lbl('MaxTokens',tin(mod,'MaxTokens',{number:true,min:0}),'Empty → null'))]),
    sec('Tools',[
      listEditor(d.Tools,[{key:'DisplayName',ph:'DisplayName'},{key:'ToolRegistryId',ph:'ToolRegistryId'},{key:'BindingMode',ph:'tool'}],()=>({ToolRegistryId:'',BindingMode:'tool',DisplayName:''}),'Add tool')]),
    sec('Memory',[chk(mem,'Enabled','Enabled'), lbl('RetentionPolicy',tin(mem,'RetentionPolicy'),'Empty → null')]),
    sec('Channels · Skills · Knowledge · ConnectedAgents · Harness',[
      jsonField(d,'Channels'),jsonField(d,'Skills'),jsonField(d,'Knowledge'),jsonField(d,'ConnectedAgents'),jsonField(d,'Harness')],false),
    jsonSec));
  box.scrollTop=st;
}
