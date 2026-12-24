# Groups (optional, display only)

A group is a named frame around some nodes on the canvas, so a big workflow is easier to read. It has **no effect
on the run**: the backend can ignore the key. Like edge `Appearance` (docs/edge-appearance.md), it only tells the
builder how to draw the workflow.

Not checked: whether the backend accepts an unknown top-level key in `workflowDefinition`, and whether it keeps the
key when it stores the workflow. If it drops the key, the workflow still runs the same; only the frames are lost.

## In the JSON

One optional key, `Groups`, next to `nodes` and `edges`. It is left out when the workflow has no group, so a
workflow without groups is exported exactly as before.

```json
{
  "workflowDefinition": {
    "version": "2.0",
    "viewport": { "x": 0, "y": 0, "zoom": 1 },
    "nodes": [ … ],
    "edges": [ … ],
    "Groups": [
      { "GroupId": "group-1", "Name": "Gọi API", "NodeIds": ["http-1", "agent-1"], "Color": "#2563eb" }
    ]
  }
}
```

| Field | Values | Notes |
|---|---|---|
| `GroupId` | text, unique in the workflow | the builder makes `group-1`, `group-2`, … |
| `Name` | text, up to 80 characters | shown at the top of the frame |
| `NodeIds` | `nodeId`s of nodes in this workflow | the builder writes them in the order of `nodes` |
| `Color` | `#rrggbb` | optional; left out for the default gray |

* A node is in **one group at most**. Groups are not nested.
* The frame has no stored size or position: the builder draws it around its nodes (with room for their names), so it
  always fits them. Moving a node moves its edge of the frame.
* On import, anything unknown or invalid is ignored: a `Groups` that is not an array, entries that are not objects,
  `NodeIds` that name no node, a node listed again (it stays in the first group that lists it), a `Color` that is not
  `#rrggbb`. A group left with no node is dropped. An empty `Name` becomes `Group N`; a repeated `GroupId` gets `-2`.
  Lower-case keys (`groupId`, `name`, `nodeIds`, `color`) are read too.
* When a `nodeId` is renamed in the node panel, the groups follow the new id. A deleted node leaves its group.

## In the builder

| Do | How |
|---|---|
| Select several nodes | Drag a box on the empty canvas (every node fully inside is picked; `Alt`: every node it touches; `Shift`: add), or `Shift`+click (or `Ctrl`/`Cmd`+click) each node. `Ctrl`/`Cmd`+`A` picks every node. `Esc` or a click on the empty canvas lets go. See docs/selection.md. |
| Make a group | **Group** button (bottom right, shows how many nodes) or `Ctrl`/`Cmd`+`G`. The selected node counts too, so one node can be a group. The name field opens at once: type, then `Enter` (`Esc` keeps `Group N`). |
| Move a group | Drag the frame (its title or any empty part inside it). Every node in it moves, and so do the bends of the edges between them. |
| Move one node | Drag the node as before. The frame grows or shrinks around it. |
| Move several nodes | Drag one of the picked nodes: all picked nodes move together. |
| Rename | Double-click the name, or ✎ in the title of the frame. |
| Colour | The dot in the title cycles through gray, red, blue, green, orange and purple. |
| Remove the frame | **Ungroup** in the title, the **Ungroup** button (bottom right, while a frame is selected), `Ctrl`/`Cmd`+`Shift`+`G`, or `Delete` with the frame selected. Only the frame goes; the nodes stay where they are. |
| Take a node out | Select it and press `Ctrl`/`Cmd`+`Shift`+`G`. Grouping nodes that are already in a group moves them to the new group. |
| Delete several nodes | Pick them, then `Delete` (one undo step). `Start` is kept. |

* Every one of these is one undo step (`Ctrl`+`Z`): make, rename, colour, move, ungroup. Making a group and then
  typing its name are two steps.
* **Arrange** places the nodes as before and does not look at groups; the frames then fit their nodes at the new
  places. Nodes of one group can end up far apart, and a frame can then cover nodes of another group.
* **Fit** keeps the frames in view.
* Touch: a frame can be dragged with a finger. Press and hold on the empty canvas, then drag, to draw a selection box (docs/selection.md).
