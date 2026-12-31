# Dots of Switch, Conditional Split, If/Else, Fork and Merge (display only)

These nodes have several dots on one side: the outputs of Switch, Conditional Split, If/Else and Fork on the right, the inputs of
Merge on the left. How they are drawn has **no effect on the run or on the exported JSON**.

## Spread along the side
Every dot has a slot, spread evenly along the side of the node: with `k` slots, slot `i` (from the top, counting from 0) sits at
`(i + 1) / (k + 1)` of the node height. One slot sits in the middle. When the node is made taller (docs/node-size.md) the dots move
apart with it; labels next to the dots (`default`, `true` / `false`, the Merge branch names) move with their dot.

The order of the slots does not change: connected dots follow where their target (or, for Merge, source) nodes stand, then dots of cases
or branches without an edge, then the empty dot, `default` last (docs/node-conditional-split.md, docs/node-merge.md).

## No label on the default edge
The edge that leaves from `default` (Switch, Conditional Split) has no label on the line: its dot already says `default`. When the
Switch sits inside a collapsed group (its dot is hidden), the edge out of the block shows `default` again. Other edges keep their
case labels.

## Dots that show only when needed
Two kinds of dot keep their slot but are not drawn until the node is **open for a new link**:

* the **empty dot** (drag from it to add one more case / branch; Merge: one more input),
* the **default output** of Switch and Conditional Split, and the **false** output of If/Else, while nothing is connected to it
  (with its label).

All other dots always show: connected dots, the If/Else **true** dot, dots of cases or Merge branches that exist but have no edge yet.

A node is open for a new link while:

* the mouse is over it,
* it is selected — on a phone or tablet, where there is no hover, **tap the node** and its empty / default dots show; drawing an edge
  from a dot selects its node, so the dot stays while the edge is dragged away,
* the pointer (or finger) of an edge being drawn is over it.

These dots are always the last slots, so showing them **does not move the other dots or the edges**: the shown dots stand where they
were, and the hidden ones fill the slots below them. When nothing is hidden at the bottom, the dots are spread over the whole side; when
the empty / default slots are hidden, the shown dots sit a little higher, leaving room for them. Dropping an edge anywhere on a Merge
still adds a branch, without aiming for the empty dot.

A node with nothing connected yet (a new Switch, Fork or Merge) shows no dots on that side until it is open.

## Height
The default height of the node counts every slot, hidden ones too, so the node does not grow when they show.

## Not tested
Tested in headless Chromium only (not on a real phone, Firefox or Safari).
