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
* **End** nodes stand in the last column. Nodes without any edge go in a row at the bottom.
* The result depends only on nodes and edges, not on where the nodes stood. Pressing Arrange twice changes nothing.
* **Bends made by hand** stay, unless the edge would now cross more edges or nodes than its automatic path; then it goes back to automatic and a message says so.
  Color, width, dashes and shape always stay.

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
