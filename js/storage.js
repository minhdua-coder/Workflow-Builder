/* ===================== Saving the workflow library ===================== */
/* library: {currentId, items:{id:{id,name,created,updated,state}}} — stored in the browser's localStorage */
let lib = {currentId:null, items:{}};
let lastSaved = 0, persistFailed = false;

function persist(){
  try{ localStorage.setItem(LIB_KEY, JSON.stringify(lib)); lastSaved=Date.now(); persistFailed=false; }
  catch(e){ if(!persistFailed){ persistFailed=true; toast('Could not save to the browser (storage is blocked or full).\nUse "Export JSON" to keep a copy.','err'); } }
}
function updateStat(){
  const t = lastSaved ? ' · saved '+new Date(lastSaved).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'}) : '';
  $('#stat').textContent = `${state.nodes.length} nodes · ${state.edges.length} edges${t}`;
  if(typeof noteCount==='function') noteCount();      // 🗒 Notes (count) in the top bar (js/node-note.js)
}
/** Auto-save the open workflow. viewOnly=true: only pan/zoom changed, so "last edited" is not updated. */
function save(viewOnly){
  if(!viewOnly) followContext();      // a node put in between: context references of the node after it keep their data (js/ctx-follow.js)
  const it=lib.items[lib.currentId];
  if(it){ it.state=state; if(!viewOnly) it.updated=Date.now(); }
  persist(); updateStat(); histNote();
}
