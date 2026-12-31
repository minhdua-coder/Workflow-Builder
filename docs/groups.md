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
| `Size` | `{ "Width": n, "Height": n }` (px) | optional; the frame made bigger by hand (see "Size"). Left out when the frame just fits its nodes |
| `Collapsed` | `true` | optional; the group is shown as one block (see "Collapse"). Left out when the group is open |

* A node is in **one group at most**. Groups are not nested.
* The frame has no stored size or position: the builder draws it around its nodes (with room for their names), so it
  always fits them. The group's name and its node count are written under the frame, like a node's name; the frame itself
  has only the ▾ button (the rest is in the group panel). Moving a node moves its edge of the frame.
* On import, anything unknown or invalid is ignored: a `Groups` that is not an array, entries that are not objects,
  `NodeIds` that name no node, a node listed again (it stays in the first group that lists it), a `Color` that is not
  `#rrggbb`. A group left with no node is dropped. An empty `Name` becomes `Group N`; a repeated `GroupId` gets `-2`.
  Lower-case keys (`groupId`, `name`, `nodeIds`, `color`, `collapsed`, `size` with `width` / `height`) are read too. A `Size` that is not two positive numbers is ignored. `Collapsed` counts only when it is `true`.
* When a `nodeId` is renamed in the node panel, the groups follow the new id. A deleted node leaves its group.

## In the builder

| Do | How |
|---|---|
| Select several nodes | Drag a box on the empty canvas (every node fully inside is picked; `Alt`: every node it touches; `Shift`: add), or `Shift`+click (or `Ctrl`/`Cmd`+click) each node. `Ctrl`/`Cmd`+`A` picks every node. `Esc` or a click on the empty canvas lets go. See docs/selection.md. |
| Make a group | **Group** button (bottom right, shows how many nodes) or `Ctrl`/`Cmd`+`G`. The selected node counts too, so one node can be a group. The name field opens at once: type, then `Enter` (`Esc` keeps `Group N`). |
| Move a group | Drag the frame (its title or any empty part inside it). Every node in it moves, and so do the bends of the edges between them. |
| Move one node | Drag the node as before. The frame grows or shrinks around it. |
| Move several nodes | Drag one of the picked nodes: all picked nodes move together. |
| Rename | Double-click the name under the frame, or Name in the group panel (click the frame). |
| Colour | Color in the group panel (gray, red, blue, green, orange, purple). |
| Collapse / expand | **▾** at the top right of the frame (on hover or when selected) collapses the group into one block; **▸** on the block, or a double-click on the block, opens it again. See "Collapse" below. |
| Duplicate | Select the group (click its frame or its collapsed block), then `Ctrl`/`Cmd`+`D`, or **Duplicate** in the group panel. The copy has the group's nodes (new nodeIds, names + " (copy)", config, notes, sizes), the edges between them and the group's settings (name + " (copy)", colour, size, collapsed). Edges into or out of the group are not copied. References between its nodes (`nodes.<nodeId>`), Loop bodies and Merge branches point at the copies. The copy goes 40 px right and down of the group (like a duplicated node) and is selected. Start is not copied. One Undo step. |
| Copy / paste | With the group selected, `Ctrl`/`Cmd`+`C` copies it the same way (`Ctrl`/`Cmd`+`X` cuts it); `Ctrl`/`Cmd`+`V` pastes it as a new group with its nodes centred on the mouse pointer. |
| Remove the frame | **Ungroup** in the group panel, the **Ungroup** button (bottom right, while a frame is selected), `Ctrl`/`Cmd`+`Shift`+`G`, or `Delete` with the frame selected. Only the frame goes; the nodes stay where they are. |
| Take a node out | Select it and press `Ctrl`/`Cmd`+`Shift`+`G`. Grouping nodes that are already in a group moves them to the new group. |
| Delete several nodes | Pick them, then `Delete` (one undo step). `Start` is kept. |

* Every one of these is one undo step (`Ctrl`+`Z`): make, rename, colour, move, collapse, expand, ungroup. Making a group and then
  typing its name are two steps.
* **Arrange** places the nodes as before and does not look at groups; the frames then fit their nodes at the new
  places. Nodes of one group can end up far apart, and a frame can then cover nodes of another group.
* **Fit** keeps the frames in view.
* Touch: a frame can be dragged with a finger. Press and hold on the empty canvas, then drag, to draw a selection box (docs/selection.md).

## Collapse

