# Node size

Every node starts at its default size: 64 × 64 px, or taller when a Switch / Conditional Split / If/Else / Fork / Merge needs
room for its dots. A node can be made bigger. The size is for the picture only: the backend ignores it.

## Changing it
* **Drag the grip** at the bottom right corner of the node (it shows on hover and while the node is selected). A small label next
  to the pointer shows width × height.
* **Several picked nodes** (selection box, Shift+click, Ctrl+A): dragging the grip of one of them gives them all the same size.
* **Double-click the grip**: back to the default size (the picked nodes too, when the grip belongs to one of them).
* **Panel → General → Size**: width and height as numbers, and **Default size**. On a phone this is the easiest way.
* Sizes snap to steps of 8 px. Smallest: the default size of the node. Largest: 480 × 480.
* The icon grows with the smaller side (40 px up to 96 px), and the name under the node gets wider with the node.
* The dots follow: input / output on the middle of the sides (or the middle of the top / bottom, docs/port-sides.md), the dots of
  Switch, Split, If/Else, Fork and Merge spread evenly along the new height (docs/port-dots.md), the Loop `body` dot 18 px above the bottom.
* One drag, one field change or one double-click is one Undo step. The activity log writes it as `node.resize` (before / after,
  `default` or `W×H`).
* Duplicate, Copy / Paste, the share link, Export / Import and the per-node JSON editor keep the size.

## JSON
Only a size changed by hand is exported, on the node, next to `position`:

```json
{ "nodeId": "agent-2", "nodeType": "agent", "position": { "X": 364, "Y": 228 },
  "size": { "Width": 200, "Height": 96 } }
```

| Field | Value |
|---|---|
| `size.Width` | px, 64–480 |
| `size.Height` | px, the node's default height–480 |

A node at its default size has no `size` key, so a workflow where nothing was resized exports exactly the same JSON as before.
On import `width` / `height` (lower case) are read too; a value below the default or above 480 is brought back into that range;
anything else is ignored (default size). In the per-node JSON editor (and AI edit), `"size": null` gives the default size; a node JSON without `size` keeps the size the node has.

## Arrange
Arrange uses the real sizes (docs/arrange.md): rows are as tall as each node needs, and every column is as wide as the widest node
being arranged, with the nodes standing at the left of their column. A workflow with no node made wider is arranged exactly as
before.
