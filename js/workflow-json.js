/* ===================== Workflow JSON: export (buildDefinition) and import (importWorkflow) ===================== */
/** Internal node → JSON in the workflowDefinition.nodes[] format */
function nodeToJson(n){
  const cfg=TYPES[n.type], m=n.meta; let md={};
  switch(n.type){
    case 'start':
      md.inputSchema=schemaOut(m.inputSchema,false);
      if(m.inputDefaults.length) md.inputDefaults=kvToObj(m.inputDefaults,true);
      break;
    case 'http':
      md={url:m.url, method:m.method, headers:m.headers.filter(h=>h.name.trim()).map(h=>({name:h.name,value:h.value}))};
      md.queryBindings=kvToObj(m.queryBindings);   // always exported, {} when empty
      if(m.method!=='GET' && m.body.trim()){
        try{ md.body=JSON.parse(m.body); }catch(e){ throw new Error(`"${n.id}": body is not valid JSON`); }
      }
      md.responsePath=m.responsePath;
      md.executionPolicy={maxRetries:Number(m.executionPolicy.maxRetries)||0, retryDelayMs:Number(m.executionPolicy.retryDelayMs)||0};
      break;
    case 'agent':
      md={...(m.outputSchemaOn ? {outputSchema:schemaOut(m.outputSchema,true)} : {}),      // optional: switched off → no key at all
          bindingMode:m.bindingMode, agentId:m.agentId, agentRevisionNo:Number(m.agentRevisionNo)||0,
          promptPaths:pathRowsOut(m.promptPaths)};
      if(pathRowsOut(m.filePaths).length) md.filePaths=pathRowsOut(m.filePaths);      // optional: no entries → no key at all
      if(cacheOut(m)) md.cache=cacheOut(m);      // optional: cache off → no key at all (docs/node-agent-cache.md)
      break;
    case 'loop':
      md={mode:m.mode, collectionPath:m.collectionPath, itemAlias:m.itemAlias, indexAlias:m.indexAlias,
          maxIterations:Number(m.maxIterations)||0, continueOnIterationError:!!m.continueOnIterationError, bodyNodeIds:[...m.bodyNodeIds]};
      break;
    case 'tool':
      md={toolRegistryId:m.toolRegistryId, argumentBindings:kvToObj(m.argumentBindings)};
      break;
    case 'setvar':
      md={mappings:m.mappings.filter(v=>v.targetField.trim()).map(mappingToJson)};
      break;
    case 'filter':
      md={collectionPath:m.collectionPath, itemAlias:m.itemAlias, matchMode:m.matchMode,
          conditions:conditionsOut(m.conditions),
          ...(limitOut(m.limit)===undefined ? {} : {limit:limitOut(m.limit)}),      // optional: empty → no key at all
          outputVariable:m.outputVariable};
      break;
    case 'split':
      md={collectionPath:m.collectionPath, itemAlias:m.itemAlias,
          cases:m.cases.map(c=>({label:c.label, matchMode:c.matchMode, conditions:conditionsOut(c.conditions)})), outputVariable:m.outputVariable};
      break;
    case 'fork':
      md=forkMetaOut(n);      // {mode, branches:[{alias}]} (docs/node-fork.md)
      break;
    case 'merge':
      md={inputs:m.inputs.map(x=>({alias:x.alias}))};
      break;
    case 'aggregate':
      md={collectionPath:m.collectionPath, itemAlias:m.itemAlias, valuePath:m.valuePath,
          skipEmpty:!!m.skipEmpty, flatten:!!m.flatten, unique:!!m.unique, outputVariable:m.outputVariable};
      break;
    case 'join':
      md={mode:m.mode, leftCollectionPath:m.leftCollectionPath, leftAlias:m.leftAlias, rightCollectionPath:m.rightCollectionPath, rightAlias:m.rightAlias,
          keys:m.keys.filter(k=>String(k.leftKey).trim() || String(k.rightKey).trim()).map(k=>({leftKey:String(k.leftKey).trim(), rightKey:String(k.rightKey).trim()})),      // a blank row is not exported
          joinType:m.joinType, multipleMatches:m.multipleMatches, outputVariable:m.outputVariable};
      break;
    case 'file':
      md={operation:m.operation, filePath:m.filePath};
      if(m.operation==='pdfPages'){
        md.skip=limitOut(m.skip)??0;                                            // empty = 0
        if(limitOut(m.take)!==undefined) md.take=limitOut(m.take);              // optional: empty = every page after skip → no key at all
      }
      break;
    case 'ifelse':
      md=ifMetaOut(n);      // the backend shape: branches[0] + elseRouteEdgeKey (docs/node-if-else.md)
      break;
    case 'switch':
      md={expressionPath:m.expressionPath, cases:m.cases.map(caseOut)};
      if(m.defaultCase) md.defaultCase=m.defaultCase;
      break;
  }
  if(GLOBAL_OUT_TYPES.includes(n.type)){      // any node may write globals (docs/global-outputs.md); no entries → no key at all
    const go=globalOutsOut(m);
    if(go.length) md.globalOutputs=go;
  }
  const j={nodeId:n.id, nodeCode:'workflow.'+cfg.nt, nodeType:cfg.nt, displayName:n.name, metadata:md};
  j.position={X:n.x, Y:n.y};
  const ps=sidesOut(n); if(ps) j.portSides=ps;      // only dots moved by hand (docs/port-sides.md)
  const sz=sizeOut(n); if(sz) j.size=sz;      // only a size changed by hand (docs/node-size.md)
  const nt=noteOut(n); if(nt) j.note=nt;      // a note to oneself, only when there is one; the backend ignores it (docs/node-note.md)
  return j;
}

