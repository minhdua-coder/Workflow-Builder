# Conditional Split node (`workflow.conditional_split`)

> **New node (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports, suggests and checks it. The backend code was not checked and no workflow was run. The key names below are the builder's proposal; they reuse those of Filter and Switch.

Takes a **list**, checks every item against the conditions of its cases, and sends each item to **one** branch. Every branch receives a list with only its own items.

| | Switch | Filter | Conditional Split |
|---|---|---|---|
| Looks at | one value of the context | each item of a list | each item of a list |
| Outputs | one branch is taken | one output | **several branches can get items in the same run** |
| Next node receives | `previous` (the context it received) + `matchedCase` | the matching items | the items of its own branch + `previous` (the context it received) |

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
> **Changed on 22 Dec 2026 (late evening):** every branch also gets `previous`, the context the node received. anh Đua decided this so that a branch does not need `global` for values from before the split; Switch puts its received context under the same key.

The `context` of the first node of a branch has exactly **three keys**: the two of a [Filter output](data-scopes.md#filter-output-limit-and-firstitem) and `previous`:

| Key | Value |
|---|---|
| name in `outputVariable` | the items of this branch, **always a list**: one item gives a list of one |
| `firstItem` | the first item of this branch, unchanged |
| `previous` | the context this node received, **unchanged** and the same in every branch (the full input list included) |

A branch runs only when it has items, so the list is never empty and `firstItem` always holds an item: `context.firstItem.id` needs no check for `null`, unlike after a Filter.

A value from before the split, such as a policy number, is read as `context.previous.policyNumber`. `outputVariable` must not be `previous` (Validate reports it). `previous` is the same key as in the [Switch output](data-scopes.md#switch-output-previous-and-matchedcase).

### Example
Context the node above receives:

```json
{
  "policyNumber": "P01",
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
  "firstItem": { "id": "D1", "type": "id", "score": 0.95, "status": "ok" },
  "previous": { "policyNumber": "P01", "documents": [ "… all four, unchanged …" ] }
}
```

`output-1` ("Needs review") receives one item, still as a list:

```json
{
  "items": [ { "id": "D2", "type": "claim", "score": 0.40, "status": "ok" } ],
  "firstItem": { "id": "D2", "type": "claim", "score": 0.40, "status": "ok" },
  "previous": { "policyNumber": "P01", "documents": [ "… all four, unchanged …" ] }
}
```

`default` receives the rest:

```json
{
  "items": [ { "id": "D3", "type": "claim", "score": 0.90, "status": "ok" } ],
  "firstItem": { "id": "D3", "type": "claim", "score": 0.90, "status": "ok" },
  "previous": { "policyNumber": "P01", "documents": [ "… all four, unchanged …" ] }
}
```

(`"… all four, unchanged …"` stands for the full `documents` list above; the backend writes the real values.)

If D3 were not in the list, `default` would have no items: its nodes would not run, and the two other branches would run as above.

Older workflows need no change: they could not read anything from before the split except through `global`, and that still works.

### What follows from skipping (settled 22 Dec 2026)
* **Empty input list**, or all items in outputs without an edge: no branch runs. The node still succeeds and the run ends normally, not as failed and not waiting.
* **`globalOutputs` of a skipped branch do not exist.** A node outside that branch that reads them reads a missing path.
* **A skipped branch never arrives** at a node where branches come together, so nothing may wait for it.
* The skipped nodes should be shown as skipped in the run record, not as failed.

## What the backend has to do
1. Register `workflow.conditional_split` and read the metadata above.
2. Divide the list by the rules above, in one pass.
3. **Give every branch its own context**: `{ <outputVariable>, firstItem, previous }`, with `previous` = the received context, unchanged. One shared "current context" is not enough: the branches hold different data in the same run.
4. **Follow several outgoing edges in one run.** A Switch picks one edge; here every connected output that has items has to run to its end before the run is complete.
5. **Skip a branch without items**, and let the run finish when every branch that has items is done, also when that is none.
6. Record the result per output (for example the number of items per case) so that a run can be checked afterwards.

## Open points for the backend
None of these is settled. The proposals are the builder side's suggestions.

| Case | To decide | Proposal |
|---|---|---|
| order of the branches | one after another or in parallel | one after another, in the order of the cases, `default` last; parallel can come later without a change to the JSON |
| branches **come together again** in one node | settled for the [Merge node](node-merge.md): it waits for every branch that runs and keeps their results apart by name. Open for any other node | use a Merge, or let every branch end in its own End node; HTTP, Tool and Set Variable are described with one incoming edge today |
| one branch fails | stop the whole run or finish the other branches | stop the run, as for any other failed node |
| two branches export the same `globalOutputs` name | which value wins | reject it, or the last branch in the order above; Validate does not check this |
| the node is inside a **Loop body** | when an iteration is complete, and what goes into `results[]` | wait for all branches of the iteration; the shape of the result is not proposed |
| `collectionPath` does not exist, is `null` or is not a list | fail or treat as an empty list | fail, as proposed for Filter |
| a condition reads a field that the item does not have | fail, or the condition is not met | the same as in Filter; do not fail the run because of one item |
| a case has no conditions | matches everything or nothing | reject it. Validate reports it, but the export still contains the case with `"conditions": []` |

## In the builder
* The node shows one dot per case, one empty dot for a new case, and the fixed orange `default` dot at the bottom.
* **Order of the dots on the node follows the targets, not the cases.** Connected dots are placed top to bottom in the order their target nodes stand (highest target first), so the edges do not cross; moving a target node above another swaps the two dots at once. This is only where the dots are drawn: case `i` stays `output-i`, `cases[]` keeps its order, and the order in which cases are checked (first match wins) does not change. Dots of cases without an edge and the empty dot come after the connected ones, in case order; `default` stays last. Undo takes the swap back with the node move. Use **↑ / ↓** in the panel to change the check order.
* A case is added with **+ Add case** or by dragging from the empty dot to a node. **↑ / ↓** change the order in which cases are checked; the edge moves with its case, so `output-i` changes.
* The label is shown on the edge; without a label the conditions are shown, without the alias.
* Renaming `itemAlias` rewrites the condition paths of the node.
* Suggestions after the node: `context.items` and `context.firstItem`, with the fields of an item (`context.firstItem.id`) when the item type of the input list is known, and the fields the node received under `context.previous.`.
* Validate reports: no case at all, a case without a condition, a condition without a value, a `path` that does not start with the alias, an `itemAlias` that cannot be used, an empty `collectionPath` or `outputVariable`, an `outputVariable` named `firstItem` or `previous`, and a `context.x` after the node that is not one of its three keys (the message names `context.previous.x` instead). Outputs without an edge are not reported.
