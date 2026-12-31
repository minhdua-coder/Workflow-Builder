/* ===================== Node notes (docs/node-note.md) =====================
 * Each node can carry a free-text note to oneself: what is not finished, what to add, what to check.
 * n.note = the text, only while it is not empty (trimmed). A node with a note shows a yellow 🗒 mark at its top left corner:
 * hover = the note as a tooltip, click = select the node and put the cursor in the Note box of the panel.
 * Top bar 🗒 Notes (count): every note of the workflow in one list; click a row = select and centre the node.
 * In the JSON: "note": "<text>" on the node next to "position" (only when there is a note). The backend ignores it. */
const NOTE_MAX = 4000;
const noteOf = n => (n && typeof n.note==='string') ? n.note : '';
/** Set the note of n ('' or null = none). Returns true when it changed. Updates the mark on the node and the count in the top bar. */
function setNote(n,text){
  const was=noteOf(n), v=String(text??'').slice(0,NOTE_MAX);
  if(v.trim()) n.note=v; else delete n.note;
  applyNote(n); noteCount();
  return was!==noteOf(n);
}
/** The mark on the node: shown while it has a note, with the note as its tooltip. */
function applyNote(n){
  const el=els.get(n.id); if(!el) return;
  let b=el.querySelector('.nnote');
  const t=noteOf(n).trim();
  if(!t){ if(b) b.remove(); el.classList.remove('has-note'); return; }
  if(!b){ b=h('button',{class:'nnote',type:'button','aria-label':'Note'},'🗒'); el.append(b); }
  b.title='Note: '+(t.length>600 ? t.slice(0,600)+'…' : t)+'\n\n(click to edit)';
  el.classList.add('has-note');
}
/** "note" in a node JSON → text, or ''. Note / notes are read too. */
function noteIn(j){
  const v=j && (j.note ?? j.Note ?? j.notes);
  return typeof v==='string' && v.trim() ? v.slice(0,NOTE_MAX) : '';
}
const noteOut = n => noteOf(n).trim() ? noteOf(n) : null;
/** Click on the mark: select the node, open its panel and put the cursor at the end of the note. */
function openNote(id){
  const n=byId(id); if(!n) return;
  picked.clear(); select({kind:'node',id}); renderPanel(true);
  const ta=$('#nodeNote'); if(!ta) return;
  ta.closest('details') && (ta.closest('details').open=true);
  ta.scrollIntoView({block:'nearest'}); ta.focus(); ta.setSelectionRange(ta.value.length,ta.value.length);
}

/* ---------- panel: Note box ---------- */
function noteSection(n){
  const ta=h('textarea',{id:'nodeNote',rows:3,spellcheck:'true',maxlength:NOTE_MAX,
    placeholder:'Note to yourself: what is not finished yet, what to add or check…'});
  ta.value=noteOf(n);
  const fit=()=>{ ta.style.height='auto'; ta.style.height=Math.min(320,Math.max(64,ta.scrollHeight+2))+'px'; };
  ta.addEventListener('input',()=>{ if(setNote(n,ta.value)) commit(); fit(); });
  const clear=h('button',{type:'button',class:'btn sm',title:'Delete the note of this node',onclick:()=>{ ta.value=''; if(setNote(n,'')) commit(); fit(); clear.disabled=true; }},'Clear note');
  ta.addEventListener('input',()=>{ clear.disabled=!ta.value.trim(); });
  clear.disabled=!noteOf(n).trim();
  setTimeout(fit,0);
  const d=sec('Note',[lbl('',ta,'Only for you: shows as a yellow 🗒 on the node (hover to read, click to edit) and in the 🗒 Notes list of the top bar. Exported as "note" on the node; the backend ignores it.'),h('div',{class:'jsonbar'},clear)], true);
  d.classList.add('notesec');
  return d;
}

/* ---------- top bar: 🗒 Notes (count) and the list of every note ---------- */
function noteCount(){
  const b=$('#btnNotes'); if(!b) return;
  const c=state.nodes.filter(n=>noteOf(n).trim()).length;
  b.querySelector('#noteCnt').textContent=c ? String(c) : '';
  b.classList.toggle('has-notes',c>0);
  if(!noteDlg.hidden) noteRender();
}
const noteDlg=h('div',{id:'notes',hidden:''},
  h('div',{class:'shrCard notesCard',role:'dialog','aria-label':'Notes of this workflow'},
    h('div',{class:'shrHead'},h('b',{},'Notes of this workflow'),h('button',{class:'btn',id:'notesClose',title:'Close (Esc)'},'×')),
    h('div',{class:'actTools'},h('input',{id:'notesSearch',type:'search',placeholder:'Search notes…',spellcheck:'false'})),
    h('div',{id:'notesList'}),
    h('div',{class:'shrFoot'},h('span',{id:'notesCount',class:'note'}),h('span',{class:'sp'}),
      h('button',{class:'btn',id:'notesCopy',title:'Copy every note shown as text (node name, nodeId, note)'},'Copy text'))));
document.body.append(noteDlg);
const noteRows=()=>{
  const q=$('#notesSearch').value.trim().toLowerCase();
  return state.nodes.filter(n=>noteOf(n).trim())
    .filter(n=>!q || (n.name+' '+n.id+' '+noteOf(n)).toLowerCase().includes(q))
    .sort((a,b)=>a.x-b.x || a.y-b.y);      // left to right, the way the workflow reads
};
function noteRender(){
  const box=$('#notesList'), all=state.nodes.filter(n=>noteOf(n).trim()).length, list=noteRows();
  box.textContent='';
  $('#notesCount').textContent=`${list.length} of ${all} note${all===1?'':'s'}`;
  if(!list.length){ box.append(h('p',{class:'note',style:'padding:22px;text-align:center'},all ? 'No notes match.' : 'No node has a note yet. Open a node and write in its Note box, at the top of the panel.')); return; }
  for(const n of list){
    const cfg=TYPES[n.type];
    const row=h('div',{class:'noteRow',title:'Show this node and edit its note',onclick:()=>{ closeNotes(); revGoto(n.id); openNote(n.id); }},
      h('div',{class:'noteHead'},h('span',{class:'noteIc'},cfg.label),h('b',{},n.name||cfg.label),h('code',{},n.id)),
      h('div',{class:'noteTxt'},noteOf(n)));
    row.style.setProperty('--c',cfg.color);
    box.append(row);
  }
}
function openNotes(){ histSettle(); noteDlg.hidden=false; noteRender(); $('#notesSearch').focus(); }
function closeNotes(){ noteDlg.hidden=true; }
$('#notesClose').onclick=closeNotes;
$('#notesSearch').addEventListener('input',noteRender);
noteDlg.addEventListener('pointerdown',ev=>{ if(ev.target===noteDlg) closeNotes(); });
noteDlg.addEventListener('keydown',ev=>{ if(ev.key==='Escape'){ ev.stopPropagation(); closeNotes(); } });
$('#notesCopy').onclick=async()=>{
  const t=noteRows().map(n=>`${n.name} (${n.id}): ${noteOf(n).replace(/\s*\n\s*/g,' / ')}`).join('\n');
  if(!t){ toast('No notes to copy','err'); return; }
  if(await copyText(t)) toast('✓ Copied','ok');
};
$('#btnNotes').onclick=openNotes;
