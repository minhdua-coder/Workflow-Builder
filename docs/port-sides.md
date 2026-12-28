# Port sides: where the input and output dots sit (display only)

A node's input dot can sit on its **left** (default) or its **top**; its output dot on its **right** (default) or its **bottom**.
This only changes how the workflow is drawn. It has **no effect on the run**: the backend can ignore the key.

## Auto (the default)
Each dot is on **Auto** until it is set by hand. Auto looks at where the connected nodes stand, every time the canvas is drawn
(so it follows while a node is dragged):

* **Input on top** when *every* node with an edge into this node stands clearly above it: at least 24 px between the bottom of
  that node and the top of this one, and more above than beside (measured between the node centres). Otherwise left.
* **Output at the bottom** when *every* node this node has an edge to stands clearly below it (same test). Otherwise right.
* An edge with bends of its own (dragged bends, a dragged stepped route, a moved Loop return path) or with a lane kept by
  **Arrange** keeps the usual side at both of its ends, so its bends stay where they were and its exported `Points` do not change.
* A node whose output goes back to a Loop (the `continue` return path) keeps its output on the right.

When an output is at the bottom, the node's name moves to its right side, so the line does not run through it.

## Setting it by hand
Panel of the node → **General** → **Input dot** (Auto / Left / Top) and **Output dot** (Auto / Right / Bottom).
"Auto (top now)" shows what Auto picks at the moment. Left or Right chosen by hand also stays, even where Auto would move it.

When an edge whose end sits on a side Auto picked (top or bottom) gets its first bend, that side is kept as if it were set by hand,
so the edge does not jump back. Undo takes back both.

## Which nodes
Only a single input dot / a single output dot moves. Start has no input dot, End no output dot. These keep their dots where they are:
Loop (input, `completed`, `body`), the outputs of Switch, Conditional Split and If/Else, and the inputs of Merge.
The panel shows only the choices a node has.

## JSON
Only sides set by hand are exported, on the node, next to `position`:

```json
{ "nodeId": "http-3", "nodeType": "http", "position": { "X": 540, "Y": 640 },
  "portSides": { "input": "top", "output": "bottom" } }
```

| Field | Values |
|---|---|
| `portSides.input` | `left`, `top` |
| `portSides.output` | `right`, `bottom` |

A node on Auto has no `portSides` key, so a workflow where nothing was set exports exactly the same JSON as before. On import,
unknown values are ignored (the side goes back to Auto). Copy / paste and Duplicate keep the sides.

## Edges at a top / bottom dot
* All three shapes work. The curve leaves and enters straight out of the dot; the stepped line leaves the dot, then runs across and
  up / down (bottom → top: across halfway between both nodes).
* Bends are plain points (drag the plus or the line, as on a curved edge); on such an edge the parts of a stepped line cannot be
  dragged one by one, and it has no Arrange lane. A stepped route dragged earlier is kept and comes back when both dots are on their usual
  sides again.
* `Appearance.Points` of such an edge are its bends (canvas coordinates), as for a curved edge.

## Arrange
Arrange still lays the workflow out from left to right and treats every dot as if it were on its usual side. After Arrange,
Auto works on the new places (in a left-to-right layout that is mostly left / right); sides set by hand stay.

## Not done / not tested
* Moving the case dots of Switch / Conditional Split / If/Else or the inputs of Merge.
* Dragging a dot to another side on the canvas (choose it in the panel).
* Tested in headless Chromium only (not on a phone, Firefox or Safari).
