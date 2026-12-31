/* ===================== Undo / redo =====================
   History of the open workflow: snapshots of everything that save() keeps, except the view (pan / zoom).
   Every save() calls histNote(). The snapshot is taken when the action has ended (end of the same task), so one drag,
   one click, one Arrange or one Reset is one step. While the focus is in a text field, the step stays open and is taken
   when the field loses the focus or something else is clicked, so one stretch of typing is one step.
   Inside a text field, Ctrl+Z is the browser's own text undo (canvas.js leaves it alone).
   Each workflow in the library keeps its own history while the page is open. It is not stored: a reload starts empty.
   Edits in the Agents tab are not in it. Agent nodes follow their agent again after an undo or redo, as on import. */
const HIST_MAX=200;
const histOf=new Map();                 // workflow id -> history of the workflows opened since the page loaded
let hist={undo:[],redo:[],base:null};   // base: snapshot after the last step; null = record nothing (between two workflows)
let histPend=null, histTimer=0, histMute=0;
const snap=()=>JSON.stringify(state,function(k,v){ return this===state && k==='view' ? undefined : v; });
const HIST_TEXT=new Set(['text','number','search','url','email','tel','']);
const histTyping=t=>!!t && t.nodeType===1 && (t.tagName==='TEXTAREA' || t.isContentEditable || (t.tagName==='INPUT' && HIST_TEXT.has((t.getAttribute('type')||'').toLowerCase())));
const histBusy=()=>!!(drag||conn||pan||ed||rz);      // a node, edge or the canvas is being dragged: undo waits until it ends
function histUi(){
  const u=$('#btnUndo'), r=$('#btnRedo'); if(!u) return;
  u.disabled=!(hist.undo.length || histPend!=null || histTimer);
  r.disabled=!hist.redo.length;
}
function histPush(s){
  if(s===hist.base) return;
  if(hist.base!=null && typeof actStep==='function') actStep(hist.base,s);      // the activity log writes the step down (js/activity-log.js)
  if(hist.base!=null){ hist.undo.push(hist.base); if(hist.undo.length>HIST_MAX) hist.undo.shift(); }
  hist.base=s; hist.redo.length=0;
}
/** Called by save(): something in the workflow may have changed */
function histNote(){
  if(histMute || hist.base==null) return;
  if(histTyping(document.activeElement)) histPend=snap();      // keep the stretch of typing open
  else { histFlush(); if(!histTimer) histTimer=setTimeout(histStep,0); }
  histUi();
}
function histStep(){ histTimer=0; histPend=null; histPush(snap()); histUi(); }
function histFlush(){ if(histPend!=null){ const p=histPend; histPend=null; histPush(p); } }
/** Take any open step now: before undo / redo, and before the workflow changes outside the history */
function histSettle(){ if(histTimer){ clearTimeout(histTimer); histStep(); } else { histFlush(); histUi(); } }
function histReset(){ actNext=null; clearTimeout(histTimer); histTimer=0; histPend=null; hist={undo:[],redo:[],base:snap()}; histUi(); }
function histRebase(){ clearTimeout(histTimer); histTimer=0; histPend=null; hist.base=snap(); histUi(); }
function histStash(){ if(lib.currentId && lib.items[lib.currentId]){ histSettle(); histOf.set(lib.currentId,hist); } hist={undo:[],redo:[],base:null}; }
function histLoad(id){ const h0=histOf.get(id); if(h0){ hist=h0; histRebase(); } else histReset(); }
function histRestore(s){
  const sel=selected && selected.kind==='node' ? selected : null, view=state.view;
  histMute++;
  try{
    select(null,'hide');
    const o=JSON.parse(s); o.view=view;          // the view is not part of the history
    mountState(o);
    for(const n of state.nodes) if(n.type==='agent' && n.meta) applyAgentSchema(n.meta);      // Agent nodes keep following the Agents tab
    if(sel && byId(sel.id)){ select(sel,'keep'); renderPanel(true); }
    renderEdges(); save();
  } finally{ histMute--; }
  hist.base=snap(); histUi();
}
function undo(){ histSettle(); if(!hist.undo.length) return; const was=hist.base; hist.redo.push(hist.base); histRestore(hist.undo.pop()); actStep(was,hist.base,'undo'); }
function redo(){ histSettle(); if(!hist.redo.length) return; const was=hist.base; hist.undo.push(hist.base); histRestore(hist.redo.pop()); actStep(was,hist.base,'redo'); }
$('#btnUndo').onclick=undo;
$('#btnRedo').onclick=redo;
document.addEventListener('focusout',ev=>{ if(histPend!=null && histTyping(ev.target)) setTimeout(()=>{ if(!histTyping(document.activeElement)) histFlush(); histUi(); }); });
document.addEventListener('pointerdown',ev=>{ if(histPend!=null && ev.target!==document.activeElement) histFlush(); },true);      // a click elsewhere ends the stretch of typing
