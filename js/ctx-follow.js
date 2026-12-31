/* ===================== Keep context references right when a node is put in between (docs/node-references.md, "Inserting a node") =====================
 * context.x / $.x / {{context:x}} read the output of the node right before. When a node N is put between A and B (A → N → B, by moving an
 * edge end, or deleting A → B and connecting A → N → B), context in B would silently mean N's output. Every save() compares, per node, where
 * its context came from before and now; when the old source still runs before the node, its context references are rewritten to
 * nodes.<old source>.x, so they keep reading the same data. Switch, If/Else and Fork pass the context on, so the source is the first node
 * behind them that makes an output; matchedCase comes from the nearest Switch. The source is kept per node as n.ctxFrom (browser only, never
 * exported). The rewrite is part of the same undo step as the edge change. */
const CTX_PASS=n=>!!n && (n.type==='switch' || isIf(n) || isFork(n));      // pass the context they received on to the next node
/** Where the context of n comes from: [node right before, …, first node behind the pass-through nodes] (ids), or null when that is not one
 *  node now (no or several previous nodes, or a Switch / If/Else / Fork on the way with no or several inputs: an edge is being moved) */
function ctxChain(n){
  if(!n || hasInputs(n) || n.type==='start') return null;      // a Merge gets its branches by name, not one context
  const out=[], seen=new Set([n.id]); let c=n;
  for(;;){
    const ps=realPrevOf(c);
    if(ps.length!==1) return null;
    const p=ps[0]; if(seen.has(p.id)) return null;
    seen.add(p.id); out.push(p.id);
    if(!CTX_PASS(p)) return out;
    c=p;
  }
}
/** every node that runs before n, over all edges (without the edge that closes a Loop) */
function ctxAncestors(n){
  const seen=new Set(), q=[n.id];
  while(q.length){ const c=q.shift(); for(const e of state.edges) if(e.to===c && !isReturn(e) && !seen.has(e.from)){ seen.add(e.from); q.push(e.from); } }
  seen.delete(n.id); return seen;
}
const CTX_TPL_RE=/\{\{(\s*)context(\s*[:.]\s*)([A-Za-z_][\w-]*)/g;                 // {{context:x}}, {{ context.x }}
const CTX_DOT_RE=/(?<![\w.$:-])(?:\$\.)?context\.([A-Za-z_$][\w$-]*)/g;            // context.x, $.context.x
const CTX_DOLLAR_RE=/^(\s*)\$\.(?!(?:global|input|context|nodes)(?![\w$-]))([A-Za-z_$][\w$-]*)/;      // a path that starts with $.x ($ = the context)
const CTX_WHOLE_RE=/^(\s*)(?:\$\.?|context|\$\.context)(\s*)$/;                     // the whole context
/** text with its context references pointed at nodes.<t>; tf = target for fields, tc = target for matchedCase (null = leave it); tpl = HTTP url / body / header: only {{ }} */
function ctxRewrite(text,tf,tc,tpl){
  const to=name=>isMatchedCase(name) ? tc : tf;
  if(!tpl && isExpr(text)) return exprMapRefs(text,v=>ctxRewrite(v,tf,tc,false),false);      // =…: each path inside (js/expr.js)
  if(tpl && hasExprPh(text)) text=exprMapRefs(text,v=>ctxRewrite(v,tf,tc,false),true);       // {{= … }}: the paths inside, then the {{context:x}} placeholders
  let t=String(text).replace(CTX_TPL_RE,(m,sp,sep,name)=>{ const id=to(name); return id ? `{{${sp}${NODES}${sep.includes(':')?':':'.'}${id}.${name}` : m; });
  if(tpl) return t;
  t=t.replace(CTX_DOT_RE,(m,name)=>{ const id=to(name); return id ? `${NODES}.${id}.${name}` : m; });
  t=t.replace(CTX_DOLLAR_RE,(m,sp,name)=>{ const id=to(name); return id ? `${sp}${NODES}.${id}.${name}` : m; });
  t=t.replace(CTX_WHOLE_RE,(m,a,b)=>tf ? `${a}${NODES}.${tf}${b}` : m);
  return t;
}
/** HTTP url, body and header values are text with placeholders; every other slot is one variable path */
const ctxTplSlot=(n,o,k)=>n.type==='http' && (o===n.meta && (k==='url' || k==='body') || (k==='value' && n.meta.headers.includes(o)));
/** Record where every node's context comes from now, without rewriting anything (open, import, undo / redo) */
function syncCtxChains(){ for(const n of state.nodes){ const c=ctxChain(n); if(c) n.ctxFrom=c; } }
/** Called by save(): rewrite context references of nodes whose context now comes from a node put in between. Returns [{n, count, from}] */
function followContext(){
  const done=[];
  for(const n of state.nodes){
    const cur=ctxChain(n); if(!cur) continue;      // no single previous node now (a deleted edge, two inputs for a moment): keep what was known
    const old=Array.isArray(n.ctxFrom) ? n.ctxFrom : null; n.ctxFrom=cur;
    if(!old || histMute) continue;
    const sw=ids=>ids.find(id=>byId(id)?.type==='switch')||null;
    const oO=old[old.length-1], nO=cur[cur.length-1], oS=sw(old), nS=sw(cur);
    if(oO===nO && oS===nS) continue;
    const up=ctxAncestors(n), ok=id=>!!id && !!byId(id) && up.has(id) && NODE_ID_RE.test(id);
    const tf=oO!==nO && ok(oO) ? oO : null;
    const tc=oS ? (oS!==nS && ok(oS) ? oS : null) : tf;      // matchedCase: from the nearest Switch; with no Switch before it is a field like any other
    if(!tf && !tc) continue;
    let count=0;
    for(const [o,k] of refSlots(n)){
      const t=o[k]; if(typeof t!=='string' || !t) continue;
      const u=ctxRewrite(t,tf,tc,ctxTplSlot(n,o,k));
      if(u!==t){ o[k]=u; count++; }
    }
    if(count) done.push({n,count,from:byId(tf||tc)});
  }
  if(done.length){
    const d=done[0], more=done.length>1 ? ` (and ${done.length-1} more node${done.length>2?'s':''})` : '';
    setTimeout(()=>{
      toast(`A node was put before "${d.n.name}": ${d.count} context reference${d.count>1?'s':''} now read ${NODES}.${d.from.id}… so they keep reading "${d.from.name}"${more}. Ctrl+Z to undo`,'ok');
      if(curNode && done.some(x=>x.n===curNode) && !panel.hidden) renderPanel(true);
    });
  }
  return done;
}
