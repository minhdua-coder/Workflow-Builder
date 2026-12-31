# Node notes

Every node can carry a note to yourself: what is not finished yet, what still has to be added or checked. The note is for the
person building the workflow only. The backend ignores it.

## Writing a note
* **Panel → Note** (the first section of the node panel): type in the yellow box. Empty (or only spaces) = no note.
  **Clear note** deletes it. Up to 4000 characters.
* Typing is one Undo step after a short pause, like any text field (docs/undo.md).
* The activity log writes it as `node.note` (before / after, `(none)` when there was no note), with the label
  `Note on "<node>"`, `Edited the note of "<node>"` or `Deleted the note of "<node>"` (docs/activity-log.md).

## Seeing notes
* **On the canvas**: a node with a note has a yellow 🗒 mark at its top left corner. Hover it to read the note (tooltip);
  click it to select the node, open the panel and put the cursor at the end of the note.
* **Top bar → 🗒 Notes** (the number of nodes with a note): every note of the open workflow in one list, ordered left to right
  as the workflow reads. Search filters by node name, nodeId and note text. Click a row: the node is selected, centred and
  opened at its note. **Copy text** copies the list as `name (nodeId): note`, one line per node.

## Where notes go
* Duplicate (Ctrl+D), Copy / Paste, the share link (docs/share-link.md), the workflow library and Undo / Redo keep the note.
* Export JSON: `"note"` on the node, next to `position` (and `portSides` / `size`), only when the node has a note:

```json
{ "nodeId": "agent-2", "nodeType": "agent", "position": { "X": 364, "Y": 228 },
  "note": "Chưa xong: còn thiếu outputSchema cho mục 7" }
```

* Import JSON reads `note` (also `Note` or `notes`, when it is text). The per-node JSON editor and AI edit: `"note": null` or
  `""` deletes the note; a node JSON without `note` keeps the note the node has. AI edit is told to keep the note as it is unless
  the prompt asks to change it.
* Publish / Save draft to the backend send the same JSON as Export, so the note goes along. **The backend must ignore `note`**
  (display only, like `position`, `portSides` and `size`); it has no effect on how the workflow runs.
* AI Review gets the workflow JSON with the notes in it, so it can see what you marked as unfinished.