/** globalOutputs → JSON: [{name, sourcePath}], rows without an alias are left out. `name` is the alias the later nodes read as global.<name> */
const globalOutsOut=m=>(m.globalOutputs||[]).filter(o=>String(o.name??'').trim()).map(o=>({name:String(o.name).trim(), sourcePath:String(o.sourcePath??'').trim()}));
/** JSON → internal globalOutputs; `alias` is accepted as another spelling of `name`, `path` of `sourcePath` (the export always writes name / sourcePath) */
const globalOutsIn=list=>(Array.isArray(list)?list:[]).filter(o=>o && typeof o==='object').map(o=>({name:String(o.name??o.alias??''), sourcePath:String(o.sourcePath??o.path??'')}));
/** metadata JSON → internal meta (node = the whole node JSON, only needed for the older promptPaths position) */
function metaFromJson(type,md,node){
  const d=defaultMeta(type); md=md||{};
  switch(type){
    case 'start':
      d.inputSchema=schemaIn(md.inputSchema,d.inputSchema); d.inputDefaults=objToKv(md.inputDefaults); break;
    case 'http':
      Object.assign(d,{
        url:md.url||'', method:String(md.method||'GET').toUpperCase(),
        headers:(md.headers||[]).map(h=>({name:h.name||'',value:h.value??''})),
        queryBindings:objToKv(md.queryBindings),
        body: md.body==null ? '' : JSON.stringify(md.body,null,2),
        responsePath: md.responsePath ?? '$',
        executionPolicy:{maxRetries:md.executionPolicy?.maxRetries??0, retryDelayMs:md.executionPolicy?.retryDelayMs??0}
      }); break;
    case 'agent':
      Object.assign(d,{outputSchemaOn:md.outputSchema!=null, outputSchema:schemaIn(md.outputSchema,d.outputSchema), bindingMode:md.bindingMode||'reference',
        agentId:md.agentId||'', agentRevisionNo:md.agentRevisionNo??1, promptPaths:promptPathsIn(md,node), filePaths:pathRowsIn(md.filePaths),
        cache:md.cache!=null ? cacheIn(md.cache) : newCache()});      // no key = off
      if(md.outputSchema!=null && isEmptySchema(d.outputSchema)) d.outputSchemaEmpty=true;      // fields [] + allowAdditionalFields true = "Empty schema" checked, so the agent sync does not fill it again
      break;
    case 'loop':
      Object.assign(d,{mode:md.mode||d.mode, collectionPath:md.collectionPath||'', itemAlias:md.itemAlias||'', indexAlias:md.indexAlias||'',
        maxIterations:md.maxIterations??100, continueOnIterationError:md.continueOnIterationError===true||md.continueOnIterationError==='true',
        bodyNodeIds:[...(md.bodyNodeIds||[])]}); break;
    case 'tool':
      Object.assign(d,{toolRegistryId:md.toolRegistryId||'', argumentBindings:objToKv(md.argumentBindings)}); break;
    case 'setvar':
      d.mappings=(md.mappings||md.variables||[]).map(mappingFromJson); break;   // `variables` = older shape
    case 'filter':
      Object.assign(d,{collectionPath:md.collectionPath??d.collectionPath, itemAlias:md.itemAlias||d.itemAlias, matchMode:matchModeIn(md.matchMode),
        limit:limitIn(md.limit), outputVariable:md.outputVariable??d.outputVariable,
        conditions:conditionsIn(md.conditions,aliasOf(md))}); break;
    case 'split':
      Object.assign(d,{collectionPath:md.collectionPath??d.collectionPath, itemAlias:md.itemAlias||d.itemAlias, outputVariable:md.outputVariable??d.outputVariable,
        cases:(Array.isArray(md.cases)?md.cases:[]).map(c=>({label:String(c?.label??''), matchMode:matchModeIn(c?.matchMode), conditions:conditionsIn(c?.conditions,aliasOf(md))}))}); break;
    case 'aggregate': {
      const a=aliasOf(md), on=(v,dflt)=>v==null ? dflt : v===true || String(v).toLowerCase()==='true';
      Object.assign(d,{collectionPath:String(md.collectionPath??''), itemAlias:md.itemAlias||d.itemAlias,
        valuePath:String(md.valuePath??'').trim()==='' ? '' : toAliasPath(md.valuePath,a),      // written without the alias (url) → item.url, as for conditions
        skipEmpty:on(md.skipEmpty,true), flatten:on(md.flatten,false), unique:on(md.unique,false), outputVariable:String(md.outputVariable??d.outputVariable)}); break; }
    case 'join': {
      const la=String(md.leftAlias??'').trim()||d.leftAlias, ra=String(md.rightAlias??'').trim()||d.rightAlias;
      const key=(v,a)=>String(v??'').trim()==='' ? '' : toAliasPath(v,a);      // written without the alias (customerId) → left.customerId, as for conditions
      Object.assign(d,{mode:String(md.mode??d.mode), leftCollectionPath:String(md.leftCollectionPath??''), leftAlias:la, rightCollectionPath:String(md.rightCollectionPath??''), rightAlias:ra,
        keys:Array.isArray(md.keys) ? md.keys.filter(k=>k && typeof k==='object').map(k=>({leftKey:key(k.leftKey,la), rightKey:key(k.rightKey,ra)})) : d.keys.map(k=>({leftKey:swapAlias(k.leftKey,'left',la), rightKey:swapAlias(k.rightKey,'right',ra)})),
        joinType:String(md.joinType??d.joinType), multipleMatches:String(md.multipleMatches??d.multipleMatches), outputVariable:String(md.outputVariable??d.outputVariable)}); break; }
    case 'file':
      Object.assign(d,{operation:String(md.operation??d.operation), filePath:String(md.filePath??''), skip:limitIn(md.skip), take:limitIn(md.take)}); break;
    case 'fork':
      Object.assign(d,forkMetaIn(md)); break;
    case 'merge':
      d.inputs=(Array.isArray(md.inputs)?md.inputs:[]).map(x=>({alias:String((typeof x==='string' ? x : x?.alias)??'')})); break;
    case 'ifelse':
      Object.assign(d,ifMetaIn(md)); break;
    case 'switch':
      Object.assign(d,{expressionPath:md.expressionPath||'', cases:(md.cases||[]).map(c=>({label:c.label||'',value:String(c.value??''),...(caseOp(c)==='equals' ? {} : {operator:caseOp(c)})})), defaultCase:md.defaultCase||''}); break;
  }
  if(GLOBAL_OUT_TYPES.includes(type)) d.globalOutputs=globalOutsIn(md.globalOutputs);
  return d;
}

