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
    "Points": [ { "X": 420, "Y": 310 } ],
    "Label": { "Position": 0.62, "OffsetX": 0, "OffsetY": -24, "Rotation": -30 }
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
| `Label` | where the case label of a Switch / Conditional Split edge sits: `Position` 0 – 1 = how far along the path (0 = at the source, 1 = at the target); `OffsetX`, `OffsetY` = px from that point on the path, each left out when 0, at most 240 px from the path together | 0.4 along the path (a long edge: just after its start), on the line, upright |
| `Label.Rotation` | how far the case label is turned, in whole degrees, clockwise as on screen, -179 – 180; left out when 0. May stand alone (`"Label": { "Rotation": 90 }`) when the label was turned but not moved | 0 (upright) |

* The path passes through every point. For the path back to a Loop (`TargetHandle: "continue"`) a single point gives the height of the horizontal run (its `Y`); a stepped one may also list all its corners.
* Stepped edges whose parts were dragged export every corner, in order: first a corner at the source's height, then alternately down / up and across, last a corner at the target's height. On import such a list is read back as draggable parts. Any other list of points still opens and draws as before.
* On import, unknown or invalid values are ignored. Points are skipped when nodes have no `position`, because the nodes are then arranged automatically.
* In the builder a point is tied to both ends of the edge, so a bend follows when nodes are moved. **Arrange** puts an edge back to automatic only when its bends would cross other edges or nodes (docs/arrange.md). **Reset path** puts the automatic path back.
* Moving an end of an edge to another node follows the same rules as drawing a new edge. The style is kept; the bends and the label position are dropped (kept when only the output dot of the same two nodes changes).
* `Label` is a share of the path, not a fixed point, so the label follows when nodes move, a bend is moved, the shape changes or **Arrange** runs; the offset stays the same. On import an invalid `Label` position (Position not a number from 0 to 1) is ignored and the label goes back to its usual place; `Rotation` is read on its own: a number is rounded and brought into -179 – 180 (for example -190 → 170), anything else is ignored. The turn stays the same when the edge changes direction (it is not tied to the line). Edges without a case label (Loop, plain edges) have no `Label`.

## Edge panel in the builder
Clicking an edge opens the right-hand panel, the same panel as a node (js/panel-edge.js), laid out like draw.io's Format panel with folding sections:
**Connection** (From / To node, a click opens that node; the case output with **Edit case**; EdgeId), **Line** (Shape, Pattern, Width 1 – 8 with Thin / Normal / Thick, Color: the presets or any `#rrggbb`), **Label** (only for an edge with a case label: Reset label), **Path** (Reset path), **Debugging** (Block from here, Disable branch) and **Delete edge**. These write exactly the `Appearance` fields above; nothing new goes in the JSON. The floating edge toolbar is no longer shown.
The panel's width can be changed by dragging its left edge (mouse, pen or touch); double-click the edge to put it back to 360 px. The width is kept in the browser only.

## Moving an edge in the builder
* **Ends**: when an edge is selected (click it), each end shows a green handle with a white x, like draw.io, centred exactly where the edge meets the node's dot. Nothing shows on hover. Over a handle the pointer becomes a plus (`crosshair`). Drag a handle to another node, or to a dot of a Switch, Conditional Split or Merge, to move that end. Display only: the JSON does not change.
* **Curved**: drag the plus in the middle of a part, or the line itself, to add a bend; drag a bend to move it, double-click it to remove it.
* **Stepped, straight**: hovering a part shows a two-way arrow in the direction it can move; dragging moves that whole part. A part that ends at a node leaves a short piece at the node. Dragging a part back in line with its neighbour removes the corners. On touch screens each part of the selected edge has a small arrow grip instead.
* **Case label** (Switch / Conditional Split): drag the label to move it along the edge or off it, like draw.io. Close to the line (under 8 screen px) it snaps onto the line. Dragging selects the edge. A click without dragging still opens the Switch panel at that case. To put the label back: **Reset label** in the edge toolbar (shown only when the label was moved), or double-click the label. Works with touch (drag with a finger). On the selected edge no plus is drawn on top of the label, so it can always be grabbed.
* **Turning the case label** (like draw.io): when the edge is selected, a round-arrow handle sits just above its label (above in the label's own turned frame, so it moves round with it). Drag it round the label to turn the label in steps of 15°; hold Shift for any whole degree. Double-click the handle to stand the label upright again. **Reset label** and double-clicking the label put back both its place and its turn. Undo / Redo, copy / paste and duplicate keep the turn. Touch: drag the handle with a finger (no Shift, so 15° steps only).
* An edge whose end sits on the top or bottom of its node (docs/port-sides.md) is drawn from that dot; its bends are plain points there.
