/* ===================== Function expressions: =last(split(context.q, '.')) =====================
 * A field that takes one variable path is an expression when its first character (after spaces) is "=". In text with placeholders
 * (HTTP url, header values, body) an expression is written {{= … }}. Inside: function calls, paths read the same way as in the field
 * (context.x, global.x, input.x, nodes.<nodeId>.x, $.x, the itemAlias in Filter / Conditional Split conditions, Aggregate valuePath and
 * Join keys), and literals: 'text' (single quotes, '' for a quote), numbers, true, false, null. No operators.
 * Without "=" a field is a plain path as before, so existing workflows do not change; the exported JSON keeps the text as it is.
 * Spec for the backend: docs/expressions.md (grammar, every function, errors). Here: parser, evaluator (preview with the data of the
 * last run, js/run-samples.js), Validate checks, the slots that can hold an expression, and the tip above the field. Suggestions: js/autocomplete.js */

/** The functions: [min args, max args (Infinity = any)], signature, parameter notes, what it does. Names are case-insensitive. */
const EXPR_FUNCS={
  split:    {n:[2,2], sig:'split(text, separator)', args:['the text to cut','where to cut, not empty'], desc:'cuts text at every separator → list of texts (empty parts kept)'},
  join:     {n:[2,2], sig:'join(list, separator)', args:['the list','text put between the items'], desc:'puts the items of a list together as one text'},
  first:    {n:[1,1], sig:'first(list)', args:['a list or a text'], desc:'the first item of a list (first character of a text); null when empty'},
  last:     {n:[1,1], sig:'last(list)', args:['a list or a text'], desc:'the last item of a list (last character of a text); null when empty'},
  trim:     {n:[1,1], sig:'trim(text)', args:['the text'], desc:'text without spaces, tabs and line breaks at both ends'},
  upper:    {n:[1,1], sig:'upper(text)', args:['the text'], desc:'text in upper case'},
  lower:    {n:[1,1], sig:'lower(text)', args:['the text'], desc:'text in lower case'},
  replace:  {n:[3,3], sig:'replace(text, old, new)', args:['the text','what to look for (case-sensitive, not empty)','what to put instead'], desc:'replaces every occurrence of old with new'},
  concat:   {n:[1,Infinity], sig:'concat(value, value, …)', args:['a value (null counts as empty text)'], desc:'joins the values as text, in order'},
  substring:{n:[2,3], sig:'substring(text, start, length?)', args:['the text','first character, 0 = the first one','how many characters (empty = to the end)'], desc:'a part of a text'},
  length:   {n:[1,1], sig:'length(value)', args:['a text, list or object'], desc:'characters of a text, items of a list, keys of an object; null → 0'},
  if:       {n:[3,3], sig:'if(condition, whenTrue, whenFalse)', args:['true or false (null = false)','the value when true','the value when false'], desc:'one of two values; only the chosen one is worked out'},
  equals:   {n:[2,2], sig:'equals(a, b)', args:['a value','another value'], desc:'true when both values are the same (type and value, no conversion)'},
  coalesce: {n:[1,Infinity], sig:'coalesce(value, value, …)', args:['a value; a path that does not exist counts as null here'], desc:'the first value that is not null'},
  toNumber: {n:[1,1], sig:'toNumber(value)', args:['a number, or a text that holds one'], desc:'the value as a number'},
  toString: {n:[1,1], sig:'toString(value)', args:['any value'], desc:'the value as text (list / object → JSON text)'},
};
const EXPR_FN=Object.fromEntries(Object.entries(EXPR_FUNCS).map(([k,f])=>[k.toLowerCase(),{name:k,...f}]));
const EXPR_MAX_LEN=4000, EXPR_MAX_DEPTH=32;
const EXPR_SCOPES=['context','global','input','nodes','$'];

