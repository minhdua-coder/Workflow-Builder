# Blocked edges and disabled branches (debugging, UI only)

## Block from here (any edge)

**Any edge** can be blocked: select it and press **Block from here** in the edge toolbar. A red and white barrier bar
(like a toll-gate barrier) stands across the edge near its start, and from that point on the flow does not run, for now:
the edge and every node after it that can then no longer be reached from Start are grey and left out of the exported
JSON, by the same rule as a disabled branch (see [What the branch covers](#what-the-branch-covers)). Select the edge
again (click it or the bar) and press **Unblock**, and everything comes back as it was. Undo / Redo take it like any
other change. A blocked edge stays blocked when one of its ends is moved to another node.

The block lives only in the workflow saved in this browser (`blocked: true` on the edge in the saved state, never in the JSON).

- **The node right before the block** keeps its place in the export; it simply has no outgoing edge there any more.
  The flow ends at that node. **Validate** takes that node as an end of the path, so it does not report "not on a
  Start → End path" for it or for the nodes before it, even when the workflow has End nodes. Nothing is added to the
  export for it (no End node is made up).
- A block on an edge **into a Merge** removes that input from the Merge, as a disabled branch does (later inputs move up).
- A block on the **body** edge of a Loop leaves the body out (`bodyNodeIds` empty if nothing else reaches it); a block
  on `completed` leaves out what comes after the Loop.
- A blocked edge whose target is still reached another way (for example one of two edges into a shared End) only drops
  that one edge.

### A block on an edge of a Switch / Conditional Split

On an edge that leaves a case or the `default` output, the block takes that output out of the export exactly as
disabling it does (the case is removed and later cases move up; a blocked `default` loses its edge). While the edge is
blocked, that output's own **⊘ / ▶ button** (in the node's panel, and **Disable branch** in the edge toolbar) is locked
and shows the small barrier, so the two cannot fight; the case's edge label reads "blocked · …". When the edge is
unblocked the button works again and the output is back to what it was before (enabled, or still disabled if it had
been switched off with ⊘).

## Disable a Switch / Conditional Split output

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
| A blocked edge | Removed. On a case / `default` edge of a Switch / Conditional Split: as a disabled case / `default` below. |
| The disabled case | Removed from `metadata.cases`; later cases move up one place, and their edges follow: `SourceHandle` `output-2` becomes `output-1`. Case order (priority) is unchanged. |
| A disabled `default` | Its edge is removed; a Switch then has no `default` edge, a Conditional Split drops the items that match no case, as with an unconnected default. |
| A disabled / blocked output of an If/Else (`true` or `false`) | Its edge and branch are removed. The If/Else keeps its branch, and `routeEdgeKey` / `elseRouteEdgeKey` still hold the `EdgeId` of the edge that was left out ([node-if-else.md](node-if-else.md)). |
| Nodes of the branch | Removed, with every edge into or out of them, their place in a Loop's `bodyNodeIds` and in `Groups`. |
| A Merge reached by the branch | Keeps its other inputs; the input of the branch is removed from `metadata.inputs` and later inputs move up (`TargetHandle` `input-2` → `input-1`). |

## Checks

- **Validate** checks the workflow as it is exported: blocked and disabled parts are not checked and do not count as
  "not on a Start → End path"; the node right before a block counts as an end of the path; the message says how
  many branches are blocked / disabled.
- A node outside the branch that reads `nodes.<nodeId>` of a node inside it gets a Validate message: that node is not
  in the export. Suggestions (`nodes.`, `context.`, `global.`) and the Data scopes panel of nodes outside the branch
  leave the branch out, and a Merge no longer offers `context.<name>` for its input.
- The Export dialog says how many branches are blocked / disabled (blocked edges + disabled outputs) and how many nodes that leaves out.
- The per-node JSON editor of a Switch / Conditional Split still lists every case; Apply keeps disabled cases
  disabled (by position).
