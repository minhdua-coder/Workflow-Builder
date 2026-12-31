# Conditional Split node (`workflow.conditional_split`)

> **New node (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports, suggests and checks it. The backend code was not checked and no workflow was run. The key names below are the builder's proposal; they reuse those of Filter and Switch.

Takes a **list**, checks every item against the conditions of its cases, and sends each item to **one** branch. Every branch receives a list with only its own items.

| | Switch | Filter | Conditional Split |
|---|---|---|---|
| Looks at | one value of the context | each item of a list | each item of a list |
| Outputs | one branch is taken | one output | **several branches can get items in the same run** |
| Next node receives | the same context + `matchedCase` | the matching items | the items of its own branch |

## Rules
1. Go through the items in list order. For each item, check the cases **from top to bottom** (index 0 first).
2. The item goes to the **first case whose conditions match**. Later cases are not checked for it, so an item never appears in two branches.
3. An item that matches **no case** goes to the `default` output.
4. The order of the items inside a branch is the order of the input list.
5. A branch that gets **no items is skipped**: none of its nodes runs. This is no error. It holds for `default` too.
6. Items of an output **without an edge** go nowhere. This is allowed and is no error: leaving `default` unconnected means "ignore the rest".

## JSON

```json
{
  "nodeId": "conditional-split-1",
  "nodeCode": "workflow.conditional_split",
  "nodeType": "conditional_split",
  "displayName": "Split documents",
  "metadata": {
    "collectionPath": "context.documents",
    "itemAlias": "item",
    "cases": [
      {
        "label": "Valid ID",
        "matchMode": "all",
        "conditions": [
          { "path": "item.type", "operator": "equals", "value": "id" },
          { "path": "item.score", "operator": "greaterThanOrEqual", "value": 0.7 }
        ]
      },
      {
        "label": "Needs review",
        "matchMode": "any",
        "conditions": [
          { "path": "item.score", "operator": "lessThan", "value": 0.7 },
          { "path": "item.status", "operator": "isEmpty" }
        ]
      }
    ],
    "outputVariable": "items"
  },
  "position": { "X": 400, "Y": 240 }
}
```

| Key | Meaning |
|---|---|
| `collectionPath` | path of the input list, as in Filter and Loop |
| `itemAlias` | name of the current item in the conditions, as in Filter (default `item`): `item.status` |
| `cases[]` | the branches, in the order they are checked. `cases[i]` belongs to the edge with `SourceHandle: "output-i"` |
| `cases[].label` | text for people (shown on the edge); may be empty. Do not use it to find the branch |
| `cases[].matchMode` | `all` = every condition (AND), `any` = at least one (OR), as in Filter |
| `cases[].conditions[]` | `{ path, operator, value }`, exactly the conditions of a Filter |
| `outputVariable` | key that holds the list in every branch, `default` included (default `items`) |

Edges use the same handles as a Switch:

```json
"edges": [
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "agent-1", "SourceHandle": "output-0" },
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "agent-2", "SourceHandle": "output-1" },
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "http-1",  "SourceHandle": "default" }
]
```

(`EdgeId`, `EdgeType`, `TargetHandle` left out here.) An output has at most one edge, and two outputs of the same node cannot lead to the same target node, except a [Merge](node-merge.md).

### Conditions
> **Changed on 22 Dec 2026 (evening).** The first version of this page had paths relative to the element (`status`). Now a path **starts with `itemAlias`**.

`path` starts with the alias: `item.status`, `item.address.city`, or `item` alone for the item itself (lists of plain values). With `"itemAlias": "doc"` it is `doc.status`. A field that is really called `item` is `item.item`. A path that does not start with the alias is the older form and is read from the item (`status` = `item.status`). The exact rule is in [Condition paths](data-scopes.md#condition-paths-and-itemalias-filter-and-conditional-split).

| `operator` | `value` in the JSON |
|---|---|
| `equals`, `notEquals`, `greaterThan`, `greaterThanOrEqual`, `lessThan`, `lessThanOrEqual` | string, number or boolean |
| `contains`, `notContains`, `startsWith`, `endsWith`, `matches` | string (`matches`: a regular expression) |
| `in`, `notIn` | array of strings, numbers or booleans |
| `isEmpty`, `isNotEmpty`, `exists`, `notExists` | no `value` key |

Use the same evaluation code as the Filter node, so that a condition means the same in both.

## Output
The `context` of the first node of a branch has exactly **two keys**, the same shape as a [Filter output](data-scopes.md#filter-output-limit-and-firstitem):

| Key | Value |
|---|---|
| name in `outputVariable` | the items of this branch, **always a list**: one item gives a list of one |
| `firstItem` | the first item of this branch, unchanged |

A branch runs only when it has items, so the list is never empty and `firstItem` always holds an item: `context.firstItem.id` needs no check for `null`, unlike after a Filter.

The context that the node received is **not** passed on (unlike Switch). A value that the branches need, such as a policy number, has to be in `global` before the split (Start input or `globalOutputs`), or is read from the node that holds it: `nodes.<nodeId>.policyNumber` ([node-references.md](node-references.md)).

### Example
Context the node above receives:

```json
{
  "documents": [
    { "id": "D1", "type": "id",    "score": 0.95, "status": "ok" },
    { "id": "D2", "type": "claim", "score": 0.40, "status": "ok" },
    { "id": "D3", "type": "claim", "score": 0.90, "status": "ok" },
    { "id": "D4", "type": "id",    "score": 0.88, "status": "" }
  ]
}
```

`output-0` ("Valid ID") receives D1 and D4. D4 also has an empty `status`, but the first matching case wins:

```json
{
  "items": [
    { "id": "D1", "type": "id", "score": 0.95, "status": "ok" },
    { "id": "D4", "type": "id", "score": 0.88, "status": "" }
  ],
  "firstItem": { "id": "D1", "type": "id", "score": 0.95, "status": "ok" }
}
```

`output-1` ("Needs review") receives one item, still as a list:

```json
{
  "items": [ { "id": "D2", "type": "claim", "score": 0.40, "status": "ok" } ],
  "firstItem": { "id": "D2", "type": "claim", "score": 0.40, "status": "ok" }
}
```

`default` receives the rest:

```json
{
  "items": [ { "id": "D3", "type": "claim", "score": 0.90, "status": "ok" } ],
  "firstItem": { "id": "D3", "type": "claim", "score": 0.90, "status": "ok" }
}
```

If D3 were not in the list, `default` would have no items: its nodes would not run, and the two other branches would run as above.

### What follows from skipping (settled 22 Dec 2026)
* **Empty input list**, or all items in outputs without an edge: no branch runs. The node still succeeds and the run ends normally, not as failed and not waiting.
* **`globalOutputs` of a skipped branch do not exist.** A node outside that branch that reads them reads a missing path.
* **A skipped branch never arrives** at a node where branches come together, so nothing may wait for it.
* The skipped nodes should be shown as skipped in the run record, not as failed.

### Order of the branches (settled 25 Dec 2026)
The branches run **one after another, not in parallel**:
1. In the order of the cases: `output-0` first, then `output-1`, and so on; `default` last. This is the order of `cases[]`, not the order in which the dots are drawn on the node.
2. A branch runs to its end before the next one starts. Its end is an End node, or the Merge where it meets other branches: the Merge waits and starts only after the last branch has arrived ([node-merge.md](node-merge.md)).
3. Only a branch without items is skipped (rule 5 above); the next branch with items follows.

Running branches in parallel can come later without a change to the JSON.

## What the backend has to do
1. Register `workflow.conditional_split` and read the metadata above.
2. Divide the list by the rules above, in one pass.
3. **Give every branch its own context.** One shared "current context" is not enough: the branches hold different data in the same run.
4. **Follow several outgoing edges in one run.** A Switch picks one edge; here every connected output that has items has to run to its end before the run is complete, one branch after another in [this order](#order-of-the-branches-settled-25-dec-2026).
5. **Skip a branch without items**, and let the run finish when every branch that has items is done, also when that is none.
6. Record the result per output (for example the number of items per case) so that a run can be checked afterwards.

## Open points for the backend
None of these is settled. The proposals are the builder side's suggestions.

| Case | To decide | Proposal |
|---|---|---|
| branches **come together again** in one node | settled for the [Merge node](node-merge.md): it waits for every branch that runs and keeps their results apart by name. Open for any other node | use a Merge, or let every branch end in its own End node; HTTP, Tool and Set Variable are described with one incoming edge today |
| one branch fails | stop the whole run or finish the other branches | stop the run, as for any other failed node |
| two branches export the same `globalOutputs` name | which value wins | reject it, or the branch that runs last ([order of the branches](#order-of-the-branches-settled-25-dec-2026)); Validate warns since 31 Dec 2026 ([global-outputs.md](global-outputs.md)). The Split node itself has no `globalOutputs` |
| the node is inside a **Loop body** | when an iteration is complete, and what goes into `results[]` | wait for all branches of the iteration; the shape of the result is not proposed |
| `collectionPath` does not exist, is `null` or is not a list | fail or treat as an empty list | fail, as proposed for Filter |
| a condition reads a field that the item does not have | fail, or the condition is not met | the same as in Filter; do not fail the run because of one item |
| a case has no conditions | matches everything or nothing | reject it. Validate reports it, but the export still contains the case with `"conditions": []` |

## In the builder
* The node shows one dot per case, one empty dot for a new case, and the fixed orange `default` dot at the bottom. The empty dot, and `default` while it has no edge, show only while the mouse is over the node or it is selected (docs/port-dots.md); the dots are spread evenly along the side.
* **Order of the dots on the node follows the targets, not the cases.** Connected dots are placed top to bottom in the order their target nodes stand (highest target first), so the edges do not cross; moving a target node above another swaps the two dots at once. This is only where the dots are drawn: case `i` stays `output-i`, `cases[]` keeps its order, and the order in which cases are checked (first match wins) does not change. Dots of cases without an edge and the empty dot come after the connected ones, in case order; `default` stays last. Undo takes the swap back with the node move. Use **↑ / ↓** in the panel to change the check order.
* A case is added with **+ Add case** or by dragging from the empty dot to a node. **↑ / ↓** change the order in which cases are checked; the edge moves with its case, so `output-i` changes.
* The label is shown on the edge; without a label the conditions are shown, without the alias.
* Renaming `itemAlias` rewrites the condition paths of the node.
* Suggestions after the node: `context.items` and `context.firstItem`, with the fields of an item (`context.firstItem.id`) when the item type of the input list is known.
* Validate reports: no case at all, a case without a condition, a condition without a value, a `path` that does not start with the alias, an `itemAlias` that cannot be used, an empty `collectionPath` or `outputVariable`, an `outputVariable` named `firstItem`, and a `context.x` after the node that is not one of its two keys. Outputs without an edge are not reported.
