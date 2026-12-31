# Align and distribute (like draw.io / Figma)

Builder behaviour only: only the `position` of nodes changes. The exported JSON has the same shape.

## Where

The **Align ▾** button at the bottom right of the canvas, next to **Arrange**. It is enabled when 2 or more items are
selected and shows how many (`Align (4) ▾`). It opens a menu above it; the menu stays open, so several actions can be
used one after another. A click outside it or `Esc` closes it (`Esc` with the menu open keeps the selection).

| Action | Shortcut | What it does |
|---|---|---|
| Align left | `Alt`+`Shift`+`L` | left edges on the leftmost left edge |
| Align center | `Alt`+`Shift`+`C` | centres on one vertical line, the middle of the selection |
| Align right | `Alt`+`Shift`+`R` | right edges on the rightmost right edge |
| Align top | `Alt`+`Shift`+`T` | top edges on the highest top edge |
| Align middle | `Alt`+`Shift`+`M` | centres on one horizontal line, the middle of the selection |
| Align bottom | `Alt`+`Shift`+`B` | bottom edges on the lowest bottom edge |
| Distribute horizontally | `Alt`+`Shift`+`H` | equal gaps from left to right (3 or more items) |
| Distribute vertically | `Alt`+`Shift`+`V` | equal gaps from top to bottom (3 or more items) |

On a Mac the shortcuts are `⌥⇧` + the letter. They use the key's position (`event.code`), so they work with any
keyboard layout. They do nothing while typing in a field, or in the Agents / Environments tabs.

## What is moved

* **Selection**: the picked nodes (box, `Shift`+click, `Ctrl`/`Cmd`+`A`, docs/selection.md). With fewer than 2 picked
  and a group frame selected, the nodes of that group.
* **Reference**: the box around everything selected (as draw.io). Nothing is chosen as a fixed "key" node.
* **Size**: each node's own box (docs/node-size.md), so nodes of different sizes line up on the edge or centre asked for.
  The name under a node is not part of the box.
* **Collapsed group**: one block (the size of a node, at the top left corner of its nodes). It moves whole, its nodes keep
  their places inside it.
* **Open group**: its nodes move one by one, the frame follows them (it is worked out from its nodes).
* **Distribute**: items are ordered by their centre; the first and the last stay, the ones between get equal gaps, so it
  works with items of different sizes (Figma's "equal spacing", not draw.io's equal centres). When they do not fit
  between the first and the last (the gaps would be negative), they are put 40 px apart horizontally or 60 px vertically
  (room for the name) from the first one, and the last one moves; a message says so.
* Edges are redrawn as when nodes are dragged by hand (bends and lanes go with their nodes). Arrange is not run.

## Messages, Undo, log

* Each action is **one Undo step** and one entry in the activity log (type `align`, e.g. "Align left (4 selected)").
* A message says how many moved. When items now lie on top of each other and did not before (for example Align top on
  nodes of one column), it warns and suggests Distribute or Undo. Nothing else is moved to make room.
* Already in place: a message, no Undo step.

Code: `js/align.js`.

## Arrow keys

With nodes selected, the arrow keys move them, like draw.io / Figma:

| Key | Moves |
|---|---|
| `←` `→` `↑` `↓` | 1 px |
| `Shift` + arrow | 10 px |

* What moves: the picked nodes, or the one selected node, or a selected group (frame or collapsed block) with all its
  nodes. A collapsed group whose block is picked moves whole. An edge selected: nothing moves.
* A run of presses (held key or presses less than 0.7 s apart) is **one Undo step** and one activity log entry
  ("Moved with the arrow keys", type `node.move`). Any other key (`Ctrl`+`Z`, `Delete`, …) or a click ends the run first,
  so `Ctrl`+`Z` right after undoes just those moves. Selecting other nodes starts a new step.
* Not while typing in a field (the arrows move the text cursor there), on the panel grip, in the Align menu, in a dialog,
  or in the Agents / Environments tabs. `Ctrl` / `Cmd` / `Alt` + arrow are left to the browser.
* The page does not scroll; the view does not follow the nodes.

Code: `nudgeIds`, `nudgeBy`, `nudgeFlush` in `js/align.js`.

## Not tested

Tested in jsdom only (positions, Undo, shortcuts, arrow keys, collapsed / open groups, the menu's enabled items). Not tested in a
real browser: the look of the menu, its place above the button, touch, Firefox, Safari.
