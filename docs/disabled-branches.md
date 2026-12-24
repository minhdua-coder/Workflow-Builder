# Disabled branches (debugging, UI only)

An output of a **Switch** or a **Conditional Split** can be switched off while debugging: a case, or the fixed
`default` output. Use the ⊘ button on the case in the node's panel, or select the edge that leaves that output and
press **Disable branch** in the edge toolbar. The same buttons switch it on again. Undo / Redo take the switch like
any other change.

Nothing new reaches the backend. A disabled branch exists only in the workflow saved in this browser
(`case.off: true`, `metadata.defaultOff: true` in the saved state, never in the JSON). The exported JSON is the
workflow **as if the branch had never been made**. With nothing disabled, the export is exactly what it was before.

## What the branch covers

The branch of an output is every node downstream of its edge that no longer runs once all disabled outputs are taken
away, that is, every node that can then no longer be reached from Start. It stops where paths join again: a node that
an enabled path also reaches (a Merge, a shared End, the Loop around the Switch) stays in the workflow.

On the canvas the branch is grey: its nodes are faded, its edges grey and dashed, the case's dot and edge label
read "off". Case labels of other Switch / Conditional Split nodes inside the branch, the name of a Merge input fed
by the branch, and a disabled `default` label are grey too. Nodes of the branch can still be opened and edited.

## What the export leaves out

| Part | In the exported JSON |
|---|---|
| The disabled case | Removed from `metadata.cases`; later cases move up one place, and their edges follow: `SourceHandle` `output-2` becomes `output-1`. Case order (priority) is unchanged. |
| A disabled `default` | Its edge is removed; a Switch then has no `default` edge, a Conditional Split drops the items that match no case, as with an unconnected default. |
| Nodes of the branch | Removed, with every edge into or out of them, their place in a Loop's `bodyNodeIds` and in `Groups`. |
| A Merge reached by the branch | Keeps its other inputs; the input of the branch is removed from `metadata.inputs` and later inputs move up (`TargetHandle` `input-2` → `input-1`). |

## Checks

- **Validate** checks the workflow as it is exported: disabled branches are not checked and do not count as
  "not on a Start → End path"; the message says how many were skipped.
- A node outside the branch that reads `nodes.<nodeId>` of a node inside it gets a Validate message: that node is not
  in the export. Suggestions (`nodes.`, `context.`, `global.`) and the Data scopes panel of nodes outside the branch
  leave the branch out, and a Merge no longer offers `context.<name>` for its input.
- The Export dialog says how many outputs are disabled and how many nodes that leaves out.
- The per-node JSON editor of a Switch / Conditional Split still lists every case; Apply keeps disabled cases
  disabled (by position).