/** Is this text of a path field an expression? (first character after spaces is =) */
const isExpr=t=>typeof t==='string' && /^\s*=/.test(t);
/** Does this text with placeholders hold a {{= … }}? */
const hasExprPh=t=>typeof t==='string' && /\{\{\s*=/.test(t);

class ExprError extends Error{ constructor(msg,at,kind){ super(msg); this.at=at; this.kind=kind||'error'; } }

/* ---------- tokens ---------- */
const EX_ID0=/[A-Za-z_$]/, EX_IDC=/[A-Za-z0-9_$-]/;
/** src → [{k:'name'|'path'|'str'|'num'|'('|')'|',', v, at, end}]; throws ExprError on a bad character or an open string */
function exprLex(src){
  const out=[]; let i=0;
  while(i<src.length){
    const c=src[i];
    if(/\s/.test(c)){ i++; continue; }
    if(c==='('||c===')'||c===','){ out.push({k:c,at:i,end:i+1}); i++; continue; }
    if(c==="'"){
      let j=i+1, s='';
      for(;;){
        if(j>=src.length) throw new ExprError('this text has no closing quote \'',i,'syntax');
        if(src[j]==="'"){ if(src[j+1]==="'"){ s+="'"; j+=2; continue; } break; }
        s+=src[j++];
      }
      out.push({k:'str',v:s,at:i,end:j+1}); i=j+1; continue;
    }
    if(c==='"') throw new ExprError('text goes in single quotes (\'…\'), not double quotes',i,'syntax');
    const num=/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i));
    if(num && (c!=='-' || /\d/.test(src[i+1]||''))){
      const after=src[i+num[0].length];
      if(after && EX_IDC.test(after) && after!=='-') throw new ExprError(`"${num[0]}${after}…" is not a number`,i,'syntax');
      out.push({k:'num',v:Number(num[0]),at:i,end:i+num[0].length}); i+=num[0].length; continue;
    }
    if(EX_ID0.test(c)){
      let j=i+1, dot=false;
      for(;;){
        while(j<src.length && EX_IDC.test(src[j])) j++;
        if(src[j]==='.' && src[j+1] && EX_IDC.test(src[j+1])){ dot=true; j++; continue; }
        break;
      }
      if(src[j]==='.') throw new ExprError(`"${src.slice(i,j+1)}" is not complete: a name must follow the dot`,i,'syntax');
      if(src[j]==='[') throw new ExprError('an index such as [0] is not supported in paths — use first(…) or last(…)',j,'syntax');
      out.push({k:dot?'path':'name',v:src.slice(i,j),at:i,end:j}); i=j; continue;
    }
    if(c==='{'||c==='}') throw new ExprError(c==='{' ? 'no {{ }} inside an expression — write the path itself, e.g. context.q' : 'unexpected }',i,'syntax');
    throw new ExprError(`unexpected "${c}" — an expression has only functions, paths, 'text', numbers, true, false and null (no operators such as + or ==)`,i,'syntax');
  }
  return out;
}

/* ---------- parser ---------- */
/** src (without the leading =) → AST: {t:'call',name,fn,args,at,end} | {t:'path',v,at,end} | {t:'lit',v,at,end}. Throws ExprError. */
function exprParse(src){
  if(src.length>EXPR_MAX_LEN) throw new ExprError(`the expression is longer than ${EXPR_MAX_LEN} characters`,0,'syntax');
  const tk=exprLex(src); let p=0;
  const peek=()=>tk[p], end=()=>src.length;
  function expr(depth){
    const t=tk[p];
    if(!t) throw new ExprError(p ? 'something is missing at the end' : 'the expression is empty — write a function, e.g. =last(split(context.q, \'.\'))',end(),'syntax');
    if(t.k==='str'||t.k==='num'){ p++; return {t:'lit',v:t.v,at:t.at,end:t.end}; }
    if(t.k==='name'||t.k==='path'){
      p++;
      if(peek() && peek().k==='('){
        if(t.k==='path') throw new ExprError(`"${t.v}" is not a function name (a function name has no dot)`,t.at,'syntax');
        if(depth>=EXPR_MAX_DEPTH) throw new ExprError(`more than ${EXPR_MAX_DEPTH} functions inside each other`,t.at,'syntax');
        p++; const args=[];
        if(peek() && peek().k===')') p++;
        else for(;;){
          if(!peek()) throw new ExprError(`${t.v}( has no closing )`,end(),'syntax');
          args.push(expr(depth+1));
          const s=tk[p];
          if(!s) throw new ExprError(`${t.v}( has no closing )`,end(),'syntax');
          if(s.k===','){ p++; if(peek() && peek().k===')') throw new ExprError('a value is missing after the comma',peek().at,'syntax'); continue; }
          if(s.k===')'){ p++; break; }
          throw new ExprError(`a comma or ) is missing before "${src.slice(s.at,s.end)}"`,s.at,'syntax');
        }
        return {t:'call',name:t.v,fn:EXPR_FN[t.v.toLowerCase()]||null,args,at:t.at,end:tk[p-1].end};
      }
      const w=t.v.toLowerCase();
      if(t.k==='name' && (w==='true'||w==='false'||w==='null')) return {t:'lit',v:w==='null'?null:w==='true',at:t.at,end:t.end};
      return {t:'path',v:t.v,at:t.at,end:t.end};
    }
    if(t.k==='(') throw new ExprError('a ( without a function name before it — brackets only follow a function name',t.at,'syntax');
    throw new ExprError(`unexpected "${t.k}"`,t.at,'syntax');
  }
  const ast=expr(0);
  if(p<tk.length) throw new ExprError(`unexpected "${src.slice(tk[p].at,tk[p].end)}" after the end of the expression`,tk[p].at,'syntax');
  return ast;
}

/* ---------- regions: where in a field an expression is ---------- */
/** Expression regions of a text: [{from, to, closed}] with from..to the source after the = (to = before }} of a placeholder).
 *  tpl = text with placeholders (only {{= … }} counts), else the whole field when it starts with =. */
