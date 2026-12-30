/* ===================== Paste curl → HTTP node =====================
   A curl command (bash, cmd or PowerShell style) read into the HTTP node's fields: method, url, headers, body.
   Entry points: Ctrl/Cmd+V of text that starts with "curl" on the canvas (new HTTP node), "Paste curl…" in the HTTP
   node panel (fills that node), and the Import JSON dialog (curl text there goes here). Secret header / query values
   can be moved into an environment variable on the way in ({{$KEY}}). Spec: docs/curl-import.md */

/** Words of a shell command line: bash quoting ('…', "…" with \ escapes, $'…'), \ + newline, cmd ^ + newline and ^x,
    PowerShell ` + newline. Returns an array of strings. */
function curlWords(text){
  let s=String(text).replace(/\r\n?/g,'\n');
  s=s.replace(/\\\n/g,' ').replace(/\^\n/g,' ').replace(/`\n/g,' ');      // line continuations: bash \, cmd ^, PowerShell `
  const cmd=/\^"/.test(s) || /(^|\s)\^\s*$/m.test(s);      // cmd.exe style quoting: ^" … ^"
  if(cmd) s=s.replace(/\^(.)/g,'$1');
  const out=[]; let cur=null, i=0;
  const push=()=>{ if(cur!==null){ out.push(cur); cur=null; } };
  while(i<s.length){
    const c=s[i];
    if(/\s/.test(c)){ push(); i++; continue; }
    if(cur===null) cur='';
    if(c==="'" ){ const j=s.indexOf("'",i+1); if(j<0){ cur+=s.slice(i+1); i=s.length; } else { cur+=s.slice(i+1,j); i=j+1; } continue; }
    if(c==='$' && s[i+1]==="'"){      // $'…' with C escapes
      i+=2; while(i<s.length && s[i]!=="'"){
        if(s[i]==='\\' && i+1<s.length){ const e=s[i+1]; cur+= e==='n'?'\n' : e==='t'?'\t' : e==='r'?'\r' : e; i+=2; }
        else cur+=s[i++];
      } i++; continue;
    }
    if(c==='"'){
      i++; while(i<s.length && s[i]!=='"'){
        if(s[i]==='\\' && i+1<s.length && (cmd ? s[i+1]==='"' : '"\\$`\n'.includes(s[i+1]))){ cur+=s[i+1]; i+=2; }
        else if(cmd && s[i]==='"' && s[i+1]==='"'){ cur+='"'; i+=2; }
        else cur+=s[i++];
      } i++; continue;
    }
    if(c==='\\' && i+1<s.length){ cur+=s[i+1]; i+=2; continue; }
    cur+=c; i++;
  }
  push();
  return out;
}

/** JSON text with // and /* *\/ comments taken out (not inside strings), and trailing commas before } or ] */
function stripJsonComments(t){
  let o='', i=0, str=false;
  while(i<t.length){
    const c=t[i];
    if(str){ o+=c; if(c==='\\'){ o+=t[i+1]??''; i+=2; continue; } if(c==='"') str=false; i++; continue; }
    if(c==='"'){ str=true; o+=c; i++; continue; }
    if(c==='/' && t[i+1]==='/'){ while(i<t.length && t[i]!=='\n') i++; continue; }
    if(c==='/' && t[i+1]==='*'){ const j=t.indexOf('*/',i+2); i= j<0 ? t.length : j+2; continue; }
    o+=c; i++;
  }
  return o.replace(/,(\s*[}\]])/g,'$1');
}

const CURL_NOARG=new Set(['-s','--silent','-S','--show-error','-k','--insecure','-L','--location','-v','--verbose','-i','--include','--compressed',
  '-f','--fail','--fail-with-body','-#','--progress-bar','-N','--no-buffer','-g','--globoff','--http1.1','--http2','--http2-prior-knowledge','--http3',
  '-n','--netrc','--location-trusted','-O','--remote-name','-J','--remote-header-name','--ssl','--tlsv1.2','--tlsv1.3','-q','--disable','--raw','--no-keepalive','--anyauth','--basic','--digest','--ntlm','--negotiate']);
