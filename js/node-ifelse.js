/* ===================== If/Else node (nodeType "if/else") =====================
 * Follows the backend's own definition (IfElseRouterExecutor.cs, WorkflowIfElseNodeConfiguration.cs; docs/node-if-else.md):
 * the node checks its conditions and sends the data it received, unchanged, to the "true" or the "false" output.
 * Only branches[0] is evaluated by the backend, so the builder edits exactly one branch.
 *
 * Inside the builder it reuses the outputs of a Switch / Conditional Split (hasCases):
 *   port 0         = the "true" output  ↔ meta.cases[0] = {label: branchName, logicOperator, conditions:[{property, operator, value}]}
 *   port 'default' = the "false" output (else)
 * so connecting, ⊘ Disable branch, Block from here, Merge branch names, undo and copy work as for those nodes.
 * Export: SourceHandle "true" / "false"; routeEdgeKey / elseRouteEdgeKey = the EdgeId of the edge on that output.
 * meta.moreBranches = branches after the first found in imported JSON: kept as they are and exported again, Validate warns. */

/** Operators: the backend names, with the symbols it also accepts. All nine are part of the standard (decided 28 Dec 2026):
 *  the backend's run-time ConditionEvaluator has to know Contains, IsEmpty and IsNotEmpty too (docs/node-if-else.md). */