function exprRegions(text,tpl){
  const t=String(text??'');
  if(!tpl){ const m=/^\s*=/.exec(t); return m ? [{from:m[0].length, to:t.length, closed:true, whole:true}] : []; }
  const out=[], re=/\{\{\s*=/g; let m;
  while((m=re.exec(t))){
    let i=m.index+m[0].length, q=false;
    for(;i<t.length;i++){ if(t[i]==="'") q=!q; else if(!q && t[i]==='}' && t[i+1]==='}') break; }
    out.push({from:m.index+m[0].length, to:i, closed:i<t.length, open:m.index});
    re.lastIndex=Math.min(t.length,i+2);
  }
  return out;
}
/** Every path token in the expressions of a text: [{v, at, end}] (absolute positions); bad text is skipped */
function exprPathTokens(text,tpl){
  const t=String(text??''), out=[];
  for(const r of exprRegions(t,tpl)){
    const src=t.slice(r.from,r.to);
    let tk; try{ tk=exprLex(src); }catch(e){ tk=exprLexLoose(src); }
    tk.forEach((x,i)=>{ if((x.k==='path'||x.k==='name') && !(tk[i+1] && tk[i+1].k==='(') && !/^(true|false|null)$/i.test(x.v)) out.push({v:x.v, at:r.from+x.at, end:r.from+x.end}); });
  }
  return out;
}
/** Tokens of text that does not lex as a whole (an open quote while typing): names and paths outside quotes */
function exprLexLoose(src){
  const out=[], re=/'(?:[^']|'')*'?|[A-Za-z_$][A-Za-z0-9_$-]*(?:\.[A-Za-z0-9_$-]+)*|\(/g; let m;
  while((m=re.exec(src))){ const v=m[0]; if(v[0]==="'") continue; out.push(v==='(' ? {k:'(',at:m.index,end:m.index+1} : {k:v.includes('.')?'path':'name',v,at:m.index,end:m.index+v.length}); }
  return out;
}
/** The text with every path in its expressions passed through fn(path) (rename, alias change, context → nodes.<id>). Text outside expressions is left as it is. */
function exprMapRefs(text,fn,tpl){
  const t=String(text??''), toks=exprPathTokens(t,tpl);
  let out='', last=0;
  for(const x of toks){ out+=t.slice(last,x.at)+fn(x.v); last=x.end; }
  return out+t.slice(last);
}
/** A path inside an expression in the form the other checks read: $ → context, $.x → context.x, $.global.x → global.x */
function exprNormPath(v){
  if(v==='$') return 'context';
  const m=/^\$\.(.*)$/.exec(v); if(!m) return v;
  return /^(global|input|context|nodes)(\.|$)/i.test(m[1]) ? m[1] : 'context.'+m[1];
}
/** For the reference checks (refsIn, nodeRefsIn): the paths of the expressions as plain text, the rest of the text as it is */
function exprRefText(text,tpl){
  if(typeof text!=='string') return text;
  if(!tpl) return isExpr(text) ? exprPathTokens(text,false).map(x=>exprNormPath(x.v)).join(' ') : text;
  if(!hasExprPh(text)) return text;
  const rs=exprRegions(text,true); let out='', last=0;
  for(const r of rs){ out+=text.slice(last,r.open)+' '+exprPathTokens(text.slice(0,r.to),true).filter(x=>x.at>=r.from).map(x=>exprNormPath(x.v)).join(' ')+' '; last=r.closed ? r.to+2 : r.to; }
  return out+text.slice(last);
}

