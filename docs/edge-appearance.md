# Edge `Appearance` (optional, display only)

How an edge is drawn on the canvas. It has **no effect on the run**: the backend can ignore the key.
Not checked: whether the backend accepts an unknown key on an edge, and whether it keeps the key when it stores the workflow.

An edge that was never adjusted is exported exactly as before, without this key. `EdgeType` does not change.

```json
{
  "EdgeId": "edge-http-1-agent-1",
  "EdgeType": "balanced",
  "SourceNodeId": "http-1",
  "TargetNodeId": "agent-1",
  "SourceHandle": null,
  "TargetHandle": null,
  "Appearance": {
    "Shape": "step",
    "Line": "dashed",
    "Color": "#2563eb",
    "Width": 4,
    "Points": [ { "X": 420, "Y": 310 } ]
  }
}
```

Every field is optional; only what differs from the default is written.

| Field | Values | Default |
|---|---|---|
| `Shape` | `curved`, `straight`, `step` | `curved`; `step` for the path from a loop body back to its Loop (`straight` is not used there) |
| `Line` | `dashed` | solid |
| `Color` | `#rrggbb` | gray line with red dashes |
| `Width` | 1 – 8 (the toolbar offers 1.2 and 4) | 2.2 |
| `Points` | canvas coordinates `{X, Y}`, like a node's `position`, in order from source to target | automatic path |

* The path passes through every point. For the path back to a Loop (`TargetHandle: "continue"`) a single point gives the height of the horizontal run (its `Y`); a stepped one may also list all its corners.
* Stepped edges whose parts were dragged export every corner, in order: first a corner at the source's height, then alternately down / up and across, last a corner at the target's height. On import such a list is read back as draggable parts. Any other list of points still opens and draws as before.
* On import, unknown or invalid values are ignored. Points are skipped when nodes have no `position`, because the nodes are then arranged automatically.
* In the builder a point is tied to both ends of the edge, so a bend follows when nodes are moved. **Arrange** puts an edge back to automatic only when its bends would cross other edges or nodes (docs/arrange.md). **Reset path** puts the automatic path back.
* Moving an end of an edge to another node follows the same rules as drawing a new edge. The style is kept; the bends are dropped.

## Moving an edge in the builder
* **Ends**: both ends of an edge have a big green handle. They show when the mouse is over the edge, and stay while the edge is selected. Over a handle the pointer becomes a plus (`crosshair`). Drag a handle to another node, or to a dot of a Switch, Conditional Split or Merge, to move that end; no need to select the edge first. On a short edge the handles move in so both still show; an edge shorter than about 22 px on screen has none (zoom in). On touch screens they show once the edge is selected (tap it first).
* **Curved**: drag the plus in the middle of a part, or the line itself, to add a bend; drag a bend to move it, double-click it to remove it.
* **Stepped, straight**: hovering a part shows a two-way arrow in the direction it can move; dragging moves that whole part. A part that ends at a node leaves a short piece at the node. Dragging a part back in line with its neighbour removes the corners. On touch screens each part of the selected edge has a small arrow grip instead.
