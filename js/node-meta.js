/* ===================== Node metadata & JSON conversion ===================== */
const FIELD_TYPES=['string','number','integer','boolean','object','array','any'];
const HTTP_METHODS=['GET','POST','PUT','PATCH','DELETE'];
const newField=()=>({name:'',type:'string',required:false,sensitive:false,description:'',fields:[],allowAdditionalFields:true,items:null});      // fields / allowAdditionalFields: type object · items: one field describing the elements, type array
const newSchema=(schemaId,allowAdditionalFields=true)=>({schemaId,version:1,description:'',allowAdditionalFields,fields:[]});

/* Filter node: keeps the items of a list that satisfy the conditions (matchMode all = AND, any = OR) */
const FILTER_OPS=['equals','notEquals','greaterThan','greaterThanOrEqual','lessThan','lessThanOrEqual','contains','notContains','startsWith','endsWith','in','notIn','matches','isEmpty','isNotEmpty','exists','notExists'];
const FILTER_NO_VALUE=['isEmpty','isNotEmpty','exists','notExists'];
const FILTER_TEXT_OPS=['contains','notContains','startsWith','endsWith','matches'];   // always compared as text
const newCondition=()=>({path:'', operator:'equals', value:''});
const filledCondition=c=>c.path.trim()!=='' || FILTER_NO_VALUE.includes(c.operator) || String(c.value)!=='';      // a row that is still blank is not exported
const conditionsOut=list=>list.filter(filledCondition).map(c=>{ const o={path:c.path, operator:c.operator}, v=conditionValueOut(c); if(v!==undefined) o.value=v; return o; });
/* Condition paths are written with the node's itemAlias: item = the element itself, item.status = its field status.
 * Older data had the path relative to the element (status, $.address.city, empty = the element itself); it is converted when it is read. */
