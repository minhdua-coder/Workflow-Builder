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

* The path passes through every point. For the path back to a Loop (`TargetHandle: "continue"`) only the first point's `Y` counts: the height of the horizontal run.
* On import, unknown or invalid values are ignored. Points are skipped when nodes have no `position`, because the nodes are then arranged automatically.
* In the builder a point is tied to both ends of the edge, so a bend follows when nodes are moved or arranged. **Reset path** puts the automatic path back.
* Moving an end of an edge to another node follows the same rules as drawing a new edge. The style is kept; the bends are dropped.
