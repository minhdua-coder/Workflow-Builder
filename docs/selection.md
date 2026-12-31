# Selecting several nodes, and panning

Builder behaviour only: nothing here changes the exported JSON.

## Select with a box (like draw.io)

| Do | Result |
|---|---|
| Drag on the empty canvas (left mouse button or pen) | A light-blue box follows the pointer. When you let go, every node **fully inside** the box is selected. What was selected before is let go. |
| Hold `Alt` while dragging | The box turns dashed and also selects nodes it only **touches**. |
| Hold `Shift` (or `Ctrl` / `Cmd`) while dragging | The nodes in the box are **added** to what is already selected. |
| Click the empty canvas | Lets go of the selection (as before). `Esc` does too. |
| `Shift`+click a node | Adds or removes that one node. `Ctrl` / `Cmd`+`A` selects every node. |

* An edge whose two ends are both selected is shown with a glow. It is copied, duplicated and deleted with its
  nodes. Edges are not selected on their own by the box.
* A group frame is not selected by the box, but its nodes are when they are inside it. Dragging inside a frame
  still moves the frame (docs/groups.md); start the box outside frames, or hold `Shift`.
* Starting a drag on a node, a dot, an edge, an edge label or a handle does what it did before (move the node,
  connect, select or bend the edge, …). The box starts only on empty canvas.

## What works on the selection

| Do | How | Undo |
|---|---|---|
| Move | Drag any selected node: all of them move | one step |
| Nudge | Arrow keys: 1 px, `Shift`+arrow: 10 px (docs/align.md) | one step per run of presses |
| Delete | `Delete` / `Backspace`. Their edges go too. `Start` is kept | one step |
| Copy, cut, paste | `Ctrl`/`Cmd`+`C`, `X`, `V` | paste and cut: one step each |
| Duplicate | `Ctrl`/`Cmd`+`D` (with one node selected it duplicates that node as before) | one step |
| Group | `Ctrl`/`Cmd`+`G` or the **Group** button | one step |
| Arrange only these nodes | the **Arrange selection** button (docs/arrange.md); the rest does not move | one step |
| Align, space evenly | the **Align ▾** button next to Arrange, or `Alt`+`Shift`+`L` / `C` / `R` / `T` / `M` / `B` / `H` / `V` (docs/align.md) | one step |

Copy and paste:

* The copy is kept in the page (not the system clipboard) until the page is closed or reloaded, so it can be
  pasted into another workflow of the library too. Each paste is placed 40 px further down and right.
* Copied: the nodes with their whole config, and the edges between them (style, bends, labels). Edges to nodes
  that were not copied are left out. `Start` is never copied (there is only one).
* The copies get new `nodeId`s (`http-3`, …) and names with " (copy)". Inside the copies:
  - a reference `nodes.<nodeId>.…` to another copied node points at its copy; a reference to a node that was not
    copied stays as it is;
  - a Loop keeps the body nodes that were copied with it;
  - a Merge keeps the branches (and their names) whose edge was copied, in their order;
  - a Switch / Conditional Split keeps all its cases; cases whose target was not copied have no edge yet.
* The pasted nodes are selected, so they can be dragged into place at once.

## Panning

Because a left drag on the empty canvas now draws a box, the canvas pans with:

* `Space` held + drag (left button), anywhere on the canvas, also over nodes;
* the middle mouse button, or the right mouse button, dragged anywhere on the canvas (there is no browser
  menu on right-click on the canvas);
* the mouse wheel still zooms, as before.

Panning keeps the selection and is not an undo step.

Touch (phone, tablet): one finger on the empty canvas pans as before. Press and hold about half a second
without moving, then drag: that draws the selection box instead (the phone may give a short buzz).

## Not tested

Tested in headless Chromium only (mouse, keyboard and simulated touch events). Not tested on a real phone or
tablet, a Mac trackpad, Firefox or Safari. On Windows, letting go of `Alt` after an `Alt`+drag may move the
focus to the browser menu, as it does in other web apps.

## Where copies go

* `Ctrl`/`Cmd`+`D` (one node, several picked nodes or a group): right next to the original, 40 px right and down.
* `Ctrl`/`Cmd`+`V`: at the mouse pointer: the middle of the copied nodes (one node: the node itself) lands under the pointer, and their layout is kept. The pointer is read from every move over the canvas, also without a click.
  Pasting again without moving the mouse steps 40 px each time. With no pointer over the canvas (touch, keyboard only) they go
  to the middle of the view. A copied group (`Ctrl`/`Cmd`+`C` with its frame selected) is pasted as a new group.
