# Arrange (automatic layout)

The **Arrange** button uses [ELK](https://eclipse.dev/elk/) "layered" through `elkjs` 0.12.2. This is the layered method of Sugiyama: columns from left to right,
then an order inside each column with as few crossings as possible, then heights that keep edges straight.
Arrange also runs when an imported workflow has nodes without a `position`.

## What it does
* **Order of outputs**: each dot of a Switch / Conditional Split is a fixed port for ELK, so branches follow the order of the cases, `default` last. The input dots of a Merge are fixed in the same way.
* **Long edges**: an edge that skips columns gets a lane between the nodes, so it does not run over them.
* **Loop**: the body is arranged on its own first. Loop + body then take part as one box: "completed" runs above the body, nothing else passes through.
  All return paths of one Loop share one line under the body.
* **Edges that go backwards** (a ring outside a Loop) are left out while arranging and drawn as a return path below the nodes, or above when that is nearer.
* **Node size** (docs/node-size.md): each node takes its own height. Every column is as wide as the widest node being arranged (one wide node makes all columns of that Arrange wider); nodes stand at the left of their column.
* **End** nodes stand in the last column. Nodes without any edge go in a row at the bottom.
* The result depends only on nodes and edges, not on where the nodes stood. Pressing Arrange twice changes nothing.
* **Bends made by hand** stay, unless the edge would now cross more edges or nodes than its automatic path; then it goes back to automatic and a message says so.
  Color, width, dashes and shape always stay.

## Arrange a part
What the button arranges depends on what is selected. Its label says which:

| Selected | Label | What is arranged | What keeps its place |
|---|---|---|---|
| Nothing | **Arrange** | The whole workflow, as described above | Start goes to its usual place |
| One node (also while its config panel is open) | **Arrange from here** | That node and every node after it | The selected node |
| An edge | **Arrange from here** | The node the edge goes to and every node after it | That node |
| Several nodes (box, `Shift`+click, `Ctrl`/`Cmd`+`A`) | **Arrange selection (n)** | Only those nodes, with the edges between them | The top left corner of those nodes |
| A group frame | **Arrange group** | The nodes of the group | The top left corner of those nodes |

* **Every node outside the part stays exactly where it is.** To arrange the whole workflow again, press `Esc` (or click the empty canvas), then Arrange.
* "After it" follows the edges forward. It does not follow the way back from a Loop body to its Loop, nor an edge that closes a ring (the same edges that Arrange draws as return paths).
  So a node in a Loop body arranges only the rest of that body; the Loop and what comes after the Loop stay.
* **Loops stay whole.** A part that holds a Loop also holds its whole body. A part that is only nodes of one Loop body is arranged inside that body.
  A part with body nodes and nodes outside that body takes the Loop and its whole body in.
* Inside the part, the rules above apply (case order, lanes, Loop boxes, End last). Nodes of the part with no edge to another node of the part go in a row under it.
* Edges between the part and the rest are drawn as a direct curve (their old lane belonged to the old places). Bends made by hand on edges of the part follow the rule above; other edges are not touched.
* The part may now be bigger than before and lie on top of nodes outside it. Nothing outside is moved to make room: a message names the nodes that now overlap, so they can be moved by hand, or Undo puts everything back.
* **The view stays.** Arranging a part does not zoom or jump to fit the whole workflow (Arrange of the whole workflow still does). The zoom never changes; the canvas only pans when part of the arranged nodes would be outside it, and then by the least needed to bring them in (for a part bigger than the canvas: its left or top edge).
* One Arrange is one undo step. A selected node with nothing after it (an End, for instance): nothing moves and a message says so.
* An imported workflow without positions is always arranged whole.

Code: `arrangeKind`, `arrangeScope`, `downstream`, `syncLayoutBtn` and `planLayout(elk, scope)` in `js/arrange.js`.

## JSON
Only the `position` of the nodes changes. Lanes are not exported (internally `edge.lane`). When a workflow is imported whose nodes stand exactly where Arrange puts them,
its lanes are worked out again; when nodes were moved by hand, long edges are drawn as a direct curve until Arrange is pressed.

## The library
| | |
|---|---|
| File | `vendor/elkjs/elk.bundled.js`, 1.65 MB (about 0.48 MB compressed), unchanged copy from npm |
| License | EPL-2.0 OR GPL-3.0-or-later, `vendor/elkjs/LICENSE.md` |
| Loaded | on first use: pointing at or pressing Arrange, importing nodes without `position`, or importing a workflow with long edges. Opening the app does not load it |
| Offline | works as long as the `vendor` folder is next to `index.html` |
| `vendor` folder missing | the same file is loaded from the jsDelivr CDN, checked by its hash |
| Neither available | nodes are only put into columns, and a message says so |

Code: `js/arrange.js` (`planLayout`, `runElk`, `setLanes`, `lanesFromPositions`), return path in `returnGeom` (`js/geometry.js`). See [modules.md](modules.md).