const CURL_ARG_IGNORED=new Set(['-o','--output','-m','--max-time','--connect-timeout','--retry','--retry-delay','--retry-max-time','-w','--write-out',
  '-x','--proxy','--proxy-user','--cacert','--capath','-E','--cert','--key','--cert-type','--key-type','--resolve','--connect-to','--interface',
  '-c','--cookie-jar','-D','--dump-header','--limit-rate','-r','--range','-y','--speed-time','-Y','--speed-limit','--max-redirs','-z','--time-cond',
  '--trace','--trace-ascii','--stderr','-K','--config','--unix-socket','--abstract-unix-socket','--aws-sigv4','--oauth2-bearer-ignored','-t','--telnet-option']);
const CURL_SHORT_ARG='XHdAebuoFmTwxEcDrKyYzt';      // short options that take a value (glued -XPOST, -H'…' or the next word)

/** A curl command → {method, url, headers:[{name,value}], body (text, pretty JSON when it is JSON), bodyIsJson, notes:[…]}.
    Throws when the text is not a curl command or has no URL. */
function parseCurl(text){
  const words=curlWords(String(text).trim());
  while(words.length && /^(\$|>|PS>?)$/.test(words[0])) words.shift();      // a prompt copied with the command
  if(!words.length || !/^curl(\.exe)?$/i.test(words[0])) throw new Error('This is not a curl command: it should start with "curl"');
  const r={method:'', url:'', headers:[], data:[], json:false, get:false, head:false, form:[], user:null, query:[], notes:[]};
  const unknown=new Set();
  const addH=(raw)=>{ const k=raw.indexOf(':'); if(k<0){ if(raw.trim().endsWith(';')) r.headers.push({name:raw.trim().slice(0,-1),value:''}); else r.notes.push(`Header "${raw}" has no ":" — left out`); return; }
    const name=raw.slice(0,k).trim(), value=raw.slice(k+1).trim(); if(name) r.headers.push({name,value}); };
  for(let i=1;i<words.length;i++){
    let w=words[i], val;
    const next=()=>{ if(val!==undefined) return val; if(i+1>=words.length) throw new Error(`${w} needs a value`); return words[++i]; };
    if(w.startsWith('--')){ const eq=w.indexOf('='); if(eq>2 && !['--data','--data-raw','--data-binary','--data-ascii','--data-urlencode','--json'].includes(w.slice(0,eq))){ val=w.slice(eq+1); w=w.slice(0,eq); } }
    else if(/^-[A-Za-z#]/.test(w) && w.length>2){      // -XPOST, -H'…', -sSL, -sX POST
      const flags=w.slice(1); let j=0, expanded=[];
      while(j<flags.length){ const f=flags[j]; if(CURL_SHORT_ARG.includes(f)){ expanded.push(['-'+f, j+1<flags.length ? flags.slice(j+1) : undefined]); break; } expanded.push(['-'+f]); j++; }
      for(let k=0;k<expanded.length-1;k++) handle(expanded[k][0]);
      w=expanded[expanded.length-1][0]; val=expanded[expanded.length-1][1];
    }
    handle(w);
    function handle(opt){
      switch(opt){
        case '-X': case '--request': r.method=next().toUpperCase(); break;
        case '--url': r.url=next(); break;
        case '-H': case '--header': { const v=next(); if(v.startsWith('@')) r.notes.push(`Headers from a file (${v}) are not read — add them by hand`); else addH(v); break; }
        case '-d': case '--data': case '--data-ascii': case '--data-binary': case '--data-raw': case '--data-urlencode': {
          const v=next();
          if(v.startsWith('@') && opt!=='--data-raw'){ r.notes.push(`The body is read from a file (${v}) by curl — paste the file's content into body`); break; }
          r.data.push(v); break;
        }
        case '--json': { const v=next(); if(v.startsWith('@')) r.notes.push(`The body is read from a file (${v}) by curl — paste the file's content into body`); else r.data.push(v); r.json=true; break; }
        case '-F': case '--form': case '--form-string': r.form.push(next()); break;
        case '-u': case '--user': r.user=next(); break;
        case '-A': case '--user-agent': r.headers.push({name:'User-Agent',value:next()}); break;
        case '-e': case '--referer': r.headers.push({name:'Referer',value:next()}); break;
        case '-b': case '--cookie': { const v=next(); if(v.includes('=')) r.headers.push({name:'Cookie',value:v}); else r.notes.push(`Cookies from a file (${v}) are not read`); break; }
        case '--oauth2-bearer': r.headers.push({name:'Authorization',value:'Bearer '+next()}); break;
        case '--url-query': r.query.push(next()); break;
        case '-G': case '--get': r.get=true; break;
        case '-I': case '--head': r.head=true; break;
        default:
          if(CURL_NOARG.has(opt)) break;
          if(CURL_ARG_IGNORED.has(opt)){ next(); break; }
          if(opt.startsWith('-') && opt!=='-') { unknown.add(opt); break; }
          if(!r.url) r.url=opt; else r.notes.push(`Extra word "${opt.length>40?opt.slice(0,40)+'…':opt}" left out (only one URL is used)`);
      }
    }
  }
  if(!r.url) throw new Error('No URL found in the curl command');
  if(unknown.size) r.notes.push(`Options not understood and left out: ${[...unknown].join(' ')}`);
  if(!/^[a-z][\w+.-]*:\/\//i.test(r.url) && !/^\{\{/.test(r.url)){ r.notes.push(`The URL has no http:// or https:// — curl would use http://. Check it`); }
  // -u user:password → Basic auth header
  if(r.user!=null && !r.headers.some(h=>/^authorization$/i.test(h.name))){
    const up=r.user.includes(':') ? r.user : r.user+':';
    let b64; try{ b64=btoa(unescape(encodeURIComponent(up))); }catch(e){ b64=btoa(up); }
    r.headers.push({name:'Authorization',value:'Basic '+b64});
  }
  if(r.json){
    if(!r.headers.some(h=>/^content-type$/i.test(h.name))) r.headers.push({name:'Content-Type',value:'application/json'});
    if(!r.headers.some(h=>/^accept$/i.test(h.name))) r.headers.push({name:'Accept',value:'application/json'});
  }
  let url=r.url;
  const addQuery=q=>{ url += (url.includes('?') ? (/[?&]$/.test(url)?'':'&') : '?') + q; };
  r.query.forEach(addQuery);
  let body='';
  if(r.get && r.data.length){ addQuery(r.data.join('&')); }
  else if(r.data.length) body = r.json ? r.data.join('') : r.data.join('&');
  if(r.form.length) r.notes.push(`Form fields (-F) are multipart/form-data, which the HTTP node does not send: ${r.form.map(f=>f.split('=')[0]).join(', ')} left out`);
  let method=r.method || (r.head ? 'HEAD' : r.get ? 'GET' : (r.data.length||r.form.length) ? 'POST' : 'GET');
  if(!HTTP_METHODS.includes(method)){ r.notes.push(`Method ${method} is not one the HTTP node offers (${HTTP_METHODS.join(', ')}) — set to ${body?'POST':'GET'}`); method=body?'POST':'GET'; }
  let bodyIsJson=false;
  if(body.trim()){
    const tryJson=t=>{ try{ return {ok:true, v:JSON.parse(t)}; }catch(e){ return {ok:false}; } };
    let p=tryJson(body);
    if(!p.ok){ const clean=stripJsonComments(body); p=tryJson(clean); if(p.ok && clean.trim()!==body.trim()) r.notes.push('Comments (// …) in the body were taken out so it is valid JSON'); }
    if(p.ok && p.v!==null && typeof p.v==='object'){ body=JSON.stringify(p.v,null,2); bodyIsJson=true; }
    else r.notes.push('The body is not JSON. The HTTP node sends a JSON body, so Export stops until it is changed to JSON'+(/^[^{\[][^=&]*=/.test(body.trim())?' (it looks like form data: key=value&…)':''));
    if(method==='GET'){ r.notes.push('A GET request with a body: the HTTP node shows body only for other methods, so method is set to POST'); method='POST'; }
  }
  return {method, url, headers:r.headers, body, bodyIsJson, notes:r.notes};
}

/* --- secrets: header and query values that look like credentials --- */
const CURL_SECRET_HEADER=/^(authorization|proxy-authorization|cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|ocp-apim-subscription-key|x-functions-key|x-goog-api-key|private-token|x-amz-security-token)$|token|secret|password|api[-_]?key/i;
const CURL_SECRET_QUERY=/^(key|api[-_]?key|apikey|token|access[-_]?token|auth|sig|signature|code|secret|password|client[-_]?secret|sv)$/i;
/** an env key from the host: abc.azuredatabricks.net → DATABRICKS, api.openai.com → OPENAI */
function curlHostName(url){
  let host=''; try{ host=new URL(url).hostname; }catch(e){ host=(String(url).match(/^[a-z]+:\/\/([^/:?#]+)/i)||[])[1]||''; }
  if(!host || /^\{\{/.test(host)) return 'API';
  const parts=host.split('.').filter(p=>!/^(www|api|com|net|org|io|co|vn|dev|app|azure|cloud|services|local|localhost|internal|\d+)$/i.test(p));
  let base=parts.length>1 ? parts[parts.length-1] : parts[0] || host.split('.')[0];
  base=base.replace(/^azure(?=.)/i,'');      // azuredatabricks → databricks
  return (base||'API').replace(/[^A-Za-z0-9]+/g,'_').toUpperCase();
}
/** Values in the parsed request that look like secrets: [{where:'header'|'query', name, index, secret, prefix, key}] */
function curlSecrets(p){
  const out=[], base=curlHostName(p.url);
  p.headers.forEach((h,index)=>{
    if(!CURL_SECRET_HEADER.test(h.name) || !h.value || /\{\{\s*\$/.test(h.value)) return;
    const m=/^(Bearer|Basic|Token|Bot|ApiKey|SharedAccessSignature)\s+(.+)$/i.exec(h.value);
    const prefix=m ? m[1]+' ' : '', secret=m ? m[2] : h.value;
    const kind=/^basic$/i.test(m?.[1]||'') ? 'BASIC_AUTH' : /^authorization$/i.test(h.name) ? 'TOKEN' : /cookie/i.test(h.name) ? 'COOKIE' : /key/i.test(h.name) ? 'API_KEY' : h.name.replace(/[^A-Za-z0-9]+/g,'_').toUpperCase();
    out.push({where:'header', name:h.name, index, secret, prefix, key:`${base}_${kind}`});
  });
  const qi=p.url.indexOf('?');
  if(qi>=0) p.url.slice(qi+1).split('#')[0].split('&').forEach(pair=>{
    const [k,...v]=pair.split('='); const val=v.join('=');
    if(k && val && CURL_SECRET_QUERY.test(decodeURIComponent(k)) && !/\{\{/.test(val)) out.push({where:'query', name:k, secret:val, prefix:'', key:`${base}_${k.replace(/[^A-Za-z0-9]+/g,'_').toUpperCase()}`});
  });
  const seen=new Map();      // two secrets would get the same key name → _2, _3
  for(const s of out){ const n=(seen.get(s.key)||0)+1; seen.set(s.key,n); if(n>1) s.key+='_'+n; }
  return out;
}
/** The parsed request with the chosen secrets replaced by {{$key}} (keys from the rows, already made unique in the environment) */
function curlApplySecrets(p,rows){
  const q={...p, headers:p.headers.map(h=>({...h}))};
  for(const s of rows){
    if(s.where==='header') q.headers[s.index].value=s.prefix+`{{$${s.key}}}`;
    else q.url=q.url.replace(new RegExp('([?&]'+s.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'=)'+s.secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),`$1{{$${s.key}}}`);
  }
  return q;
}
/** A node name from the request: "POST query" (method + last path part) */
function curlNodeName(p){
  let path=''; try{ path=new URL(p.url.replace(/\{\{[^}]*\}\}/g,'x')).pathname; }catch(e){ path=p.url.split('?')[0]; }
  const last=decodeURIComponent(path.split('/').filter(Boolean).pop()||'').replace(/\{\{[^}]*\}\}/g,'').slice(0,28);
  return last ? `${p.method} ${last}` : `HTTP ${p.method}`;
}
const looksLikeCurl=t=>/^\s*(\$\s+|PS>?\s*)?curl(\.exe)?\s/i.test(String(t||''));

/* ===================== The dialog ===================== */
let curlTarget=null;      // id of the HTTP node to fill, or null for a new node
function openCurl(text,targetId){
  curlTarget=targetId||null;
  $('#crlTitle').textContent = curlTarget ? `Paste curl into "${byId(curlTarget)?.name||curlTarget}"` : 'New HTTP node from curl';
  $('#crlGo').textContent = curlTarget ? 'Fill this node' : 'Create HTTP node';
  $('#crlText').value=text||'';
  $('#crl').hidden=false;
  renderCurl();
  setTimeout(()=>$('#crlText').focus(),0);
}
function closeCurl(){ $('#crl').hidden=true; curlTarget=null; }
let curlParsed=null, curlRows=[];
function renderCurl(){
  const out=$('#crlPreview'), sec=$('#crlSecrets'), err=$('#crlErr');
  out.textContent=''; sec.textContent=''; err.textContent='';
  curlParsed=null; curlRows=[];
  const t=$('#crlText').value.trim();
  $('#crlGo').disabled=true;
  if(!t){ out.append(h('div',{class:'note'},'Paste a curl command (bash \\ lines, cmd ^ lines or one line). Method, URL, headers and body go into the HTTP node.')); return; }
  let p; try{ p=parseCurl(t); }catch(e){ err.textContent=e.message; return; }
  curlParsed=p; $('#crlGo').disabled=false;
  const env=curEnv();
  curlRows=curlSecrets(p).map(s=>({...s, on:true}));
  if(curlRows.length){
    const envNote = env ? `They are added to environment "${env.name}" (the one this workflow uses).`
      : 'This workflow has no environment yet, so a new environment "Local" is made and picked for it.';
    const onAll=h('input',{type:'checkbox'}); onAll.checked=true;
    onAll.onchange=()=>{ curlRows.forEach(r=>r.on=onAll.checked); renderRows(); };
    sec.append(h('label',{class:'crlChk'},onAll,' Move secrets into environment variables'),
      h('div',{class:'note'},`The node then holds {{$KEY}} instead of the value, so the value is not in its JSON, in the saved workflow or in a Share link. Export JSON still fills in the real value for the backend. ${envNote} Environments stay in this browser.`));
    const list=h('div',{class:'crlRows'}); sec.append(list);
    const renderRows=()=>{
      list.textContent='';
      for(const r of curlRows){
        const cb=h('input',{type:'checkbox'}); cb.checked=r.on; cb.onchange=()=>{ r.on=cb.checked; onAll.checked=curlRows.every(x=>x.on); renderRows(); };
        const key=h('input',{type:'text',value:r.key,spellcheck:'false',disabled:!r.on}); key.oninput=()=>{ r.key=key.value.trim(); key.classList.toggle('invalid',!ENV_KEY_RE.test(r.key)); checkGo(); };
        const shown=r.secret.length>12 ? r.secret.slice(0,4)+'…'+r.secret.slice(-4) : '••••';
        list.append(h('div',{class:'crlRow'},cb,h('span',{class:'crlWhere'},`${r.where==='header'?'Header':'Query'} ${r.name}: ${r.prefix}${shown}`),h('span',{},'→ {{$'),key,h('span',{},'}}')));
      }
    };
    renderRows();
  }
  const mask=v=>{ const m=/^(\S+\s+)?(.+)$/.exec(v); const t=m[2]; return (m[1]||'')+(t.length>12 ? t.slice(0,4)+'…'+t.slice(-4) : '••••'); };      // secrets are never shown whole
  const show=[['method',p.method],['url',p.url],...p.headers.map(x=>['header',`${x.name}: ${CURL_SECRET_HEADER.test(x.name) ? mask(x.value) : x.value.length>60 ? x.value.slice(0,40)+'…'+x.value.slice(-8) : x.value}`])];
  if(p.body) show.push(['body',p.bodyIsJson?'JSON, '+p.body.split('\n').length+' lines':'text (not JSON)']);
  out.append(h('div',{class:'crlGrid'},...show.flatMap(([k,v])=>[h('b',{},k),h('code',{},v)])));
  if(p.notes.length) out.append(h('ul',{class:'crlNotes'},...p.notes.map(n=>h('li',{},n))));
  checkGo();
}
function checkGo(){ $('#crlGo').disabled = !curlParsed || curlRows.some(r=>r.on && !ENV_KEY_RE.test(r.key)); }
/** Puts the chosen secrets into the environment (new one "Local" when the workflow has none); returns the rows with their final keys */
function curlStoreSecrets(rows){
  if(!rows.length) return {rows, env:null, made:false};
  let env=curEnv(), made=false;
  if(!env){
    env={id:envUid(), name:'Local', vars:[], created:Date.now(), updated:Date.now()};
    let n=1; while(envList().some(e=>e.name===env.name)) env.name='Local '+(++n);
    envs.items[env.id]=env; state.envId=env.id; made=true;
  }
  const out=[];
  for(const r of rows){
    let key=r.key, i=1;
    for(;;){ const ex=env.vars.find(v=>v.key.trim()===key); if(!ex || String(ex.value)===r.secret) break; key=`${r.key}_${++i}`; }      // same key with another value → _2
    if(!env.vars.some(v=>v.key.trim()===key)) env.vars.push({key, value:r.secret, enabled:true});
    else env.vars.find(v=>v.key.trim()===key).enabled=true;
    out.push({...r, key});
  }
  envTouch(env);
  return {rows:out, env, made};
}
function curlGo(){
  if(!curlParsed) return;
  const p=curlParsed;
  const {rows, env, made}=curlStoreSecrets(curlRows.filter(r=>r.on));
  const q=curlApplySecrets(p,rows);
  let n=curlTarget && byId(curlTarget);
  if(n && n.type!=='http') n=null;
  if(!n){
    const r=canvas.getBoundingClientRect(), c=toWorld(r.left+r.width/2,r.top+r.height/2), k=state.nodes.length%6;
    n=addNode('http',c.x-NODE_W/2+k*14,c.y-NODE_H/2-60+k*22);
    n.name=curlNodeName(q); els.get(n.id).querySelector('b').textContent=n.name;
  }
  Object.assign(n.meta,{method:q.method, url:q.url, headers:q.headers.map(x=>({name:x.name,value:x.value})), body:q.body});
  const filled=!!curlTarget;
  closeCurl();
  select({kind:'node',id:n.id});      // opens the panel with the new values
  actTag('curl',null,filled?'Filled from curl':'HTTP node from curl');      // js/activity-log.js
  save(); renderEnvPick();
  toast(`✓ ${filled?'Filled':'Created'} "${n.name}" from curl: ${q.method}, ${q.headers.length} header(s)${q.body?', body':''}`
    +(rows.length?`\n${rows.length} secret(s) moved to environment "${env.name}"${made?' (new, picked for this workflow)':''}: ${rows.map(r=>r.key).join(', ')}`:''),'ok');
}

$('#crlText').addEventListener('input',renderCurl);
$('#crlGo').onclick=curlGo; $('#crlCancel').onclick=closeCurl; $('#crlClose').onclick=closeCurl;
$('#crl').addEventListener('pointerdown',e=>{ if(e.target.id==='crl') closeCurl(); });
$('#crl').addEventListener('keydown',e=>{
  if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); closeCurl(); }
  if(e.key==='Enter' && (e.ctrlKey||e.metaKey) && !$('#crlGo').disabled){ e.preventDefault(); curlGo(); }
});
/* Ctrl/Cmd+V on the canvas (no field focused): curl text → this dialog; anything else → the copied nodes (js/canvas.js) */
document.addEventListener('paste',ev=>{
  const t=ev.target, typing=t && (t.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"]'));
  if(typing || !$('#crl').hidden) return;
  if(!['exp','imp','lib','shr','shrIn'].every(id=>!$('#'+id) || $('#'+id).hidden)) return;
  const txt=ev.clipboardData?.getData('text/plain')||'';
  if(!looksLikeCurl(txt)) return;
  ev.preventDefault(); curlPasteTaken();
  openCurl(txt, null);      // a new node every time; "Paste curl…" in an HTTP node panel fills that node
});
$('#btnCurl').onclick=()=>openCurl('',null);

/* ===================== Copy curl: the HTTP node → a bash curl command ===================== */
const shq=v=>"'"+String(v).replace(/'/g,"'\\''")+"'";      // bash single quotes: ' → '\''
/** The node's method, url, headers and body as a bash curl. fill: put the environment's values in place of {{$KEY}}
    (the real secrets). Returns {text, missing:[keys not filled], skipped:[notes]} */
function nodeToCurl(n,fill){
  const m=n.meta, env=curEnv(), missing=new Set(), skipped=[];
  const val=s=>{ if(!fill) return String(s??''); const r=resolveEnv(String(s??''),env); r.missing.forEach(k=>missing.add(k)); return r.value; };
  const lines=[`curl --request ${m.method||'GET'}`, `--url ${shq(val(m.url))}`];
  for(const x of m.headers||[]) if(String(x.name||'').trim()) lines.push(`--header ${shq(x.name.trim()+': '+val(x.value))}`);
  if(m.method!=='GET' && String(m.body||'').trim()) lines.push(`--data ${shq(val(m.body))}`);
  const qb=(m.queryBindings||[]).filter(q=>String(q.key||'').trim());
  if(qb.length) skipped.push(`queryBindings left out (${qb.map(q=>q.key).join(', ')}): they are data paths filled at run time`);
  return {text:lines.join(' \\\n  '), missing:[...missing], skipped};
}
async function copyCurl(n,fill){
  const r=nodeToCurl(n,fill);
  if(!(await copyText(r.text))){ toast('Could not copy to the clipboard','err'); return; }
  const envKeys=envKeysIn(JSON.stringify([n.meta.url,n.meta.headers,n.meta.body]));
  toast('✓ curl copied'+(fill ? (envKeys.size ? ` with the values of "${curEnv()?.name||'no environment'}" filled in — it holds the real secrets, do not share it` : '') : (envKeys.size ? `\n{{$…}} kept as they are (${[...envKeys].join(', ')}), so it is safe to share` : ''))
    +(r.missing.length?`\nNot filled (not in the environment): ${r.missing.join(', ')}`:'')+(r.skipped.length?'\n'+r.skipped.join('\n'):''),'ok');
}
