# Undo and redo

Buttons ↶ (Undo) and ↷ (Redo) in the top bar, left of Workflows, and the keys:

| Keys | Does |
|---|---|
| `Ctrl+Z` (`Cmd+Z` on Mac) | Undo |
| `Ctrl+Shift+Z` or `Ctrl+Y` (`Cmd+Shift+Z`) | Redo |

The code is in `js/history.js`. The exported JSON is not changed by any of this.

## What is one step

Every change that the app saves is undoable: adding, moving, duplicating and deleting nodes, connecting and
disconnecting, moving / deleting / pasting / duplicating several selected nodes (docs/selection.md), edge shape, line, width, colour, bends and moved ends, groups (make, rename, colour, move,
ungroup), Arrange, Reset, and every edit in the node
panel (name, nodeId, cases, conditions, schemas, the per-node JSON editor's Apply, …).

- One drag (a node, a bend, an edge end) is one step, however long it takes.
- One click on a button (Arrange, Duplicate, Add case, Reset, …) is one step.
- Typing in a text field of the panel is one step for the whole stretch: the step is taken when the field loses
  the focus or when something else is clicked. A pause while typing does not split it.
- Each new edit after an undo clears Redo, as in other editors.
- Up to 200 steps are kept.

## What is not a step

- Pan, zoom, Fit and the Motion switch. They are view settings: an undo leaves the view where it is.
- Edits in the Agents tab (agents have their own storage). When an agent's OutputSchema changes, the Agent nodes
  that point at it follow it as before, and that is not an undo step either. After an undo or redo, Agent nodes
  again follow the agent as it is in the Agents tab, as they do on import.
- Renaming, creating, duplicating or deleting a workflow in the Workflows dialog.
- Import JSON opens the import as a new workflow, so its history starts there. The workflow that was open is
  not changed.

## Text fields

Inside a text field, `Ctrl+Z` is the browser's own text undo for that field (letter by letter), as people expect
when typing. Leave the field (Esc, Tab or a click elsewhere) and `Ctrl+Z` undoes the whole edit. The Undo button
always undoes the whole edit.

## Where the history lives

Each workflow keeps its own history while the page is open: switching to another workflow and back keeps it.
The history is not stored. After a reload the workflow is as it was last saved, and Undo starts empty.

## Activity log

Each step is also written to the activity log (📝 Log, docs/activity-log.md) with what it changed, and so are Undo and Redo themselves.