const IF_OPS=[
  {op:'Equals', sym:'==', text:'Equals (==)'},
  {op:'NotEquals', sym:'!=', text:'NotEquals (!=)'},
  {op:'GreaterThan', sym:'>', text:'GreaterThan (>)'},
  {op:'LessThan', sym:'<', text:'LessThan (<)'},
  {op:'GreaterThanOrEqual', sym:'>=', text:'GreaterThanOrEqual (>=)'},
  {op:'LessThanOrEqual', sym:'<=', text:'LessThanOrEqual (<=)'},
  {op:'Contains', text:'Contains'},
  {op:'IsEmpty', text:'IsEmpty', noValue:true},
  {op:'IsNotEmpty', text:'IsNotEmpty', noValue:true},
];
const IF_LOGIC=['AND','Or'];      // the backend takes "Or" as OR and every other value as AND
const ifOpInfo=op=>IF_OPS.find(o=>o.op===op);
const ifNoValue=op=>!!ifOpInfo(op)?.noValue;
const newIfCondition=()=>({property:'', operator:'Equals', value:''});
const newIfBranch=()=>({label:'True', logicOperator:'AND', conditions:[newIfCondition()]});
const ifLogicOut=v=>lc(v)==='or' ? 'Or' : 'AND';
/** Operator from JSON: a symbol (>=) or a name in any case (greaterthan) → its backend name; anything else is kept as written and reported */
function ifOpIn(v){
  const t=String(v??'').trim(); if(!t) return 'Equals';
  const hit=IF_OPS.find(o=>o.sym===t || lc(o.op)===lc(t));
  return hit ? hit.op : t;
}
const ifFilled=c=>!!c && (String(c.property??'').trim()!=='' || String(c.value??'').trim()!=='');
function ifCondOut(c){
  const o={property:String(c.property??'').trim(), operator:c.operator};
  if(!ifNoValue(c.operator)) o.value=String(c.value??'');      // the backend sample writes the value as text ("5")
  return o;
}
/** EdgeId of the edge on output p (0 = true, 'default' = false), '' when none. Uses every edge, also one on a disabled branch. */
const ifEdgeKey=(n,p)=>state.edges.find(e=>e.from===n.id && e.port===p)?.id||'';
/** metadata for the export, in the backend shape */
function ifMetaOut(n){
  const m=n.meta, b=m.cases[0]||newIfBranch();
  return {branches:[{branchName:b.label, logicOperator:ifLogicOut(b.logicOperator), routeEdgeKey:ifEdgeKey(n,0), conditions:b.conditions.filter(ifFilled).map(ifCondOut)},
      ...(m.moreBranches||[]).map(x=>JSON.parse(JSON.stringify(x)))],
    elseRouteEdgeKey:ifEdgeKey(n,'default')};
}
/** metadata from JSON → meta. routeEdgeKey / elseRouteEdgeKey are not kept: they come from the edges (import maps them, js/workflow-json.js). */
function ifMetaIn(md){
  const bs=Array.isArray(md?.branches) ? md.branches.filter(b=>b && typeof b==='object') : [];
  if(!bs.length) return {cases:[newIfBranch()], moreBranches:[]};
  const b=bs[0], txt=v=>v==null ? '' : typeof v==='string' ? v : JSON.stringify(v);
  return {cases:[{label:String(b.branchName??''), logicOperator:ifLogicOut(b.logicOperator),
      conditions:(Array.isArray(b.conditions)?b.conditions:[]).filter(c=>c && typeof c==='object').map(c=>({property:String(c.property??''), operator:ifOpIn(c.operator), value:txt(c.value)}))}],
    moreBranches:bs.slice(1)};
}
/** Output dots after a load or import: true (0) and false ('default') once each; an edge without a known output gets a free one, an edge too many is dropped. */
function fixIfPorts(n){
  const own=state.edges.filter(e=>e.from===n.id), taken=new Set(), drop=new Set();
  for(const e of own){ if((e.port===0 || e.port==='default') && !taken.has(e.port)) taken.add(e.port); else delete e.port; }
  for(const e of own) if(e.port===undefined){ const p=!taken.has(0) ? 0 : !taken.has('default') ? 'default' : null; if(p===null) drop.add(e); else { e.port=p; taken.add(p); } }
  if(drop.size) state.edges=state.edges.filter(e=>!drop.has(e));
  if(!n.meta.cases.length) n.meta.cases.push(newIfBranch());
}
/** The next free output when a drag does not start on a dot: true first, then false; null when both are used */
function ifNextPort(n){
  const used=new Set(state.edges.filter(e=>e.from===n.id).map(e=>e.port));
  return !used.has(0) ? 0 : !used.has('default') ? 'default' : null;
}
const ifBothUsed=n=>ifNextPort(n)===null;
/** What the next node receives: the context the If/Else received, unchanged (the backend adds only routing data of its own) */
function ifOutput(q,n,seen){
  const src=seen.includes(q) ? [] : prevOf(q).map(p=>({from:p, ...outputOf(p,q,[...seen,q])}));
  const unknown=src.map(unknownIn).find(Boolean)||null, branch=[...new Set(state.edges.filter(e=>n && e.from===q.id && e.to===n.id).map(e=>e.port==='default' ? 'false' : 'true'))];
  return {unknown, fields:mergeFields(src.map(c=>c.fields)),
    note:`${src.length ? `the output of ${src.map(c=>`"${c.from.name}"`).join(' or ')}, passed on unchanged` : 'the context it received, unchanged'}`
      +(branch.length ? ` · branch: ${branch.join(' or ')}` : '')+(unknown ? ` · fields of "${unknown.name}" are not known` : '')};
}
const IF_SCOPE_RE=/^(?:\$\.)?(context|global|input|nodes)\.[^.\s]/i;      // the scopes of every other path field (docs/data-scopes.md)
/** Validate: [message] */
function ifIssues(n){
  const out=[], b=n.meta.cases[0];
  if(!b) return ['the node has no branch'];
  if(!String(b.label??'').trim()) out.push('branchName is empty — the backend requires it');
  const cs=b.conditions.filter(ifFilled);
  if(!cs.length) out.push('the true branch has no condition — the backend then always takes the false output');
  b.conditions.forEach((c,i)=>{
    if(!ifFilled(c)) return;
    const who=`condition ${i+1}`, p=String(c.property??'').trim(), info=ifOpInfo(c.operator);
    if(!p) out.push(`${who} has a value but no property`);
    else if(/^(?:\$\.)?variables\./i.test(p)) out.push(`${who}: property "${p}" uses variables., which the builder standard does not have — use global.<name> for a value kept with globalOutputs, or context.<field>`);
    else if(!IF_SCOPE_RE.test(p) && !/^\$\.[A-Za-z_]/.test(p)) out.push(`${who}: property "${p}" does not start with context., global., input. or nodes.`);
    if(!info) out.push(`${who}: operator "${c.operator}" is not known to the backend — use Equals, NotEquals, GreaterThan, LessThan, GreaterThanOrEqual or LessThanOrEqual`);
    if(info && !info.noValue && String(c.value??'').trim()==='') out.push(`${who}: value is empty — the backend requires it (except for IsEmpty / IsNotEmpty)`);
  });
  if(!state.edges.some(e=>e.from===n.id && e.port===0)) out.push('the true output is not connected — routeEdgeKey would be empty, and the backend requires it');
  if(!state.edges.some(e=>e.from===n.id && e.port==='default')) out.push('the false output is not connected — elseRouteEdgeKey would be empty, and the backend requires it');
  const more=(n.meta.moreBranches||[]).length;
  if(more) out.push(`${more} more branch${more>1?'es':''} after the first ${more>1?'are':'is'} in the JSON — the backend only checks branches[0] and ignores the rest`);
  const names=[b.label,...(n.meta.moreBranches||[]).map(x=>x.branchName)].map(x=>lc(x)).filter(Boolean);
  if(new Set(names).size<names.length) out.push('two branches have the same branchName — the backend requires unique names');
  return out;
}
function refreshIfIssues(n,box=$('#ifIssues')){
  if(!box || !isIf(n)) return;
  box.textContent=''; const b=schemaIssuesBox(ifIssues(n)); if(b) box.append(b);
}
/** Panel: condition rows property · operator · value */
function ifConditionsEditor(arr){
  const box=h('div');
  const draw=()=>{
    box.textContent='';
    arr.forEach((c,i)=>{
      const r=h('div',{class:'lrow'}); r.style.gridTemplateColumns='minmax(0,1fr) 128px minmax(0,0.8fr) 26px';
      const val=tin(c,'value',{ph:'value'}), noVal=()=>{ const no=ifNoValue(c.operator); val.disabled=no; val.placeholder=no ? '—' : 'value'; }; noVal();
      const op=h('select',{title:'How the value at property is compared with value'},
        [...IF_OPS.map(o=>[o.op,o.text]), ...(ifOpInfo(c.operator) ? [] : [[c.operator,c.operator]])].map(([v,t])=>h('option',{value:v},t)));
      op.value=c.operator;
      op.addEventListener('change',()=>{ c.operator=op.value; noVal(); renderEdges(); commit(); });
      const pi=tin(c,'property',{ph:'context.threshold',ac:'path'});
      pi.title='Path of the value to test: context.<field>, global.<name>, input.<name> or nodes.<nodeId>.<field>';
      [pi,val].forEach(x=>x.addEventListener('input',renderEdges));
      r.append(pi,op,val,h('button',{class:'xbtn',title:'Remove condition',onclick:()=>{ arr.splice(i,1); draw(); renderEdges(); commit(); }},'×'));
      box.append(r);
    });
    box.append(h('button',{class:'addbtn',onclick:()=>{ arr.push(newIfCondition()); draw(); commit(); }},'+ Add condition'));
  };
  draw(); return box;
}
/** Panel: the branch (true) and the two outputs */
function ifEditor(n){
  const m=n.meta, box=h('div');
  const draw=()=>{
    box.textContent='';
    if(!m.cases.length) m.cases.push(newIfBranch());
    const b=m.cases[0], name=tin(b,'label',{ph:'High'});
    name.addEventListener('input',renderEdges);
    const logic=h('select',{},IF_LOGIC.map(v=>h('option',{value:v},v==='Or' ? 'Or — at least one condition' : 'AND — every condition')));
    logic.value=ifLogicOut(b.logicOperator);
    logic.addEventListener('change',()=>{ b.logicOperator=logic.value; commit(); });
    const out=(p,word,hint)=>{
      const e=state.edges.find(x=>x.from===n.id && x.port===p), t=e && byId(e.to);
      return h('div',{class:'dfltbox ifout '+(p===0?'iftrue':'iffalse')+(caseOff(n,p)?' case-off':'')},
        offBtn(n,p,draw),h('b',{},word),` — SourceHandle "${word}", ${hint}`,
        h('div',{class:'note'},...offNote(n,p),...(e ? [`${word} → ${t ? t.name : e.to} · EdgeId ${e.id} · `,edgeLink(e)] : [`Not connected — drag from the "${word}" dot of the node`])));
    };
    box.append(
      lbl('branchName',name,'Name of the branch; the backend requires it'),
      lbl('logicOperator',logic,'How the conditions are combined. Exported as "AND" or "Or": the backend takes "Or" as OR and anything else as AND.'),
      h('div',{class:'fld'},h('span',{},'conditions'),ifConditionsEditor(b.conditions)),
      out(0,'true','taken when the conditions hold (routeEdgeKey)'),
      out('default','false','taken otherwise, also when there is no condition or the input cannot be read (elseRouteEdgeKey)'));
    const more=(m.moreBranches||[]).length;
    if(more) box.append(h('div',{class:'note',style:'margin-top:8px;color:var(--warn)'},
      `${more} more branch${more>1?'es':''} came with imported JSON (${m.moreBranches.map(x=>`"${x.branchName??''}"`).join(', ')}). ${more>1?'They are':'It is'} exported again as ${more>1?'they are':'it is'}, but the backend only checks the first branch. `,
      h('button',{class:'linkbtn',type:'button',onclick:()=>{ m.moreBranches=[]; draw(); commit(); }},`Remove ${more>1?'them':'it'}`)));
    if(pendingFocus && pendingFocus.id===n.id){ const f=pendingFocus.idx===0; pendingFocus=null; if(f) setTimeout(()=>(box.querySelector('[data-ac]')||name).focus(),0); }
  };
  draw(); return box;
}
/** Label on an edge of an If/Else: "true: <branchName>" / "false"; a warning when the branch has no condition */
function ifEdgeLabel(s,e){
  const cut=(t,max=28)=>t.length>max ? t.slice(0,max-1)+'…' : t;
  if(e.port==='default') return {text:'false', empty:false, dflt:true};
  if(e.port!==0) return null;
  const b=s.meta.cases[0], lab=String(b?.label??'').trim(), on=(b?.conditions||[]).some(c=>String(c.property??'').trim());
  return on ? {text:cut(lab ? `true: ${lab}` : 'true'), empty:false} : {text:cut(`⚠ true${lab ? ': '+lab : ''}: no condition`), empty:true};
}