A group can be shown as **one block, like a node**, so a big workflow is easier to read. It is a view thing only:
the nodes keep their places, their config and their edges, and `nodes` / `edges` in the exported JSON are exactly the
same as when the group is open. The only change in the JSON is `"Collapsed": true` on that group in `Groups`, so a
collapsed group stays collapsed after Save, reload, Import / Export and in a share link. The backend can ignore it.

| What | How it works |
|---|---|
| Collapse | **▾** at the top right of the frame (shows on hover or when the frame is selected), or View: Collapsed in the group panel. |
| Expand | **▸** on the block, or double-click the block, or **View: Expanded** in the group panel. |
| Group panel | A click (no drag) on the block, or on the frame of an open group, opens the panel on the right, like a node's: **General** (Name, Color, View Expanded / Collapsed, GroupId), **Nodes (N)** (each node with its icon, name and nodeId, 🗒 when it has a note, its run mark; click = open that node (a collapsed group expands), Take out), **Actions** (Arrange group while open, Fit view) and **Ungroup**. |
| The block | Drawn like a node: 64 × 64 px with a group icon in the group's colour, the name under it (with "Group · N nodes" below), a badge with the number of nodes at the bottom right, a 🗒 mark at the top left when one of its nodes has a note, and a dot on the left / right where edges come in / go out. It sits at the top left corner of the group's nodes (the smallest x and y among them), so it stays where the group was. While a run is shown, a line above it counts how its nodes ran (✓ finished, ✕ failed, ● running, ■ did not finish, ↷ skipped) and its border turns red when one failed, green when they finished. Hover = the names of its nodes; ▸ at its top right (on hover) expands it. |
| Its nodes | Hidden. Edges between two nodes of the group are not drawn. |
| Edges into / out of the group | Drawn to the left side / from the right side of the block. Case labels (Switch, Conditional Split, If/Else, Fork) stay on them. They can be selected (edge panel, Block from here, Delete), but not bent or dragged: their bends are kept and come back when the group opens. Dropping a new edge on the block does nothing (a message says to expand the group first). |
| Move | Drag the block: every node of the group moves with it. |
| Select a hidden node from elsewhere | Notes list, AI Review, Validate or anything else that selects a node opens its group first (one undo step). |
| Selection box | A node of a collapsed group is picked with its block: the box has to cover the block (with `Alt`: touch it). |
| Fit | Fits the block, not the hidden nodes. |
| Arrange | A collapsed group is one node of the block's size: Arrange places the block, then moves its nodes by as much as the block moved, so they keep their places relative to each other. Opening the group later can then cover nodes next to it: open it and Arrange again to give its nodes room. A collapsed group that is selected is not arranged on its own (the button then arranges the whole workflow). |
| Making room | The open frame is bigger than the block, so opening a group pushes away what it would cover, in one Undo step with the opening: first the group moves right / down past a node left of / above it that its frame would cover; then, if the frame would cover something right of the block, everything right of the block moves right by as much (like inserting a column, so the flow keeps its order); then what is still under the frame moves down, with what is below it in the same columns. Other groups move as a whole. Nothing moves when nothing is covered. The nodes it moved are kept with the group in the browser (`spread`, saved with the workflow in this browser, not in the exported JSON or a share link); collapsing the group again puts each of them back, unless it was moved since. The same happens when a node of a collapsed group is selected from elsewhere. |
| Ungroup | Removes the frame; the nodes show again. |

Not tested: a real browser (only jsdom), phone / touch, Firefox, Safari.

## Size

An open frame can be made bigger by hand, to leave room or line frames up.

| What | How it works |
|---|---|
| Resize | Drag the right edge (wider), the bottom edge (taller) or the grip at the bottom right corner (both) of the frame. The grips show on hover or when the frame is selected. Snaps to 8 px, up to 4000 px. One Undo step per drag. |
| Panel | Group panel → General → **Size**: width × height in px, and **Fit nodes**. |
| Back to fit | Double-click a grip, or **Fit nodes** in the panel. |
| Smallest size | The frame never gets smaller than its nodes need. It starts at the top left of its nodes as before and grows right and down; when a node is moved out past the size, the frame still grows to fit it. |
| In the JSON | `"Size": {"Width": 464, "Height": 224}` on the group in `Groups`, only when it was made bigger. `nodes` and `edges` do not change. Share link, Import, Save and Undo keep it. |
| Arrange | Places the nodes as before; the frame keeps its size from the new top left of its nodes. |
| Collapse | The block is node-sized whatever the frame size; opening the group again makes room for the frame at its set size. |