/** SourceHandle / TargetHandle of an edge. Loop: body (into the loop body) · completed (out of the loop) · continue (child node back to the Loop). Switch / Conditional Split: output-N, or "default" for the fixed default dot. Merge: TargetHandle input-N. */
function edgeHandles(e){
  const s=byId(e.from), d=byId(e.to), tgt=hasInputs(d) && Number.isInteger(e.inPort) ? 'input-'+e.inPort : null;
  if(s && s.type==='loop') return {src: inBody(s,d)?'body':'completed', tgt};
  if(d && d.type==='loop' && inBody(d,s)) return {src:null, tgt:'continue'};
  if(isIf(s)) return {src: e.port==='default' ? 'false' : e.port===0 ? 'true' : null, tgt};      // If/Else: SourceHandle "true" / "false"
  return {src: e.port==='default' ? 'default' : Number.isInteger(e.port) ? 'output-'+e.port : null, tgt};
}

/** Optional "Appearance" of an edge in the JSON (display only, see docs/edge-appearance.md). null = nothing was adjusted, the key is left out.
 *  Points are canvas coordinates like node positions; for a Loop return path the single point gives the height of its horizontal run. */
function appearanceOut(e){
  const st=e.style||{}, s=byId(e.from), d=byId(e.to), o={};
  if(st.shape) o.Shape=st.shape;
  if(st.line) o.Line=st.line;
  if(st.color) o.Color=st.color;
  if(st.width) o.Width=st.width;
  if(s && d){
    const g=edgeGeom(e,s,d), pts=g.lane ? [] : g.corners ? g.corners.slice(1,-1).map(([x,y])=>({x,y})) : g.ret ? (Number.isFinite(e.run) ? [g.runAt] : []) : g.pts;
    if(pts.length) o.Points=pts.map(p=>({X:Math.round(p.x), Y:Math.round(p.y)}));
  }
  if(e.lbl || e.lrot){      // the case label was moved and / or turned by hand
    const l=e.lbl ? {Position:e.lbl.t} : {};
    if(e.lbl && e.lbl.dx) l.OffsetX=e.lbl.dx; if(e.lbl && e.lbl.dy) l.OffsetY=e.lbl.dy; if(e.lrot) l.Rotation=e.lrot;
    o.Label=l;
  }
  return Object.keys(o).length ? o : null;
}
/** Points that are exactly the corners of a stepped route (across, down, across, …) → its coordinates; null for any other list of points. */
function routeIn(a,b,pts){
  const n=pts.length, eq=(p,q)=>Math.abs(p-q)<=1; if(n<2 || n%2 || !eq(pts[0].y,a.y) || !eq(pts[n-1].y,b.y)) return null;
  for(let i=1;i<n;i++) if(!(i%2 ? eq(pts[i].x,pts[i-1].x) : eq(pts[i].y,pts[i-1].y))) return null;
  return pts.slice(0,-1).map((p,i)=>i%2 ? p.y : p.x);
}
/** Read "Appearance" into an edge; anything unknown or invalid is ignored. Needs the nodes, ports and loop bodies in place. */
function appearanceIn(e,ap,withPoints){
  if(!ap || typeof ap!=='object') return;
  const v=k=>ap[k]??ap[k.toLowerCase()], low=k=>String(v(k)??'').toLowerCase(), st={}, w=Number(v('Width')), ret=isRet(e);
  if(EDGE_SHAPES.includes(low('Shape')) && low('Shape')!==(ret?'step':'curved')) st.shape=low('Shape');
  if(low('Line')==='dashed') st.line='dashed';
  if(/^#[0-9a-f]{6}$/.test(low('Color'))) st.color=low('Color');
  if(w>0 && w!==EDGE_W) st.width=Math.min(8,Math.max(1,w));
  if(Object.keys(st).length) e.style=st;
  const num=x=>x==null||x==='' ? NaN : Number(x);
  const lb=v('Label');
  if(lb && typeof lb==='object'){      // where the case label sits: Position along the path 0–1, OffsetX / OffsetY in px
    const t=num(lb.Position??lb.position), ox=num(lb.OffsetX??lb.offsetX??0), oy=num(lb.OffsetY??lb.offsetY??0);
    if(Number.isFinite(t) && t>=0 && t<=1 && Number.isFinite(ox) && Number.isFinite(oy)){
      let dx=Math.round(ox), dy=Math.round(oy); const d=Math.hypot(dx,dy); if(d>LBL_MAX){ dx=Math.round(dx*LBL_MAX/d); dy=Math.round(dy*LBL_MAX/d); }
      e.lbl={t:+t.toFixed(4), dx, dy};
    }
    const r=num(lb.Rotation??lb.rotation);
    if(Number.isFinite(r)){ let d=normDeg(Math.round(r)); if(d===-180) d=180; if(d) e.lrot=d; }      // degrees, clockwise
  }
  const pts=withPoints && Array.isArray(v('Points')) ? v('Points').map(p=>({x:num(p?.X??p?.x), y:num(p?.Y??p?.y)})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)).slice(0,50) : [];
  if(!pts.length) return;
  e._fix=1;      // the edge has bends: Auto port sides leave its ends where they are (js/port-sides.js)
  const {a,b,vert}=edgeEnds(byId(e.from),byId(e.to),e), co=edgeShape(e,ret)==='step' && !vert ? routeIn(a,b,pts) : null;
  if(co) e.route=tieRoute(a,b,co);
  else if(ret) e.run=Math.round(pts[0].y-b.y); else e.points=pts.map(p=>toRel(a,b,p.x,p.y));
  delete e._fix;
}