/* ---------- evaluation ---------- */
const exTypeOf=v=>v===null ? 'null' : Array.isArray(v) ? 'list' : typeof v==='object' ? 'object' : typeof v==='string' ? 'text' : typeof v;
/** number → text as JSON writes it (3, 2.5, -0.125) */
const exNumText=v=>Number.isFinite(v) ? JSON.stringify(v) : String(v);
/** toString: null stays null, text as it is, number / boolean as written in JSON, list / object as compact JSON text */
function exToText(v){
  if(v===null || v===undefined) return null;
  if(typeof v==='string') return v;
  if(typeof v==='number') return exNumText(v);
  if(typeof v==='boolean') return v?'true':'false';
  return JSON.stringify(v);
}
function exDeepEq(a,b){
  if(a===b) return true;
  if(a===null || b===null || typeof a!==typeof b) return false;
  if(Array.isArray(a)!==Array.isArray(b)) return false;
  if(Array.isArray(a)) return a.length===b.length && a.every((x,i)=>exDeepEq(x,b[i]));
  if(typeof a==='object'){ const ka=Object.keys(a), kb=Object.keys(b); return ka.length===kb.length && ka.every(k=>Object.prototype.hasOwnProperty.call(b,k) && exDeepEq(a[k],b[k])); }
  return false;
}
/** Evaluate an AST. get(pathText) returns the value or throws ExprError (kind 'missing' when the path does not exist, 'nosample' in the preview). */
function exprEval(ast,get){
  const fail=(node,msg)=>{ throw new ExprError(msg,node.at,'runtime'); };
  const ev=node=>{
    if(node.t==='lit') return node.v;
    if(node.t==='path') return get(node.v,node);
    const f=node.fn; if(!f) fail(node,`unknown function "${node.name}"`);
    const a=node.args, nm=f.name;
    if(a.length<f.n[0] || a.length>f.n[1]) fail(node,`${nm} takes ${f.n[0]===f.n[1] ? f.n[0] : f.n[1]===Infinity ? 'at least '+f.n[0] : f.n[0]+' or '+f.n[1]} value(s), not ${a.length}`);
    const text=(i,what)=>{ const v=ev(a[i]); if(v===null) return null;
      if(typeof v==='object') fail(a[i],`${nm}: ${what||'the text'} is a ${exTypeOf(v)}, not a text`); return exToText(v); };
    const need=(v,i,what)=>{ if(v===null) fail(a[i],`${nm}: ${what} is null`); return v; };
    const whole=(i,what)=>{ const v=ev(a[i]); if(typeof v!=='number' || !Number.isInteger(v) || v<0) fail(a[i],`${nm}: ${what} must be a whole number of 0 or more, not ${exTypeOf(v)==='number' ? v : exTypeOf(v)}`); return v; };
    switch(nm){
      case 'split': { const t=text(0), s=need(text(1,'the separator'),1,'the separator'); if(s==='') fail(a[1],'split: the separator is empty'); return t===null ? null : t.split(s); }
      case 'join': { const l=ev(a[0]), s=need(text(1,'the separator'),1,'the separator'); if(l===null) return null; if(!Array.isArray(l)) fail(a[0],`join: the first value is a ${exTypeOf(l)}, not a list`); return l.map(x=>exToText(x)??'').join(s); }
      case 'first': case 'last': { const l=ev(a[0]); if(l===null) return null;
        if(typeof l==='string' || Array.isArray(l)){ if(!l.length) return null; return nm==='first' ? l[0] : l[l.length-1]; }
        fail(a[0],`${nm}: the value is a ${exTypeOf(l)}, not a list or a text`); }
      case 'trim': { const t=text(0); return t===null ? null : t.replace(/^\s+|\s+$/g,''); }
      case 'upper': { const t=text(0); return t===null ? null : t.toUpperCase(); }
      case 'lower': { const t=text(0); return t===null ? null : t.toLowerCase(); }
      case 'replace': { const t=text(0), o=need(text(1,'old'),1,'old'), w=text(2,'new')??''; if(o==='') fail(a[1],'replace: old is empty'); return t===null ? null : t.split(o).join(w); }
      case 'concat': return a.map((x,i)=>text(i,'value '+(i+1))??'').join('');
      case 'substring': { const t=text(0), s=whole(1,'start'), l=a.length>2 ? whole(2,'length') : null; if(t===null) return null; return l===null ? t.slice(s) : t.substr(s,l); }
      case 'length': { const v=ev(a[0]); if(v===null) return 0; if(typeof v==='string' || Array.isArray(v)) return v.length; if(typeof v==='object') return Object.keys(v).length; fail(a[0],`length: the value is a ${exTypeOf(v)}, not a text, list or object`); }
      case 'if': { const c=ev(a[0]); if(c!==null && typeof c!=='boolean') fail(a[0],`if: the condition is a ${exTypeOf(c)}, not true or false — use equals(…)`); return c ? ev(a[1]) : ev(a[2]); }
      case 'equals': return exDeepEq(ev(a[0]),ev(a[1]));
      case 'coalesce': { for(const x of a){ let v; try{ v=ev(x); }catch(e){ if(x.t==='path' && e.kind==='missing') v=null; else throw e; } if(v!==null) return v; } return null; }
      case 'toNumber': { const v=ev(a[0]); if(v===null) return null; if(typeof v==='number') return v;
        if(typeof v==='string'){ const s=v.trim(); if(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)) return Number(s); fail(a[0],`toNumber: "${v.length>30?v.slice(0,30)+'…':v}" is not a number (use a dot for decimals, no spaces or thousand separators)`); }
        fail(a[0],`toNumber: the value is a ${exTypeOf(v)}, not a number or a text`); }
      case 'toString': return exToText(ev(a[0]));
    }
    fail(node,`unknown function "${node.name}"`);
  };
  return ev(ast);
}

/* ---------- static checks (Validate) ---------- */
const exNear=name=>{ const w=name.toLowerCase(), all=Object.keys(EXPR_FN);
  const d=(s,t)=>{ const m=[...Array(t.length+1).keys()]; for(let i=1;i<=s.length;i++){ let p=m[0]; m[0]=i; for(let j=1;j<=t.length;j++){ const q=m[j]; m[j]=Math.min(m[j]+1,m[j-1]+1,p+(s[i-1]===t[j-1]?0:1)); p=q; } } return m[t.length]; };
  const best=all.map(k=>[k,d(w,k)]).sort((x,y)=>x[1]-y[1])[0];
  return best && best[1]<=2 ? EXPR_FN[best[0]].name : null; };
