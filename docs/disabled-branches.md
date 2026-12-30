# Blocked edges: Block from here (debugging, UI only)

> Until 29 Dec 2026 there was also **Disable branch** (⊘) for an output of a Switch / Conditional Split / If/Else.
> It did the same thing as a block on that output's edge, so it was removed. A workflow saved with a disabled branch
> (`case.off: true` / `metadata.defaultOff: true` in the browser's saved state) is turned into blocks when it is opened:
> every edge that leaves the disabled output gets `blocked: true` and the old flag is dropped. The export stays the same.
> One small difference: a disabled case that had **no edge** at all used to be left out of the export; with nothing to
> block, it is now exported like any other unconnected case (Validate reports it as not connected).
> The exported JSON never held either flag, so nothing changes for the backend.

## Block from here (any edge)

**Any edge** can be blocked: select it and press **Block from here** in the edge panel (section Debugging). A red and
white barrier bar (like a toll-gate barrier) stands across the edge near its start, and from that point on the flow does
not run, for now: the edge and every node after it that can then no longer be reached from Start are grey and left out
of the exported JSON (see [What the block covers](#what-the-block-covers)). Select the edge again (click it or the bar)
and press **Unblock**, and everything comes back as it was. Undo / Redo take it like any other change. A blocked edge
stays blocked when one of its ends is moved to another node.

The block lives only in the workflow saved in this browser (`blocked: true` on the edge in the saved state, never in the JSON).

- **The node right before the block** keeps its place in the export; it simply has no outgoing edge there any more.
  The flow ends at that node. **Validate** takes that node as an end of the path, so it does not report "not on a
  Start → End path" for it or for the nodes before it, even when the workflow has End nodes. Nothing is added to the
  export for it (no End node is made up).
- A block on an edge **into a Merge** removes that input from the Merge (later inputs move up).
- A block on the **body** edge of a Loop leaves the body out (`bodyNodeIds` empty if nothing else reaches it); a block
  on `completed` leaves out what comes after the Loop.
- A blocked edge whose target is still reached another way (for example one of two edges into a shared End) only drops
  that one edge.

### A block on an output of a Switch / Conditional Split / If/Else

On an edge that leaves a case or the `default` output, the block takes that whole output out of the export: the case
is removed from `metadata.cases` and later cases move up; a blocked `default` loses its edge. The case's dot and its
edge label read "blocked · …", and the case row in the node's panel is greyed with a **blocked** tag.

Shortcut: in the node's panel every connected output (each case, `default`, and `true` / `false` of an If/Else) has a
small barrier button. It blocks or unblocks the edge of that output, exactly like Block from here on the edge. An output
with no edge has no button (there is nothing to block).

## What the block covers

A block cuts off every node downstream of the blocked edge that no longer runs once all blocked edges are taken away,
that is, every node that can then no longer be reached from Start. It stops where paths join again: a node that a path
without a block also reaches (a Merge, a shared End, the Loop around the Switch) stays in the workflow.

On the canvas the cut-off part is grey: its nodes are faded, its edges grey and dashed. Case labels of other Switch /
Conditional Split nodes inside it and the name of a Merge input fed by it are grey too. Nodes there can still be
opened and edited.

## What the export leaves out

| Part | In the exported JSON |
|---|---|
| A blocked edge | Removed. |
| A blocked case (its edge is blocked) | Removed from `metadata.cases`; later cases move up one place, and their edges follow: `SourceHandle` `output-2` becomes `output-1`. Case order (priority) is unchanged. |
| A blocked `default` | Its edge is removed; a Switch then has no `default` edge, a Conditional Split drops the items that match no case, as with an unconnected default. |
| A blocked output of an If/Else (`true` or `false`) | Its edge and branch are removed. The If/Else keeps its branch, and `routeEdgeKey` / `elseRouteEdgeKey` still hold the `EdgeId` of the edge that was left out ([node-if-else.md](node-if-else.md)). |
| Nodes after the block | Removed, with every edge into or out of them, their place in a Loop's `bodyNodeIds` and in `Groups`. |
| A Merge reached by the block | Keeps its other inputs; the blocked input is removed from `metadata.inputs` and later inputs move up (`TargetHandle` `input-2` → `input-1`). A Merge input with no edge at all is left out the same way, block or not ([node-merge.md](node-merge.md#blocked-or-unconnected-inputs-are-not-exported-30-dec-2026)). |

## Checks

- **Validate** checks the workflow as it is exported: blocked parts are not checked and do not count as
  "not on a Start → End path"; the node right before a block counts as an end of the path; the message says how
  many edges are blocked.
- A node outside the cut-off part that reads `nodes.<nodeId>` of a node inside it gets a Validate message: that node is
  not in the export. Suggestions (`nodes.`, `context.`, `global.`) and the Data scopes panel of nodes outside it leave
  it out, and a Merge no longer offers `context.<name>` for a blocked input. A node that still reads such an input (`context.<name>` after the Merge, or `nodes.<mergeId>.<name>`) gets a Validate message too; the same holds for a Merge input with no edge.
- The Export dialog says how many edges are blocked and how many nodes that leaves out.
- The per-node JSON editor of a Switch / Conditional Split still lists every case, blocked ones too.
