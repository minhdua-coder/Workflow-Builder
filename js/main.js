/* ===================== Startup ===================== */
function boot(){
  try{ const raw=JSON.parse(localStorage.getItem(LIB_KEY)); if(raw && raw.items) lib={currentId:raw.currentId, items:raw.items}; }catch(e){}
  Object.values(lib.items).forEach(it=>upgradeState(it.state));
  if(Object.keys(lib.items).length){
    if(!lib.items[lib.currentId]) lib.currentId=byRecent()[0].id;
    const s=curItem().state;
    if(validState(s)) mountState(s); else reset();
  } else {
    // first run with the library: migrate the old workflow (if any) into "Workflow 1"
    let legacy=null; try{ legacy=JSON.parse(localStorage.getItem(STORE)); }catch(e){}
    const id=uid(), now=Date.now();
    lib.items[id]={id,name:'Workflow 1',created:now,updated:now,state:null}; lib.currentId=id;
    if(validState(legacy)){ upgradeState(legacy); mountState(legacy); save(); } else reset();
  }
  setNameInput(); updateStat();
  loadAgents(); renderAgentsUI();
  histReset();
}
boot();
actInit();      // the activity log starts from the Agents / Environments tabs as they are now (js/activity-log.js)
checkShareLink();      // a #wf= share link opens the "Open shared workflow" dialog (js/share.js)
window.__wf = {state:()=>state, lib:()=>lib, hist:()=>({undo:hist.undo.length, redo:hist.redo.length, open:histPend!=null||!!histTimer, dirty:snap()!==hist.base}), undo, redo, addNode, canConnect, importWorkflow, buildDefinition, nodeToJson, select, newWorkflow, openWorkflow, deleteWorkflow, agents:()=>agents, normalizeAgent, agentToJson, importAgents, setTab, genGuid, convertAgentSchema, envs:()=>envs, importEnvs, resolveEnv, envIssues, exportText, act:()=>actStore, actStep, actTag, actLine, actReviewText, actMaskStr, openAct}; // handy for debugging