/** Problems of one expression source: [{msg, at}]. alias = the item alias(es) of the field (item fields), else null */
function exprCheck(src,alias){
  let ast; try{ ast=exprParse(src); }catch(e){ return [{msg:e.message, at:e.at}]; }
  const out=[], aliases=alias ? [].concat(alias) : null;
  const walk=x=>{
    if(x.t==='call'){
      if(!x.fn){ const near=exNear(x.name); out.push({msg:`unknown function "${x.name}"`+(near ? ` — did you mean ${near}?` : ` — the functions are ${Object.values(EXPR_FUNCS).map(f=>f.sig.split('(')[0]).join(', ')}`), at:x.at}); }
      else {
        const [lo,hi]=x.fn.n, k=x.args.length;
        if(k<lo || k>hi) out.push({msg:`${x.fn.name} takes ${lo===hi ? lo : hi===Infinity ? 'at least '+lo : lo+' or '+hi} value(s), not ${k}: ${x.fn.sig}`, at:x.at});
        const lit=i=>x.args[i] && x.args[i].t==='lit' ? x.args[i] : null;
        const nm=x.fn.name;
        if((nm==='split'||nm==='replace') && lit(1) && lit(1).v==='') out.push({msg:`${nm}: the ${nm==='split'?'separator':'old text'} is empty`, at:lit(1).at});
        if(nm==='substring') [1,2].forEach(i=>{ const l=lit(i); if(l && !(typeof l.v==='number' && Number.isInteger(l.v) && l.v>=0)) out.push({msg:`substring: ${i===1?'start':'length'} must be a whole number of 0 or more`, at:l.at}); });
        if(nm==='if' && lit(0) && typeof lit(0).v!=='boolean' && lit(0).v!==null) out.push({msg:'if: the condition must be true or false — use equals(…)', at:lit(0).at});
        if(nm==='toNumber' && lit(0) && typeof lit(0).v==='string' && !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(lit(0).v.trim())) out.push({msg:`toNumber: '${lit(0).v}' is not a number`, at:lit(0).at});
      }
      x.args.forEach(walk);
    } else if(x.t==='path'){
      const head=x.v.split('.')[0], low=head.toLowerCase();
      if(aliases){
        if(!aliases.some(a=>head===a)) out.push({msg:`"${x.v}" does not start with ${aliases.length>1?'an alias ('+aliases.join(' / ')+')':'the itemAlias "'+aliases[0]+'"'} — here a path can only read the item: ${aliases[0]}.field (text goes in single quotes: '${x.v}')`, at:x.at});
      } else if(!EXPR_SCOPES.includes(low) && head!=='$'){
        out.push({msg:`"${x.v}" is not a path or a function — a path starts with context., global., input., ${NODES}. or $. ; text goes in single quotes: '${x.v}'`, at:x.at});
      } else if(head!==low) out.push({msg:`"${head}" must be written in lower case: ${low}`, at:x.at});
      else if((low==='global'||low==='input'||low==='nodes') && !x.v.includes('.')) out.push({msg:`${low} needs a name after it, e.g. ${low==='nodes' ? NODES+'.<nodeId>.field' : low+'.caseId'}`, at:x.at});
    }
  };
  walk(ast);
  return out;
}
/** Every field of node n that can hold an expression: [{o, k, mode:'path'|'tpl'|'item', alias, who}] */
function exprSlots(n){
  const m=n.meta, out=[], add=(o,k,mode,who,alias)=>o && typeof o[k]==='string' && out.push({o,k,mode,who,alias:alias||null});
  switch(n.type){
    case 'http':
      add(m,'url','tpl','url'); add(m,'body','tpl','body');
      m.headers.forEach(x=>add(x,'value','tpl',`header "${x.name||'?'}"`));
      m.queryBindings.forEach(x=>add(x,'value','path',`query "${x.key||'?'}"`)); break;
    case 'agent': m.promptPaths.forEach((x,i)=>add(x,'path','path',`promptPaths "${x.alias||i+1}"`)); m.filePaths.forEach((x,i)=>add(x,'path','path',`filePaths "${x.alias||i+1}"`)); break;
    case 'tool': m.argumentBindings.forEach(x=>add(x,'value','path',`argument "${x.key||'?'}"`)); break;
    case 'setvar': m.mappings.filter(v=>v.source!=='literal').forEach((x,i)=>add(x,'sourcePath','path',`mapping "${x.targetField||'row '+(i+1)}"`)); break;
    case 'loop': add(m,'collectionPath','path','collectionPath'); break;
    case 'filter': add(m,'collectionPath','path','collectionPath'); m.conditions.forEach((c,i)=>add(c,'path','item',`condition ${i+1}`,aliasOf(m))); break;
    case 'split': add(m,'collectionPath','path','collectionPath'); m.cases.forEach((c,j)=>c.conditions.forEach((x,i)=>add(x,'path','item',`case ${j+1} condition ${i+1}`,aliasOf(m)))); break;
    case 'aggregate': add(m,'collectionPath','path','collectionPath'); add(m,'valuePath','item','valuePath',aliasOf(m)); break;
    case 'join': add(m,'leftCollectionPath','path','leftCollectionPath'); add(m,'rightCollectionPath','path','rightCollectionPath');
      m.keys.forEach((x,i)=>{ add(x,'leftKey','item',`key ${i+1} leftKey`,joinAlias(m,'left')); add(x,'rightKey','item',`key ${i+1} rightKey`,joinAlias(m,'right')); }); break;
    case 'switch': add(m,'expressionPath','path','expressionPath'); break;
    case 'ifelse': (m.cases[0]?.conditions||[]).forEach((c,i)=>add(c,'property','path',`condition ${i+1} property`)); break;
    case 'file': add(m,'filePath','path','filePath'); break;
  }
  return out;
}
/** Validate: problems of the expressions in node n: [message] */
function exprIssues(n){
  const out=[];
  for(const s of exprSlots(n)){
    const t=s.o[s.k], rs=exprRegions(t,s.mode==='tpl');
    if(s.mode==='tpl' && !rs.length && /^\s*=\s*[A-Za-z_]+\s*\(/.test(t)) out.push(`${s.who} starts with = — in url, headers and body an expression goes inside {{= … }}, e.g. {{= upper(context.code) }}`);
    for(const r of rs){
      if(!r.closed){ out.push(`${s.who}: {{= has no closing }}`); continue; }
      for(const p of exprCheck(t.slice(r.from,r.to),s.alias)) out.push(`${s.who}: ${p.msg} (at character ${r.from+p.at+1})`);
    }
  }
  return out;
}

/* ---------- preview with the data of the last run (js/run-samples.js) ---------- */
/** shape of run-samples → a sample value; marks.cut is set when a text was shortened */
function exShapeValue(sh,marks){
  if(!sh) return undefined;
  const t=sh.t.split('|').find(x=>x!=='null') || 'null';
  if(t==='null') return null;
  if(t==='object'){ const o={}; for(const [k,x] of Object.entries(sh.k||{})) o[k]=exShapeValue(x,marks); return o; }
  if(t==='array'){ const k=Math.min(sh.n??1,200), v=sh.i ? exShapeValue(sh.i,marks) : null; if(sh.n>200) marks.cut=true; return sh.i ? Array.from({length:k},()=>v) : []; }
  const s=sh.s;
  if(s==null){ marks.cut=true; return t==='string' ? '' : null; }
  if(t==='string'){ try{ return JSON.parse(s); }catch(e){ marks.cut=true; return s.replace(/^"/,'').replace(/"?…?$/,'').replace(/…$/,''); } }
  if(t==='boolean') return s==='true';
  if(t==='number'||t==='integer'){ const v=Number(s); return Number.isFinite(v) ? v : null; }
  return s;
}
/** Path walk on a sample value; throws ExprError 'missing' */
function exWalk(root,segs,full,node){
  let cur=root;
  for(const s of segs){
    if(cur===null || typeof cur!=='object' || Array.isArray(cur)) throw new ExprError(`${full}: ${cur===null ? 'a value on the way is null' : 'a value on the way is a '+exTypeOf(cur)}, so "${s}" cannot be read`,node?node.at:0,'missing');
    const k=Object.prototype.hasOwnProperty.call(cur,s) ? s : Object.keys(cur).find(x=>x.toLowerCase()===s.toLowerCase());
    if(k===undefined) throw new ExprError(`${full} does not exist in the last run's data`,node?node.at:0,'missing');
    cur=cur[k];
  }
  return cur;
}
const exNoSample=(msg,node)=>{ throw new ExprError(msg,node?node.at:0,'nosample'); };
/** get(path) for the preview of node n: values from the last run that reached the nodes before it. mode / side as in the field. marks.cut / marks.from collect notes. */
function exprSampleGet(n,mode,side,marks,alias){
  const smp=q=>q && typeof runSampleOf==='function' ? runSampleOf(q) : null;
  const val=q=>{ const r=smp(q); if(!r || !r.sh) return undefined; marks.from.add(q.name); return exShapeValue(r.sh,marks); };
  let itemCache;
  const get=(path,node)=>{
    const p=exprNormPath(path), segs=p.split('.'), head=segs[0];
    if(alias && [].concat(alias).includes(path.split('.')[0])){
      if(itemCache===undefined){
        const lp=n.type==='join' ? n.meta[(side||'left')+'CollectionPath'] : n.meta.collectionPath;
        let list;
        try{ list=exprValueOf(n,lp,'path',null,marks); }catch(e){ exNoSample(`the list (${String(lp).trim()||'collectionPath'}) has no data from the last run`,node); }
        if(!Array.isArray(list) || !list.length) exNoSample('the list of the last run is empty or not a list, so there is no item to try',node);
        itemCache=list[0]; marks.item=true;
      }
      return exWalk(itemCache,path.split('.').slice(1),path,node);
    }
    if(head==='context'){
      const ps=prevOf(n).filter(q=>!inBody(n,q));
      if(ps.some(q=>q.type==='loop' && inBody(q,n))) exNoSample('the context of the first node of a Loop body is not in the run data',node);
      const withS=ps.map(q=>[q,smp(q)]).filter(([,r])=>r && r.sh).sort((a,b)=>b[1].at-a[1].at);
      if(!withS.length) exNoSample(`no data from the last run for the node before this one${ps.length===1 ? ` ("${ps[0].name}")` : ''} — run the workflow once and show the run on the canvas`,node);
      return exWalk(val(withS[0][0]),segs.slice(1),path,node);
    }
    if(head==='global'||head==='input'){
      const name=segs[1], st=state.nodes.find(x=>x.type==='start'), sv=val(st);
      if(sv && typeof sv==='object' && name in sv) return exWalk(sv,segs.slice(1),path,node);
      const w=typeof globalWritersAt==='function' ? globalWritersAt(n).get(String(name).toLowerCase()) : null;
      for(const x of (w?w.writers:[])){ const v=val(x.node); if(v===undefined) continue;
        return exWalk(exWalk(v,String(x.sourcePath).trim().replace(/^\$\.?/,'').split('.').filter(Boolean),`${x.node.name}: ${x.sourcePath}`,node),segs.slice(2),path,node); }
      exNoSample(`no data from the last run for ${head}.${name}`,node);
    }
    if(head==='nodes'){
      const q=byId(segs[1]); if(!q) exNoSample(`no node has nodeId "${segs[1]}"`,node);
      const v=val(q); if(v===undefined) exNoSample(`no data from the last run for "${q.name}"`,node);
      return exWalk(v,segs.slice(2),path,node);
    }
    exNoSample(`"${path}" is not a path the preview can read`,node);
  };
  return get;
}
/** The value of a field (plain path or expression) of node n with the last run's data; throws ExprError */
function exprValueOf(n,text,mode,side,marks,alias){
  const t=String(text??'').trim(), get=exprSampleGet(n,mode,side,marks,alias);
  if(isExpr(t)) return exprEval(exprParse(t.replace(/^\s*=/,'')),get);
  if(!t) throw new ExprError('empty',0,'nosample');
  return get(t.replace(/^\$\.?$/,'$'),null);
}
/** Preview of one expression source: {ok, value, cut, from, item} or {error, kind} */
function exprPreview(n,src,mode,side,alias){
  const marks={cut:false, from:new Set(), item:false};
  try{ const v=exprEval(exprParse(src),exprSampleGet(n,mode,side,marks,alias)); return {ok:true, value:v, cut:marks.cut, from:[...marks.from], item:marks.item}; }
  catch(e){ return {error:e.message, kind:e.kind||'runtime', at:e.at}; }
}

/* ---------- the tip above a field: syntax + result with the last run's data ---------- */
const exTip=h('div',{id:'exprTip',role:'status'}); exTip.hidden=true; document.body.append(exTip);
const exShow=v=>{ const s=v===undefined ? '—' : JSON.stringify(v); return s.length>160 ? s.slice(0,160)+'…' : s; };
/** The expression region of field el at its caret: {src, at (offset in the field), mode, alias} or null */
function exprAtCaret(el){
  const mode=el.dataset.ac; if(!mode || mode==='own') return null;
  const val=el.value, caret=el.selectionStart??val.length, tpl=mode==='tpl';
  const r=exprRegions(val,tpl).find(x=>caret>=x.from-1 && caret<=x.to+(x.closed&&tpl?0:0)) ; if(!r) return null;
  let alias=null;
  if(mode==='item' && curNode){ const m=curNode.meta; alias=curNode.type==='join' ? joinAlias(m,el.dataset.side||'left') : aliasOf(m); }
  return {src:val.slice(r.from,r.to), from:r.from, closed:r.closed, mode, alias};
}
function exprTipUpdate(el){
  const x=el && curNode && exprAtCaret(el);
  if(!x){ exTip.hidden=true; return; }
  exTip.textContent='';
  const head=h('div',{class:'ex-head'},h('b',{},'ƒx'),' ');
  let probs=x.closed ? exprCheck(x.src,x.alias) : [{msg:'{{= has no closing }}',at:x.src.length}];
  if(probs.length) head.append(h('span',{class:'ex-err'},'✗ '+probs[0].msg+(probs.length>1 ? ` (+${probs.length-1} more)` : '')));
  else head.append(h('span',{class:'ex-ok'},'✓ valid'));
  exTip.append(head);
  if(!probs.length){
    const p=exprPreview(curNode,x.src,x.mode,el.dataset.side,x.alias);
    if(p.ok) exTip.append(h('div',{class:'ex-val'},h('span',{class:'ex-k'},'last run → '),h('code',{},exShow(p.value)),h('small',{},` ${exTypeOf(p.value)}${p.item?' · a sample item of the list':''}${p.cut?' · sample text shortened':''}${p.from.length?' · data of '+p.from.map(s=>`"${s}"`).join(', '):''}`)));
    else exTip.append(h('div',{class:p.kind==='nosample'?'ex-val muted':'ex-val ex-err'},h('span',{class:'ex-k'},'last run → '),p.kind==='nosample' ? p.error : '✗ '+p.error));
  } else exTip.append(h('div',{class:'ex-val muted'},'Functions: '+Object.values(EXPR_FUNCS).map(f=>f.sig.split('(')[0]).join(', ')+' · text in single quotes · docs/expressions.md'));
  exTip.hidden=false;
  const r=el.getBoundingClientRect(), w=Math.min(Math.max(r.width,300),innerWidth-16);
  exTip.style.width=w+'px'; exTip.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';
  const th=exTip.offsetHeight; exTip.style.top=(r.top-th-4>=8 ? r.top-th-4 : r.bottom+4)+'px';
}
const exTipFor=ev=>{ const t=ev.target; if(t && t.dataset && t.dataset.ac) exprTipUpdate(t); };
pbody.addEventListener('input',exTipFor);
pbody.addEventListener('focusin',exTipFor);
pbody.addEventListener('click',exTipFor);
pbody.addEventListener('keyup',ev=>{ if(/^(Arrow|Home|End)/.test(ev.key)) exTipFor(ev); });
pbody.addEventListener('focusout',()=>{ exTip.hidden=true; });
window.addEventListener('scroll',ev=>{ if(!exTip.hidden && ev.target!==exTip){ const a=document.activeElement; if(a && a.dataset && a.dataset.ac) exprTipUpdate(a); } },true);

/* ---------- suggestions inside an expression (called by acAt, js/autocomplete.js) ---------- */
const EX_FN_COLOR='#be185d';
/** {items, from, to, auto} for the caret of el when it is inside an expression; undefined when it is not; null for nothing to suggest */
function exprAc(el,n,mode,force){
  if(mode==='own') return undefined;
  const val=el.value, caret=el.selectionStart, tpl=mode==='tpl';
  const r=exprRegions(val,tpl).find(x=>caret>=x.from && caret<=x.to); if(!r) return undefined;
  const src=val.slice(r.from,caret);
  let q=false, stack=[];
  for(let i=0;i<src.length;i++){
    const c=src[i];
    if(c==="'"){ q=!q; continue; } if(q) continue;
    if(c==='('){ const nm=/([A-Za-z_$][A-Za-z0-9_$]*)\s*$/.exec(src.slice(0,i)); stack.push({name:nm?nm[1]:'', arg:0}); }
    else if(c===')') stack.pop();
    else if(c===',' && stack.length) stack[stack.length-1].arg++;
  }
  if(q) return null;                                                    // inside 'text'
  const token=/[A-Za-z0-9_$.\-]*$/.exec(src)[0];
  if(/^[-\d]/.test(token)) return null;                                 // a number
  const before=src.slice(0,src.length-token.length).replace(/\s+$/,''), prev=before.slice(-1);
  if(!token && before && !['(',','].includes(prev)) return null;       // after a value: a comma or ) comes next
  const tail=/^[A-Za-z0-9_$.\-]*/.exec(val.slice(caret))[0], from=caret-token.length, to=caret+tail.length;
  const call=stack[stack.length-1], fn=call && EXPR_FN[call.name.toLowerCase()];
  const rows=[];
  if(fn && !token){
    const ps=fn.sig.replace(/^[^(]*\(|\)$/g,'').split(/,\s*/), k=Math.min(call.arg,ps.length-1);
    rows.push({text:'', label:fn.name+'('+ps.map((p,i)=>i===k?'‹'+p+'›':p).join(', ')+')', type:'', from:fn.args[Math.min(call.arg,fn.args.length-1)], color:EX_FN_COLOR, hint:true});
  }
  const fnRows=token.includes('.') || token.startsWith('$') ? [] : Object.values(EXPR_FUNCS).filter(f=>f.sig.toLowerCase().startsWith(token.toLowerCase()))
    .map(f=>({text:f.sig.split('(')[0]+'(', label:f.sig, type:'function', from:f.desc, color:EX_FN_COLOR, more:true}));
  let vars=[];
  if(mode==='item'){
    const side=el.dataset.side, list=acItemFields(n,n.type==='join' ? side||'left' : undefined);
    vars=acMatch(list,token).map(({v})=>({text:v.path, label:v.path, type:v.type, from:v.from, color:AC_COLOR.context, more:false}));
  } else {
    const all=acVars(n).filter(v=>!v.whole);
    if(token.startsWith('$')) vars=(token.startsWith('$.') ? acDollar(all,token.slice(2)) : acDollar(all,'')).map(x=>({...x,text:'$.'+x.text}));
    else vars=acMatch(all,token).map(({v,scope})=>({text:(scope?scope+'.':'')+v.path+(v.node?'.':''), label:(scope?scope+'.':'')+(v.path||'…')+(v.path.endsWith('.')?'…':''), type:v.type, from:v.from, color:AC_COLOR[v.scope], more:v.more||!v.path}))
      .filter(x=>x.text!=='context.' || token);
  }
  if(!token && !call) rows.push(...fnRows, ...vars);
  else if(!token) rows.push(...vars, ...fnRows);
  else rows.push(...fnRows, ...vars);
  if(!rows.length) return null;
  const exact=rows.some(x=>!x.more && !x.hint && x.text===token);
  if(!force && exact && rows.filter(x=>!x.hint).length===1) return null;
  return {items:rows, from, to, auto:!!token && !exact};
}