const ALIAS_RE=/^[\p{L}_][\p{L}\p{N}_-]*$/u;
const ALIAS_TAKEN=['global','input','context','secret'];      // names of the data scopes
const aliasOf=m=>String(m.itemAlias??'').trim() || 'item';
const plainPath=p=>{ const t=String(p??'').trim(); return t==='$' ? '' : t.replace(/^\$(?=[.[])\.?/,''); };      // without the JSONPath root
const hasAlias=(p,a)=>p===a || p.startsWith(a+'.') || p.startsWith(a+'[');
const toAliasPath=(p,a)=>{ if(isExpr(p)) return String(p).trim(); const t=plainPath(p); return !t ? a : hasAlias(t,a) ? t : t[0]==='[' ? a+t : `${a}.${t}`; };
const swapAlias=(p,from,to)=>{ if(isExpr(p)) return exprMapRefs(p,v=>swapAlias(v,from,to),false); const t=plainPath(p); return hasAlias(t,from) ? to+t.slice(from.length) : p; };
const conditionLists=m=>m.cases ? m.cases.map(c=>c.conditions) : m.conditions ? [m.conditions] : [];      // Conditional Split: one list per case · Filter: one list · Aggregate: none (its valuePath follows the alias on its own)
/** Filter / Conditional Split saved before the alias was used in the paths */
function aliasPathsIn(m){
  m.itemAlias=aliasOf(m); m.aliasPaths=true;
  for(const c of conditionLists(m).flat()) if(filledCondition(c)) c.path=toAliasPath(c.path,m.itemAlias);
}
/** Messages for itemAlias and one list of conditions; who = text in front of each condition message */
function aliasIssues(m){
  const a=String(m.itemAlias??'').trim();
  if(!a) return ['itemAlias is empty — the conditions need a name for the current item'];
  if(!ALIAS_RE.test(a)) return [`itemAlias "${a}" is not valid (letters, digits, _ - ; must not start with a digit)`];
  if(ALIAS_TAKEN.includes(lc(a))) return [`itemAlias "${a}" is the name of a data scope — choose another name`];
  return [];
}
function pathIssues(m,list,who=''){
  const a=aliasOf(m), out=[];
  list.filter(filledCondition).forEach(c=>{
    const t=plainPath(c.path);
    if(isExpr(t)) return;      // an expression: js/expr.js checks it (exprIssues)
    if(!t) out.push(`${who}a condition has no path — write ${a}.field, or ${a} to test the item itself`);
    else if(!hasAlias(t,a)) out.push(`${who}"${c.path.trim()}" does not start with the itemAlias — a condition can only read the item: ${a}.field`);
    else if(/[.[]$/.test(t)) out.push(`${who}"${c.path.trim()}" is not complete`);
  });
  return out;
}
const conditionsIn=(list,alias)=>(Array.isArray(list)?list:[]).map(c=>({path:toAliasPath(c?.path??c?.field,alias), operator:FILTER_OPS.includes(c?.operator)?c.operator:'equals', value:conditionText(c?.value,c?.operator)}));
const matchModeIn=v=>String(v).toLowerCase()==='any'?'any':'all';
const FIRST_ITEM='firstItem';                 // key of the Filter output beside outputVariable: the first matching item, null when nothing matches
/** Filter limit: kept as the text that was typed. '' = no limit (undefined = key left out of the JSON); text that is no number is exported as it is, so it is reported and not lost */
const limitOut=v=>{ const t=String(v??'').trim(); return t==='' ? undefined : /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : t; };
const limitIn=v=>v==null ? '' : typeof v==='object' ? JSON.stringify(v) : String(v);
const filterIssues=n=>[...conditionIssues(n), ...filterOutIssues(n)];
const conditionIssues=n=>[...aliasIssues(n.meta), ...pathIssues(n.meta,n.meta.conditions)];
/** Filter: messages for limit and for an outputVariable that takes the name firstItem */
function filterOutIssues(n){
  const out=[], l=limitOut(n.meta.limit), name=n.meta.outputVariable.trim();
  if(l!==undefined && !(Number.isSafeInteger(l) && l>=1)) out.push(`limit must be a whole number of 1 or more, or empty to keep every matching item (now: ${n.meta.limit.trim()})`);
  if(lc(name.split('.')[0])===lc(FIRST_ITEM)) out.push(`outputVariable "${name}" collides with ${FIRST_ITEM}, the key that holds the first matching item — choose another name for the list`);
  return out;
}
/* Conditional Split: divides a list over its cases. Each item goes to the FIRST case it matches; items that match no case go to the default output.
 * A branch gets only its own items, in the shape of a Filter output: {outputVariable: [items], firstItem}. */
const OP_SIGN={equals:'=',notEquals:'≠',greaterThan:'>',greaterThanOrEqual:'≥',lessThan:'<',lessThanOrEqual:'≤'};
/** "status = valid and …" — shown on the edge when the case has no label; the alias (a) is left out to keep it short */
const caseSummary=(c,a)=>c.conditions.filter(filledCondition).map(x=>[swapAlias(x.path,a,'').replace(/^\./,'')||a,OP_SIGN[x.operator]||x.operator,FILTER_NO_VALUE.includes(x.operator)?'':String(x.value)].filter(Boolean).join(' ')).join(c.matchMode==='any'?' or ':' and ');
/** Conditional Split: messages for cases, conditions and outputVariable */
function splitIssues(n){
  const m=n.meta, out=aliasIssues(m), name=m.outputVariable.trim();
  if(!m.cases.length) out.push('no case defined — every item would go to the default output');
  m.cases.forEach((c,i)=>{
    const who=`case ${i+1}${c.label.trim() ? ` "${c.label.trim()}"` : ''}`, rows=c.conditions.filter(filledCondition);
    if(!rows.length) out.push(`${who} has no condition`);
    out.push(...pathIssues(m,rows,who+': '));
    rows.forEach(x=>{ if(!FILTER_NO_VALUE.includes(x.operator) && !String(x.value).trim()) out.push(`${who}: "${[x.path.trim(),x.operator].join(' ').trim()}" has no value (use isEmpty to test for empty text)`); });
  });
  if(!m.collectionPath.trim()) out.push('collectionPath is empty — choose the list to split');
  if(!name) out.push('outputVariable is empty — the branches need a name for their list');
  if(lc(name.split('.')[0])===lc(FIRST_ITEM)) out.push(`outputVariable "${name}" collides with ${FIRST_ITEM}, the key that holds the first item of the branch — choose another name for the list`);
  return out;
}
/* Merge: waits for every branch that runs and puts the output of each one under its own name: context.<alias>. */
const isReturn=e=>inBody(byId(e.to),byId(e.from));      // the edge that closes a loop
/** All nodes that run before edge x into Merge n. n itself is only in the set when the branch starts after the Merge. */
function branchNodes(n,x){
  const seen=new Set([x.from]), q=[x.from];
  while(q.length){ const c=q.shift(); if(c===n.id) continue; for(const e of state.edges) if(e.to===c && !isReturn(e) && !seen.has(e.from)){ seen.add(e.from); q.push(e.from); } }
  return seen;
}
/** Can the branch of edge x be skipped in a run in which the Merge does run? Yes when it needs an output of a Switch / Conditional Split that another branch does not need. */
function maySkip(n,x){
  const ins=state.edges.filter(e=>e.to===n.id).map(e=>({e,nodes:branchNodes(n,e)})), me=ins.find(i=>i.e===x);
  const portsTo=(s,i)=>state.edges.filter(o=>o.from===s.id && (o===i.e || i.nodes.has(o.to))).map(o=>o.port);
  return [...me.nodes].map(byId).filter(s=>hasCases(s) && !isFork(s)).some(      // every branch of a Fork runs, so a Fork never makes a branch skippable
    s=>{ const mine=portsTo(s,me); return ins.some(i=>{ const p=portsTo(s,i); return i!==me && !(p.length && p.every(k=>mine.includes(k))); }); });
}
const BRANCH_RE=/^[A-Za-z_][A-Za-z0-9_-]*$/;      // no dot: context.a.b would be field b of branch a
/** Merge: messages for the branches and their names */
function mergeIssues(n){
  const out=[], ins=n.meta.inputs, seen=new Set(), k=ins.filter((x,i)=>inputLive(n,i)).length;
  if(k<2) out.push(`${k ? 'only 1 branch is' : 'no branch is'} connected — connect at least 2 nodes to the Merge`);
  ins.forEach((x,i)=>{
    const a=x.alias.trim(), e=inEdge(n,i), who=`branch ${i+1}${a ? ` "${a}"` : ''}`;
    if(!inputLive(n,i)){      // left out of the export: only say so for an unconnected one (a blocked one is on purpose)
      if(!e) out.push(`${who} is not connected — it is left out of the exported JSON; connect a node to its dot, or remove it`);
      return;
    }
    if(!a) out.push(`${who} has no name`);
    else if(!BRANCH_RE.test(x.alias)) out.push(`${who}: the name is not valid (letters without accents, digits, _ - ; must not start with a digit)`);
    if(a && seen.has(lc(a))) out.push(`the name "${a}" is used by two branches — one result would overwrite the other`); seen.add(lc(a));
    if(branchNodes(n,e).has(n.id)) out.push(`${who} starts after this Merge, so the Merge would wait for itself`);
  });
  return out;
}
/** expressionPath of a Switch as names inside context (context.a.b → ['a','b']); null for every other path */
const contextPath=p=>{ const m=/^(?:\$\.)?context\.(.+)$/i.exec(String(p??'').trim()); return m && m[1].split('.'); };
/** Switch: messages for "is null" cases (nothing is reported for a Switch without them) and for operators that do not exist */
function switchIssues(n){
  const out=[], cs=n.meta.cases, who=i=>`case ${i+1}${cs[i].label.trim() ? ` "${cs[i].label.trim()}"` : ''}`, nulls=cs.map((c,i)=>isNullCase(c)?i:-1).filter(i=>i>=0);
  cs.forEach((c,i)=>{ if(!['equals',IS_NULL].includes(caseOp(c))) out.push(`${who(i)}: operator "${caseOp(c)}" does not exist — use equals or ${IS_NULL}`); });
  nulls.slice(1).forEach(i=>out.push(`${who(i)} is never reached: ${who(nulls[0])} already takes null`));
  if(nulls.length){
    const path=n.meta.expressionPath.trim(), at=contextPath(path);
    if(!path) out.push(`expressionPath is empty — ${who(nulls[0])} needs the path of the value to test`);
    const vars=at && varsAt(n).filter(v=>v.scope==='context');
    if(at) for(let k=1;k<at.length;k++){
      const parent=at.slice(0,k).join('.');
      if(!vars.some(v=>lc(v.path)===lc(parent) && v.type.split(' | ').includes('null'))) continue;
      out.push(`expressionPath reads a field inside context.${parent}, which can be null itself. The path is then missing, which is not the same as null: the node fails and ${who(nulls[0])} is not taken. Use context.${parent}`); break;
    }
  }
  return out;
}
/** Typed value for the JSON: "true"/"false"/numbers become real booleans/numbers; wrap in double quotes to keep text ("123"). */
function conditionValueOut(c){
  const typed=v=>{ const t=String(v).trim(); if(/^".*"$/.test(t) && t.length>=2){ try{ return JSON.parse(t); }catch(e){ return t.slice(1,-1); } } return coerce(t); };
  if(FILTER_NO_VALUE.includes(c.operator)) return undefined;
  if(c.operator==='in'||c.operator==='notIn') return (String(c.value).match(/"(?:[^"\\]|\\.)*"|[^,]+/g)||[]).map(x=>x.trim()).filter(x=>x!=='').map(typed);
  if(FILTER_TEXT_OPS.includes(c.operator)) return String(c.value);
  return typed(c.value);
}
/** JSON value → editor text: strings that would be read back as numbers / booleans (or contain commas / quotes) are shown in double quotes */
function conditionText(v,op){
  const one=x=>{
    if(typeof x!=='string') return JSON.stringify(x);
    const t=x.trim(), looksTyped=t!=='' && (!isNaN(t) || t==='true' || t==='false');
    return FILTER_TEXT_OPS.includes(op) ? x : (looksTyped || x!==t || /[",]/.test(x)) ? JSON.stringify(x) : x;
  };
  return v==null ? '' : Array.isArray(v) ? v.map(one).join(',') : one(v);
}
/* Set Variable = mapping node. mappings[] {targetField, sourcePath | literal} build a NEW output object; it becomes the context of the next node.
 * It never writes to global — use globalOutputs for that. Editor rows: {targetField, source:'sourcePath'|'literal', sourcePath, literal} */
const FIELD_NAME_RE=/^[A-Za-z_][A-Za-z0-9_.-]*$/;
const newMapping=()=>({targetField:'', source:'sourcePath', sourcePath:'', literal:''});
/** Constant typed from text: true/false/numbers, {…} / […] as JSON, "double quotes" keep text */
function typedConstant(v){
  const t=String(v).trim();
  if(/^".*"$/.test(t) && t.length>=2){ try{ return JSON.parse(t); }catch(e){ return t.slice(1,-1); } }
  if(/^[\[{]/.test(t)){ try{ return JSON.parse(t); }catch(e){} }
  return coerce(t);
}
const mappingToJson=r=>Object.assign({targetField:r.targetField}, r.source==='literal' ? {literal:typedConstant(r.literal)} : {sourcePath:r.sourcePath}, r._extra||{});
/** also reads the older shape {name, valuePath | value} */
const mappingFromJson=r=>{
  r=r||{};
  const known=['targetField','sourcePath','literal','name','valuePath','value'], ex=Object.fromEntries(Object.entries(r).filter(([k])=>!known.includes(k)));
  const sp=r.sourcePath ?? r.valuePath, hasSp=sp!==undefined, hasLit=('literal' in r) || ('value' in r), lit=('literal' in r) ? r.literal : r.value;
  const isLit=!hasSp && hasLit;
  const o=Object.assign(newMapping(),{targetField:String(r.targetField ?? r.name ?? ''), source:isLit?'literal':'sourcePath', sourcePath:isLit?'':String(sp??''), literal:isLit?conditionText(lit,'equals'):''});
  if(Object.keys(ex).length) o._extra=ex;
  return o;
};
/** Problems in a Set Variable node (shown by Validate) */
function mappingIssues(n){
  const rows=n.meta.mappings, out=[], seen=new Set();
  if(!rows.some(r=>r.targetField.trim())) out.push('no mapping defined');
  rows.forEach((r,i)=>{
    const nm=r.targetField.trim(), filled=r.source==='literal' ? String(r.literal)!=='' : r.sourcePath.trim()!=='';
    if(!nm){ if(filled) out.push(`row ${i+1} has a ${r.source} but no targetField (it is not exported)`); return; }
    if(!FIELD_NAME_RE.test(nm)) out.push(`targetField "${nm}" is not valid (letters, digits, _ . - ; must not start with a digit)`);
    if(seen.has(nm)) out.push(`targetField "${nm}" is mapped twice`); seen.add(nm);
    if(!filled) out.push(`"${nm}" has no ${r.source}`);
  });
  return out;
}
/* File node: one operation on one file. It reads a file object { fileId, fileName, mimeType, size } at filePath and puts out a NEW file object
 * (the source file is not changed). The backend keeps the bytes in its own storage and finds them by fileId (docs/node-file.md).
 * operation pdfPages: skip the first `skip` pages, then keep `take` pages (empty = every page after skip). */
const FILE_OPS={pdfPages:'Keep some pages of a PDF: skip the first pages, then take a number of pages'};
const FILE_OUT='file', FILE_PAGES='pageCount';      // keys of the File node's output
const FILE_FIELDS=[{name:'fileId',type:'string'},{name:'fileName',type:'string'},{name:'mimeType',type:'string'},{name:'size',type:'integer'}].map(f=>({...f,required:true,children:[]}));
/** File: messages for operation, filePath, skip and take */
function fileIssues(n){
  const m=n.meta, out=[], op=String(m.operation??'').trim(), p=String(m.filePath??'').trim();
  if(!FILE_OPS[op]) out.push(op ? `operation "${op}" does not exist — use ${Object.keys(FILE_OPS).join(' or ')}` : 'operation is empty — choose what to do with the file');
  if(!p) out.push(`filePath is empty — choose the file object to read, e.g. ${NODES}.<nodeId>.${FILE_OUT}`);
  else if(/^(https?:|data:)/i.test(p)) out.push('filePath is a link itself; it must be the path of a variable that holds a file object (e.g. nodes.http-1.file)');
  else {
    const key=lc(plainPath(p).replace(/^input\./i,'global.')), hits=acVars(n).filter(v=>v.path && !v.node && lc(v.scope+'.'+v.path)===key);
    const types=hits.map(v=>v.type);
    if(hits.length && types.every(t=>t && !t.split(' | ').some(x=>['object','any','item','default'].includes(x) || x.startsWith('from '))))
      out.push(`filePath: ${p} is of type ${[...new Set(types)].join(' / ')}, not a file object { fileId, fileName, mimeType, size }`);
    else if(hits.length && hits.every(v=>v.type==='object' && v.children && v.children.length && !v.children.some(c=>lc(c.name)==='fileid')))
      out.push(`filePath: ${p} is an object without a fileId field, so it is not a file object { fileId, fileName, mimeType, size }`);
  }
  if(op==='pdfPages'){
    const s=limitOut(m.skip), t=limitOut(m.take);
    if(s!==undefined && !(Number.isSafeInteger(s) && s>=0)) out.push(`skip must be a whole number of 0 or more, or empty for 0 (now: ${String(m.skip).trim()})`);
    if(t===0) out.push('take is 0, so no page would be kept — leave it empty to keep every page after skip, or use 1 or more');
    else if(t!==undefined && !(Number.isSafeInteger(t) && t>=1)) out.push(`take must be a whole number of 1 or more, or empty to keep every page after skip (now: ${String(m.take).trim()})`);
  }
  return out;
}
/* Aggregate node: reads one field of every item of a list and puts out the values as one list (like n8n's Aggregate), e.g. the links of
 * context.documents[].url for Agent filePaths when the number of files is only known at run time (docs/node-aggregate.md).
 * valuePath is written with the itemAlias, like a Filter condition: item.url = the field url of each item, item = the item itself. */
const AGG_COUNT='count';      // key of the Aggregate output beside outputVariable: the number of values in the list
const OUT_NAME_RE=/^[A-Za-z_][\w-]*$/;      // a name that context.<name> / nodes.<id>.<name> can read
/** Aggregate: messages for collectionPath, itemAlias, valuePath and outputVariable */
function aggregateIssues(n){
  const m=n.meta, out=[...aliasIssues(m)], a=aliasOf(m), t=plainPath(m.valuePath), name=String(m.outputVariable??'').trim();
  if(!String(m.collectionPath??'').trim()) out.push('collectionPath is empty — choose the list to read, e.g. context.documents or nodes.loop-1.results');
  if(!t) out.push(`valuePath is empty — write ${a}.field to collect that field of every item, or ${a} to collect the items themselves`);
  else if(isExpr(t)) {}      // checked by exprIssues (js/expr.js)
  else if(!hasAlias(t,a)) out.push(`valuePath "${String(m.valuePath).trim()}" does not start with the itemAlias — it can only read the item: ${a}.field`);
  else if(/[.[]$/.test(t)) out.push(`valuePath "${String(m.valuePath).trim()}" is not complete`);
  if(!name) out.push('outputVariable is empty — the list needs a name, e.g. fileUrls');
  else if(!OUT_NAME_RE.test(name)) out.push(`outputVariable "${name}" is not a valid name (letters without accents, digits, _ - ; must not start with a digit; no dot)`);
  else if(lc(name)===lc(AGG_COUNT)) out.push(`outputVariable "${name}" collides with ${AGG_COUNT}, the key that holds the number of values — choose another name for the list`);
  return out;
}
/* Join node: pairs the items of two lists whose keys are equal, like a SQL JOIN (docs/node-join.md). mode = byKey for now; append and
 * byPosition can be added later on the same node. Each list has its own alias; key paths are written with it (selfie.customerId), and the
 * same alias is the key of that list's item in every pair of the output: { selfie: {...}, idCard: {...} }. */
const JOIN_MODES=['byKey'];                               // later: append, byPosition
const JOIN_TYPES=['inner','left','right','full'];
const JOIN_MULTI=['all','first'];
const JOIN_COUNT='count', JOIN_UNMATCHED_LEFT='unmatchedLeft', JOIN_UNMATCHED_RIGHT='unmatchedRight';      // output keys beside outputVariable
const JOIN_RESERVED=[JOIN_COUNT, JOIN_UNMATCHED_LEFT, JOIN_UNMATCHED_RIGHT];
const newJoinKey=(m)=>({leftKey:(String(m?.leftAlias??'').trim()||'left')+'.', rightKey:(String(m?.rightAlias??'').trim()||'right')+'.'});
const joinAlias=(m,side)=>String(m[side+'Alias']??'').trim() || side;
/** Join: one alias, checked like an itemAlias */
function joinAliasIssues(m,side){
  const a=String(m[side+'Alias']??'').trim(), k=side+'Alias';
  if(!a) return [`${k} is empty — the ${side} list needs a name, used in the key paths and as the key of its item in each pair`];
  if(!ALIAS_RE.test(a)) return [`${k} "${a}" is not valid (letters, digits, _ - ; must not start with a digit)`];
  if(ALIAS_TAKEN.includes(lc(a)) || lc(a)===NODES) return [`${k} "${a}" is the name of a data scope — choose another name`];
  return [];
}
/** Join: messages for mode, both lists, the aliases, the key pairs, joinType, multipleMatches and outputVariable */
function joinIssues(n){
  const m=n.meta, out=[], la=joinAlias(m,'left'), ra=joinAlias(m,'right'), name=String(m.outputVariable??'').trim();
  if(!JOIN_MODES.includes(m.mode)) out.push(`mode "${m.mode}" is not supported yet — only byKey`);
  for(const side of ['left','right']) if(!String(m[side+'CollectionPath']??'').trim()) out.push(`${side}CollectionPath is empty — choose the ${side} list, e.g. context.items or nodes.aggregate-1.values`);
  out.push(...joinAliasIssues(m,'left'), ...joinAliasIssues(m,'right'));
  if(la===ra) out.push(`leftAlias and rightAlias are both "${la}" — each list needs its own name`);
  if(m.mode==='byKey'){
    const keys=m.keys.filter(k=>String(k.leftKey).trim() || String(k.rightKey).trim());
    if(!keys.length) out.push(`keys is empty — add a pair, e.g. ${la}.customerId = ${ra}.customerId`);
    keys.forEach((k,i)=>{
      for(const [side,a] of [['left',la],['right',ra]]){
        const raw=String(k[side+'Key']??'').trim(), t=plainPath(raw), who=`key ${i+1} ${side}Key`;
        if(!t) out.push(`${who} is empty — write ${a}.field`);
        else if(isExpr(t)) {}      // checked by exprIssues (js/expr.js)
        else if(!hasAlias(t,a)) out.push(`${who} "${raw}" does not start with ${side}Alias "${a}" — it can only read the ${side} item: ${a}.field`);
        else if(/[.[]$/.test(t)) out.push(`${who} "${raw}" is not complete`);
      }
    });
  }
  if(!JOIN_TYPES.includes(m.joinType)) out.push(`joinType "${m.joinType}" is not known — use ${JOIN_TYPES.join(', ')}`);
  if(!JOIN_MULTI.includes(m.multipleMatches)) out.push(`multipleMatches "${m.multipleMatches}" is not known — use all or first`);
  if(!name) out.push('outputVariable is empty — the list of pairs needs a name, e.g. pairs');
  else if(!OUT_NAME_RE.test(name)) out.push(`outputVariable "${name}" is not a valid name (letters without accents, digits, _ - ; must not start with a digit; no dot)`);
  else if(JOIN_RESERVED.some(r=>lc(r)===lc(name))) out.push(`outputVariable "${name}" collides with ${JOIN_RESERVED.find(r=>lc(r)===lc(name))}, a key the node already puts out — choose another name for the list`);
  return out;
}
function uniqueId(base){ let id=base,i=1; while(byId(id)) id=`${base}-${++i}`; return id; }

/** default meta of a new node; every type in GLOBAL_OUT_TYPES gets an empty globalOutputs list */
function defaultMeta(type){
  const d=defaultMetaOf(type);
  if(GLOBAL_OUT_TYPES.includes(type) && !Array.isArray(d.globalOutputs)) d.globalOutputs=[];
  return d;
}
function defaultMetaOf(type){
  switch(type){
    case 'start' : return {inputSchema:newSchema('workflow.input'), inputDefaults:[]};
    case 'http'  : return {url:'', method:'GET', headers:[], queryBindings:[], body:'', responsePath:'$',
                           executionPolicy:{maxRetries:2, retryDelayMs:100}, globalOutputs:[]};
    case 'agent' : return {outputSchemaOn:true, outputSchema:newSchema('agent.output',false), bindingMode:'reference', agentId:'', agentRevisionNo:1, promptPaths:[], filePaths:[], cache:newCache()};
    case 'loop'  : return {mode:'SequentialForEach', collectionPath:'$.data', itemAlias:'currentItem', indexAlias:'currentIndex', maxIterations:100, continueOnIterationError:false, bodyNodeIds:[]};
    case 'tool'  : return {toolRegistryId:'', argumentBindings:[]};
    case 'setvar': return {mappings:[], globalOutputs:[]};   // rows: see newMapping()
    case 'switch': return {expressionPath:'', cases:[], defaultCase:''};
    case 'ifelse': return {cases:[newIfBranch()], moreBranches:[]};      // one branch (true) + the false output (js/node-ifelse.js)
    case 'split' : return {collectionPath:'$.data', itemAlias:'item', aliasPaths:true, cases:[], outputVariable:'items'};
    case 'fork'  : return {mode:FORK_DEFAULT_MODE, cases:[]};      // [{alias}] ↔ the edge from output dot i (js/node-fork.js)
    case 'merge' : return {inputs:[]};       // [{alias}] ↔ the edge into input dot i
    case 'filter': return {collectionPath:'$.data', itemAlias:'item', aliasPaths:true, matchMode:'all', conditions:[], limit:'', outputVariable:'filteredItems'};
    case 'aggregate': return {collectionPath:'', itemAlias:'item', valuePath:'item.url', skipEmpty:true, flatten:false, unique:false, outputVariable:'values'};
    case 'join'  : return {mode:'byKey', leftCollectionPath:'', leftAlias:'left', rightCollectionPath:'', rightAlias:'right', keys:[{leftKey:'left.id', rightKey:'right.id'}], joinType:'inner', multipleMatches:'all', outputVariable:'items'};
    case 'file'  : return {operation:'pdfPages', filePath:'', skip:'', take:''};      // skip / take kept as typed text, like the Filter limit
    default      : return {};
  }
}
function normalizeNode(n){
  n.name = n.name || TYPES[n.type].label;
  const oldPaths = (n.type==='filter' || n.type==='split') && n.meta && !n.meta.aliasPaths;      // aliasPaths is internal, never exported
  n.meta = Object.assign(defaultMeta(n.type), n.meta||{});
  if(GLOBAL_OUT_TYPES.includes(n.type) && !Array.isArray(n.meta.globalOutputs)) n.meta.globalOutputs=[];      // saved before every node could write globals
  if(oldPaths) aliasPathsIn(n.meta);
  delete n.meta.defaultOff; if(Array.isArray(n.meta.cases)) n.meta.cases.forEach(c=>{ if(c) delete c.off; });      // "Disable branch" is gone (js/branches.js offFlagsToBlocks)
  if(n.type==='agent'){ n.meta.promptPaths=promptPathsIn(n.meta,n); delete n.promptPaths;   // saved before promptPaths moved into metadata
    n.meta.filePaths=pathRowsIn(n.meta.filePaths); n.meta.cache=cacheIn(n.meta.cache,true); }
}
/* Agent result cache (docs/node-agent-cache.md): metadata.cache = { enabled: true, ttlSeconds: N | null }, exported only when it is on.
   In the browser the node keeps {enabled, ttlSeconds} also when off, so the chosen time comes back when it is switched on again.
   ttlSeconds null = no expiry (kept until the agent, its version or the input changes). */
const CACHE_TTL_DEFAULT=86400;      // 1 day
const CACHE_TTL_PRESETS=[[3600,'1 hour'],[21600,'6 hours'],[86400,'1 day'],[604800,'7 days'],[2592000,'30 days'],[null,'No expiry']];
const newCache=()=>({enabled:false, ttlSeconds:CACHE_TTL_DEFAULT});
/** metadata.cache → internal; kept=true reads a browser copy (where enabled may be false) */
function cacheIn(c,kept=false){
  if(c===true) return {enabled:true, ttlSeconds:CACHE_TTL_DEFAULT};
  if(!c || typeof c!=='object') return newCache();
  const t=c.ttlSeconds===null ? null : (c.ttlSeconds===undefined || c.ttlSeconds==='' ? (kept?'':CACHE_TTL_DEFAULT) : c.ttlSeconds);
  return {enabled: kept ? !!c.enabled : c.enabled!==false, ttlSeconds:t};
}
/** internal → metadata.cache, or undefined when it is off (no key at all) */
function cacheOut(m){
  const c=m&&m.cache; if(!c || !c.enabled) return undefined;
  return {enabled:true, ttlSeconds: c.ttlSeconds===null ? null : (Number(c.ttlSeconds)||0)};
}
/** Agent: messages for the cache settings */
function cacheIssues(n){
  const c=n.meta.cache; if(!c || !c.enabled || c.ttlSeconds===null) return [];
  const t=Number(c.ttlSeconds);
  return String(c.ttlSeconds).trim()!=='' && Number.isInteger(t) && t>=1 ? [] : ['cache: ttlSeconds must be a whole number of seconds, 1 or more (or choose No expiry)'];
}
/* Agent promptPaths = metadata.promptPaths [{alias, path}]. Older shape: a list of plain path strings on the node itself (beside metadata). */
const newPathRow=()=>({alias:'', path:''});     // a row of promptPaths / filePaths
/** alias for a path that never had one: its last name (global.policyNumber → policyNumber), numbered when already taken */
function aliasFor(path,taken){
  const base=(String(path).match(/[\p{L}_][\p{L}\p{N}_-]*/gu)||['value']).pop();
  let a=base; for(let i=2; taken.has(a); i++) a=`${base}_${i}`;
  return a;
}
/** promptPaths of a node from its metadata, else from the node itself (older shape). Accepts the spelling promptPath too. */
function promptPathsIn(md,node){
  return pathRowsIn([md?.promptPaths, md?.promptPath, node?.promptPaths, node?.promptPath].find(l=>Array.isArray(l) && l.length));
}
/** JSON list → editor rows {alias, path}. A plain path string gets an alias made from the path. */
function pathRowsIn(list){
  const rows=(Array.isArray(list)?list:[]).filter(p=>p!=null).map(p=>typeof p==='object' ? {alias:String(p.alias??''), path:String(p.path??'')} : {alias:null, path:String(p)});
  const taken=new Set(rows.map(p=>p.alias).filter(Boolean));
  for(const p of rows) if(p.alias===null){ p.alias=p.path.trim() ? aliasFor(p.path,taken) : ''; taken.add(p.alias); }
  return rows;
}
const pathRowsOut=rows=>rows.filter(p=>p.path.trim()).map(p=>({alias:p.alias.trim(),path:p.path.trim()}));
/** Agent: messages for incomplete / duplicate rows of promptPaths or filePaths (key) */
function pathRowIssues(n,key){
  const out=[], seen=new Set();
  n.meta[key].forEach((p,i)=>{
    const a=p.alias.trim(), has=p.path.trim()!=='';
    if(!has){ if(a) out.push(`${key} "${a}" has no path (it is not exported)`); return; }
    if(!a){ out.push(`${key} row ${i+1} (${p.path.trim()}) has no alias`); return; }
    if(seen.has(a)) out.push(`${key} alias "${a}" is used twice`); seen.add(a);
  });
  return out;
}
/* Agent filePaths = metadata.filePaths [{alias, path}], optional: files the model looks at itself. path leads to one link or a list of links. */
const NOT_A_LINK=['number','integer','boolean','object','null'];
/** Agent: messages for filePaths — the row checks, aliases shared with promptPaths, and paths that cannot lead to a link */
function filePathIssues(n){
  const out=pathRowIssues(n,'filePaths'), prompt=new Set(pathRowsOut(n.meta.promptPaths).map(p=>p.alias).filter(Boolean)), vars=varsAt(n);
  const never=(type,bad)=>!!type && type.split(' | ').every(t=>bad.includes(t));      // every type it can have is a wrong one
  n.meta.filePaths.forEach((row,i)=>{
    const [p]=pathRowsOut([row]); if(!p) return;
    const who=p.alias?`filePaths "${p.alias}"`:`filePaths row ${i+1}`;
    if(prompt.has(p.alias)) out.push(`filePaths alias "${p.alias}" is also used in promptPaths — the prompt cannot tell them apart`);
    if(/^(https?:|data:)/i.test(p.path)){ out.push(`${who}: path is a link itself; it must be the path of a variable that holds the link (e.g. context.fileUrl)`); return; }
    const m=/^(?:\$\.)?(global|input|context)\.(.+)$/i.exec(p.path); if(!m) return;
    const scope=lc(m[1])==='context'?'context':'global', at=vars.filter(v=>v.scope===scope);
    if(at.some(v=>!v.path)) return;                                     // a node before this one has unknown fields
    const hits=at.filter(v=>lc(v.path)===lc(m[2]));
    const wrong=hits.map(v=>never(v.type,NOT_A_LINK) ? v.type : v.type==='array' && never(v.item,[...NOT_A_LINK,'array']) ? 'list of '+v.item : null);
    if(hits.length && wrong.every(Boolean)) out.push(`${who}: ${p.path} is of type ${[...new Set(wrong)].join(' / ')}, not a file link or a list of links`);
  });
  return out;
}

/* ---- conversion helpers ---- */
const coerce=v=>{ const t=String(v).trim(); if(t==='true')return true; if(t==='false')return false; if(t!==''&&!isNaN(t))return Number(t); return v; };
const kvToObj=(rows,typed)=>Object.fromEntries(rows.filter(r=>r.key.trim()).map(r=>[r.key.trim(), typed?coerce(r.value):r.value]));
const objToKv=o=>Object.entries(o||{}).map(([key,v])=>({key, value: typeof v==='string' ? v : JSON.stringify(v)}));

/** Only the keys that belong to the type are written: object → fields (+ allowAdditionalFields), array → items */
const fieldOut=(f,full)=>{
  const o={name:f.name,type:f.type};
  if(full) Object.assign(o,{required:!!f.required,sensitive:!!f.sensitive,description:f.description}); else if(f.required) o.required=true;
  return typeKeysOut(o,f,full);
};
const typeKeysOut=(o,f,full)=>{
  if(f.type==='object'){
    const kids=f.fields.filter(x=>x.name.trim()).map(x=>fieldOut(x,full));
    if(full||kids.length) o.fields=kids;
    if(full) o.allowAdditionalFields=f.allowAdditionalFields;
  } else if(f.type==='array' && f.items && f.items.type) o.items=itemsOut(f.items,full);
  return o;
};
const itemsOut=(f,full)=>{
  const o={name:f.name||'item',type:f.type};
  if(full && f.sensitive) o.sensitive=true;
  if(full && f.description) o.description=f.description;
  return typeKeysOut(o,f,full);
};
/** Field JSON → editor model. Also brings older data to the current shape: `fields` on an array described the elements → items of type object */
const fieldIn=f=>{
  const kids=Array.isArray(f.fields)?f.fields:[], it=f.items, isIt=it && typeof it==='object' && !Array.isArray(it);
  const o={...newField(), name:f.name||'', type:f.type||(kids.length?'object':isIt?'array':'string'), required:!!f.required, sensitive:!!f.sensitive,
    description:f.description||'', allowAdditionalFields:f.allowAdditionalFields!==false};
  if(o.type==='array'){
    o.items = isIt ? {...fieldIn(it), name:it.name||'item', type:it.type||(Array.isArray(it.fields)&&it.fields.length?'object':'')}
      : kids.length ? {...newField(), name:'item', type:'object', fields:kids.map(fieldIn), allowAdditionalFields:o.allowAdditionalFields} : null;
    o.allowAdditionalFields=true;
  } else o.fields=kids.map(fieldIn);
  return o;
};
const schemaOut=(s,full)=>{
  const o={schemaId:s.schemaId, version:Number(s.version)||1};
  if(full && s.description) o.description=s.description;
  o.allowAdditionalFields=s.allowAdditionalFields;
  o.fields=s.fields.filter(f=>f.name.trim()).map(f=>fieldOut(f,full));
  return o;
};
const schemaIn=(s,def)=>({...def, schemaId:s?.schemaId??def.schemaId, version:s?.version??1, description:s?.description||'',
  allowAdditionalFields: s && 'allowAdditionalFields' in s ? !!s.allowAdditionalFields : def.allowAdditionalFields,
  fields:(s?.fields||[]).map(fieldIn)});
/** Workflows saved by an older version of this page: bring their fields to the current shape */
const upgradeState=st=>{ for(const n of (st&&st.nodes)||[]) for(const k of ['inputSchema','outputSchema']){ const sc=n.meta&&n.meta[k]; if(sc && Array.isArray(sc.fields)) sc.fields=sc.fields.map(fieldIn); } };

/* Rules of the Agent node's outputSchema (docs/data-scopes.md) */
const SCHEMA_ID_RE=/^[A-Za-z0-9._:-]{1,120}$/, SCHEMA_FIELD_RE=/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
function schemaIssues(sc){
  const out=[];
  if(!SCHEMA_ID_RE.test(sc.schemaId??'')) out.push(`outputSchema: schemaId "${sc.schemaId??''}" is not valid (1–120 letters, digits, . _ : -)`);
  if(!(Number.isInteger(Number(sc.version)) && Number(sc.version)>=1)) out.push('outputSchema: version must be a whole number, 1 or higher');
  if(!sc.fields.some(f=>f.name.trim()) && !sc.allowAdditionalFields) out.push('outputSchema: no fields, and allowAdditionalFields is off — add fields or switch it on (an empty schema accepts any object only when it is on)');
  const list=(fs,pre)=>{
    const seen=new Set();
    fs.forEach((f,i)=>{
      if(!f.name.trim()){ out.push(`outputSchema: field ${i+1}${pre?` in "${pre.slice(0,-1)}"`:''} has no name (it is not exported)`); return; }
      const p=pre+f.name;
      if(!SCHEMA_FIELD_RE.test(f.name)) out.push(`outputSchema: field name "${p}" is not valid (starts with a letter or _, then letters, digits, _ or -, at most 64, no dot)`);
      if(seen.has(f.name)) out.push(`outputSchema: field "${p}" is defined twice`); seen.add(f.name);
      inner(f,p);
    });
  };
  const inner=(f,p)=>{
    if(f.type==='object') list(f.fields,p+'.');
    else if(f.type==='array'){
      if(!f.items || !f.items.type || f.items.type==='any') out.push(`outputSchema: array "${p}" needs an item type${f.items&&f.items.type==='any'?' other than any':''} — without one OpenAI rejects the schema`);
      else inner(f.items,p+'[]');
    }
  };
  list(sc.fields,''); return out;
}

/* ---- Agent outputSchema as text (JSON / YAML view in the panel) ----
   The text is exactly what the export writes (schemaOut(…, true)); reading it back goes through schemaIn, as an import does. */
const SCHEMA_FMTS=['json','yaml'];
const SCHEMA_TOP_KEYS=['schemaId','version','description','allowAdditionalFields','fields'];
const SCHEMA_FIELD_KEYS=['name','type','required','sensitive','description','fields','allowAdditionalFields','items'];
const hasYaml=()=>!!(window.jsyaml && jsyaml.dump && jsyaml.load);
function schemaToText(sc,fmt){
  const o=schemaOut(sc,true);
  return fmt==='yaml' ? jsyaml.dump(o,{lineWidth:-1,noRefs:true,schema:jsyaml.CORE_SCHEMA}) : JSON.stringify(o,null,2);
}
/** Text → {schema, warnings}; throws with a message when the text cannot be used (bad syntax or a value of the wrong kind) */
function schemaFromText(text,fmt){
  let o;
  if(fmt==='yaml'){ try{ o=jsyaml.load(text,{schema:jsyaml.CORE_SCHEMA}); }catch(e){ throw new Error('YAML: '+(e.reason||e.message)+(e.mark?` (line ${e.mark.line+1}, column ${e.mark.column+1})`:'')); } }
  else{ try{ o=JSON.parse(text); }catch(e){ throw new Error('JSON: '+e.message); } }
  const isO=v=>v!==null && typeof v==='object' && !Array.isArray(v), errs=[], warns=[];
  if(!isO(o)) throw new Error('The outputSchema must be an object with schemaId, version, allowAdditionalFields and fields');
  const kind=(v,want)=>want==='string'?typeof v==='string':want==='boolean'?typeof v==='boolean':want==='number'?typeof v==='number'&&isFinite(v):true;
  const want=(obj,key,t,where)=>{ if(key in obj && obj[key]!==null && !kind(obj[key],t)) errs.push(`${where}${key} must be a ${t}`); };
  const extra=(obj,keys,where)=>Object.keys(obj).filter(k=>!keys.includes(k)).forEach(k=>warns.push(`${where}key "${k}" is not part of the outputSchema format and is dropped`));
  want(o,'schemaId','string',''); want(o,'version','number',''); want(o,'description','string',''); want(o,'allowAdditionalFields','boolean','');
  extra(o,SCHEMA_TOP_KEYS,'');
  const nm=(f,i)=>f && typeof f.name==='string' && f.name ? f.name : `#${i+1}`;
  const field=(f,path)=>{      // path: a.b, a[] for the items of a
    const at=`field "${path}" `;
    if(!isO(f)){ errs.push(at+'must be an object'); return; }
    if(!path.endsWith('[]') && typeof f.name!=='string') errs.push(at+'needs a "name" (text)');
    want(f,'name','string',at); want(f,'description','string',at);
    ['required','sensitive','allowAdditionalFields'].forEach(k=>want(f,k,'boolean',at));
    if(typeof f.type!=='string') errs.push(`${at}needs a "type": ${FIELD_TYPES.join(', ')}`);
    else if(!FIELD_TYPES.includes(f.type)) errs.push(`${at}type "${f.type}" is not one of ${FIELD_TYPES.join(', ')}`);
    extra(f,SCHEMA_FIELD_KEYS,at);
    if('fields' in f && f.fields!=null){
      if(!Array.isArray(f.fields)) errs.push(at+'fields must be a list');
      else if(f.type!=='object' && f.type!=='array') warns.push(at+'has fields but is not of type object — they are dropped');
      else f.fields.forEach((x,i)=>field(x,path+'.'+nm(x,i)));
    }
    if('items' in f && f.items!=null){
      if(f.type!=='array') warns.push(at+'has items but is not of type array — they are dropped');
      else field(f.items,path+'[]');
    }
  };
  if('fields' in o && o.fields!=null){
    if(!Array.isArray(o.fields)) errs.push('fields must be a list');
    else o.fields.forEach((f,i)=>field(f,nm(f,i)));
  }
  if(errs.length) throw new Error(errs.slice(0,6).join('\n')+(errs.length>6?`\n… ${errs.length-6} more`:''));
  return {schema:schemaIn(o,newSchema('agent.output',false)), warnings:warns};
}

/* ---- Syntax colours for the outputSchema text view: HTML with <span class="t-…"> around keys, strings, numbers, true / false / null, punctuation and comments.
   Only for display (a <pre> under the textarea), so it never has to be exact: what it cannot tell is left plain. */
const hlEsc=x=>x.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const hlSpan=(c,x)=>x ? `<span class="t-${c}">${hlEsc(x)}</span>` : '';
function highlightSchemaText(text,fmt){ return fmt==='yaml' ? text.split('\n').map(hlYamlLine).join('\n') : hlJson(text); }
function hlJson(text){
  const re=/("(?:[^"\\\n]|\\.)*"?)(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}\[\],:])/g;
  let out='', at=0, m;
  while((m=re.exec(text))){
    out+=hlEsc(text.slice(at,m.index)); at=re.lastIndex;
    if(m[1]!=null) out+= m[2] ? hlSpan('key',m[1])+hlSpan('punc',m[2]) : hlSpan('str',m[1]);
    else if(m[3]!=null) out+=hlSpan('num',m[3]);
    else if(m[4]!=null) out+=hlSpan('bool',m[4]);
    else out+=hlSpan('punc',m[5]);
  }
  return out+hlEsc(text.slice(at));
}
function hlYamlScalar(v){
  const m=/^(\s*)(.*?)(\s*)$/.exec(v); let [ ,lead,body,tail]=m, cmt='';
  if(!/^["']/.test(body)){ const c=body.search(/(^|\s)#/); if(c>=0){ cmt=body.slice(c); body=body.slice(0,c); } }      // a # after a space starts a comment, outside quotes
  const b=body.trimEnd(), sp=body.slice(b.length);
  let cls='str';
  if(/^(true|false|null|~|True|False|Null|TRUE|FALSE|NULL)$/.test(b)) cls='bool';
  else if(/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(b)) cls='num';
  else if(/^[\[\]{}|>]+$/.test(b)) cls='punc';
  return hlEsc(lead)+hlSpan(cls,b)+hlEsc(sp)+hlSpan('cmt',cmt)+hlEsc(tail);
}
function hlYamlLine(line){
  if(/^\s*#/.test(line)) return hlSpan('cmt',line);
  const m=/^(\s*)((?:-\s+)*)("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#:-][^:#]*?|-[^\s:#][^:#]*?)?(\s*:)(?=\s|$)(.*)$/.exec(line);
  if(m && m[3]!=null) return hlEsc(m[1])+hlSpan('punc',m[2])+hlSpan('key',m[3])+hlSpan('punc',m[4])+hlYamlScalar(m[5]);
  const d=/^(\s*)((?:-\s*)+)(.*)$/.exec(line);      // a list item without a key: - value
  if(d && /^-(\s|$)/.test(d[2])) return hlEsc(d[1])+hlSpan('punc',d[2])+hlYamlScalar(d[3]);
  return hlYamlScalar(line);
}