function buildDefinition(){
  const v=state.view, cut=exportCut();      // switched-off branches are left out (js/branches.js, docs/disabled-branches.md); null = none
  const gs=groupsOut().map(g=>cut ? {...g, NodeIds:g.NodeIds.filter(i=>!cut.dropped.has(i))} : g).filter(g=>g.NodeIds.length);
  return {workflowDefinition:{
    version:'2.0',
    viewport:{x:Math.round(v.x), y:Math.round(v.y), zoom:+v.k.toFixed(2)},
    nodes:(cut ? cut.nodes : state.nodes).map(nodeToJson),
    edges:(cut ? cut.edges : state.edges).map(e=>{ const h=edgeHandles(e);   // Switch: output-0, output-1… · Loop: body / completed / continue
      const ap=appearanceOut(e);
      return {EdgeId:e.id, EdgeType:'balanced', SourceNodeId:e.from, TargetNodeId:e.to, SourceHandle:cut ? cut.src(e,h.src) : h.src, TargetHandle:cut ? cut.tgt(e,h.tgt) : h.tgt, ...(ap?{Appearance:ap}:{})}; }),
    ...(gs.length ? {Groups:gs} : {})      // display only, left out when there are none (docs/groups.md)
  }};
}

function importWorkflow(obj){
  const def=obj.workflowDefinition||obj;
  if(!Array.isArray(def.nodes)) throw new Error('no "nodes" array found');
  state={nodes:[],edges:[],view:{x:0,y:0,k:1},seq:1,counters:{}};
  layer.textContent=''; els.clear(); selected=null; picked.clear();
  const rev=Object.fromEntries(Object.entries(TYPES).map(([k,c])=>[c.nt,k]));
  rev.variable='setvar';      // accept nodeType "variable" as an alias of set_variable
  rev.if_else=rev.ifelse=rev['if-else']=rev.if='ifelse';      // If/Else is "if/else"; other spellings are read too
  let missingPos=false, unknown=0;
  for(const j of def.nodes){
    let type=rev[j.nodeType]; if(!type){ unknown++; type='tool'; }
    const p=j.position||{}, x=p.X??p.x, y=p.Y??p.y; if(x==null||y==null) missingPos=true;
    const n={ id:uniqueId(j.nodeId||`${TYPES[type].nt}-node`), type, name:j.displayName||TYPES[type].label,
      x:Math.round(x??0), y:Math.round(y??0), meta:metaFromJson(type,j.metadata,j) };
    const sd=sidesIn(j); if(sd) n.sides=sd;
    const sz=sizeIn(j); if(sz) n.size=sz;      // docs/node-size.md
    const nt=noteIn(j); if(nt) n.note=nt;      // docs/node-note.md
    state.counters[type]=(state.counters[type]||0)+1;
    state.nodes.push(n); mountNode(n);
  }
  if(!state.nodes.some(n=>n.type==='start')) addNode('start',60,260);   // only Start is required
  const gs=groupsIn(def.Groups??def.groups); if(gs.length) state.groups=gs;      // optional, display only; invalid entries are skipped
  const ifKeys=new Map(def.nodes.filter(j=>rev[j.nodeType]==='ifelse').map(j=>[j.nodeId, {t:j.metadata?.branches?.[0]?.routeEdgeKey, f:j.metadata?.elseRouteEdgeKey}]));
  const looks=[];      // [edge, Appearance] — applied once ports and loop bodies are known
  for(const e of def.edges||[]){
    const from=e.SourceNodeId??e.sourceNodeId, to=e.TargetNodeId??e.targetNodeId;
    const sh=String(e.SourceHandle??e.sourceHandle??''), th=String(e.TargetHandle??e.targetHandle??'').toLowerCase(), hm=/(\d+)$/.exec(sh);
    const eid=e.EdgeId??e.edgeId, rk=ifKeys.get(from);      // If/Else: SourceHandle true / false, or the edge named by routeEdgeKey / elseRouteEdgeKey
    const port=isIf(byId(from)) ? (lc(sh)==='true' || (rk && eid!=null && eid===rk.t) ? 0 : lc(sh)==='false' || (rk && eid!=null && eid===rk.f) ? 'default' : undefined)
      : hasCases(byId(from)) && sh.toLowerCase()==='default' ? 'default' : hm ? Number(hm[1]) : undefined;
    const several=hasInputs(byId(to)) && hasCases(byId(from));      // several outputs of one node may go into the same Merge
    if(byId(from)&&byId(to)&&!state.edges.some(x=>x.from===from&&x.to===to&&!(several&&x.port!==port))){
      const edge={id:e.EdgeId??e.edgeId??`edge-${from}-${to}`, from, to};
      if(several) for(const id0=edge.id, k={n:2}; state.edges.some(x=>x.id===edge.id); k.n++) edge.id=`${id0}-${k.n}`;
      if(port!==undefined) edge.port=port;
      const im=/^input-(\d+)$/.exec(th); if(im && hasInputs(byId(to))) edge.inPort=Number(im[1]);
      // Loop: SourceHandle "body" / TargetHandle "continue" tell us which nodes belong to the loop body
      const fn=byId(from), tn=byId(to);
      if(fn.type==='loop' && sh.toLowerCase()==='body' && !fn.meta.bodyNodeIds.includes(to)) fn.meta.bodyNodeIds.push(to);
      if(tn.type==='loop' && th==='continue' && !tn.meta.bodyNodeIds.includes(from)) tn.meta.bodyNodeIds.push(from);
      state.edges.push(edge); looks.push([edge,e.Appearance??e.appearance]);
    }
  }
  let synced=0;      // Agent nodes whose agent is defined in the Agents tab follow that agent's OutputSchema
  for(const n of state.nodes) if(n.type==='agent'){ const was=JSON.stringify(schemaOut(n.meta.outputSchema,true)); if(applyAgentSchema(n.meta) && n.meta.outputSchemaOn && JSON.stringify(schemaOut(n.meta.outputSchema,true))!==was) synced++; }
  expandBodies();
  fixPorts();
  const back=previousPathsBack(false);      // JSON exported while a Switch put out { previous, matchedCase }
  looks.forEach(([e,ap])=>appearanceIn(e,ap,!missingPos));      // without node positions the saved bends mean nothing
  if(missingPos){ columnLayout(); state.nodes.forEach(placeNode); }
  renderPanel(); applyView(); renderEdges(); fit();
  if(missingPos) autoLayout(true); else lanesFromPositions();      // only re-arrange when positions are missing
  save();
  return {unknown,synced,back};
}
