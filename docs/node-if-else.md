# If/Else node (`if/else`)

> **Added 28 Dec 2026.** The shape comes from the backend's own definition (`IfElseRouterExecutor.cs`, `WorkflowIfElseNodeConfiguration.cs`; sample from `ExportWorkflowMermaidTests.cs:32`). The points the backend had not settled were **decided on the builder side on 28 Dec 2026** (anh Đua: the backend follows the builder's proposal). They are marked **(standard)** and listed again under [What the backend has to change](#what-the-backend-has-to-change). No workflow with this node was run against the backend yet.

The node checks its conditions on the data it receives, then sends that data, **unchanged**, to the `true` or the `false` output. It does not change business data; the backend only adds routing metadata of its own.

| | If/Else | Switch | Conditional Split |
|---|---|---|---|
| Looks at | conditions on any path | one value at `expressionPath` | each item of a list |
| Outputs | exactly two: `true`, `false` | one per case + `default` | one per case + `default` |
| Next node receives | the same context, unchanged | the same context + `matchedCase` | the items of its branch |

## Behaviour
1. The conditions are combined with **AND** (default) or **OR**.
2. With **no condition**, or when the input cannot be processed (`IsProcessable = false`), the node takes the `false` output.
3. The edges leaving the node keep the `true` and the `false` path apart: one edge per output.
4. When a branch leads to a **Merge** and is not taken, the Merge gets a "not taken" signal for it. In the builder's Merge this is the branch that did not run: `context.<branch name>` is `null` ([node-merge.md](node-merge.md)).
5. **Only `branches[0]` is evaluated.** Later branches are ignored and the resolver logs a warning (`WorkflowContractResolver.cs:1365-1420`), so the node is really two-way. The builder edits exactly one branch.

## JSON

```json
{
  "nodeId": "if-1",
  "nodeCode": "workflow.if/else",
  "nodeType": "if/else",
  "displayName": "Route",
  "metadata": {
    "branches": [
      {
        "branchName": "High",
        "logicOperator": "AND",
        "routeEdgeKey": "edge-if-1-agent-1",
        "conditions": [
          { "property": "global.threshold", "operator": "GreaterThan", "value": "5" }
        ]
      }
    ],
    "elseRouteEdgeKey": "edge-if-1-end-1"
  },
  "position": { "X": 400, "Y": 240 }
}
```

`metadata` has exactly the keys of the backend sample, in the same order. `nodeCode` and `position` are written as for every other node of the builder.

| Key | Meaning |
|---|---|
| `branches` | required, not empty, branch names unique. The builder writes one branch; branches after the first that came with imported JSON are kept and written again after it (Validate warns, the backend ignores them) |
| `branches[0].branchName` | required. A new node starts with `True` |
| `branches[0].logicOperator` | `"AND"` or `"Or"`. **(standard)** The backend compares it **without case**: `or` / `Or` / `OR` = OR, anything else = AND. The builder writes `"Or"`, which the current backend already reads as OR |
| `branches[0].routeEdgeKey` | required. **(standard)** The **`EdgeId` of the edge on the `true` output** |
| `branches[0].conditions[]` | `{ property, operator, value }`. Empty rows of the panel are not written |
| `conditions[].property` | path of the value to test, see [Paths in property](#paths-in-property) |
| `conditions[].operator` | see [Operators](#operators) |
| `conditions[].value` | always written as **text**, as in the backend sample (`"5"`). Left out for `IsEmpty` / `IsNotEmpty` |
| `elseRouteEdgeKey` | required. **(standard)** The **`EdgeId` of the edge on the `false` output** |

### Edges

```json
"edges": [
  { "EdgeId": "edge-if-1-agent-1", "SourceNodeId": "if-1", "TargetNodeId": "agent-1", "SourceHandle": "true" },
  { "EdgeId": "edge-if-1-end-1",   "SourceNodeId": "if-1", "TargetNodeId": "end-1",   "SourceHandle": "false" }
]
```

(`EdgeType`, `TargetHandle` left out here.) **(standard)** `SourceHandle` is `"true"` or `"false"`. The backend finds the edge to follow by `EdgeId` (`routeEdgeKey` / `elseRouteEdgeKey`); the `SourceHandle` says the same thing and lets a reader of the JSON see which edge is which. Each output has at most one edge.

On import, the output of an edge is found by its `SourceHandle` (`true` / `false`), or, when there is none, by its `EdgeId`: the edge named in `routeEdgeKey` goes to `true`, the one in `elseRouteEdgeKey` to `false`. So the backend sample (edges `e-true` / `e-false` without a `SourceHandle`) imports correctly. The two keys are not stored: on every export they are taken from the edges as they are then, so they always name the current edges.

### A key without an edge (standard)
When a branch is blocked for debugging (Block from here on its edge, or the block button on the output in the panel), the export leaves out its edge and nodes, but the key keeps the `EdgeId` of that edge ([disabled-branches.md](disabled-branches.md)). An output that is not connected at all exports `""`, which Validate reports.

The backend treats a key that names **no edge of the workflow** (or `""`) as **"this branch ends here"**: when that output is taken, the run continues on no edge from this node, and the run ends normally when nothing else is running, as at an End node. It is not an error at run time. The backend validator may warn about it, but must not reject the workflow.

## Operators

All nine are **(standard)**: the run-time `ConditionEvaluator` has to know them, not only the validator.

| Written by the builder | Also read on import | Met when |
|---|---|---|
| `Equals` | `==` | the value at `property` equals `value` (rule below) |
| `NotEquals` | `!=` | not `Equals` |
| `GreaterThan` | `>` | both are numbers and value at `property` > `value` |
| `LessThan` | `<` | both are numbers and value at `property` < `value` |
| `GreaterThanOrEqual` | `>=` | both are numbers and ≥ |
| `LessThanOrEqual` | `<=` | both are numbers and ≤ |
| `Contains` | | the value at `property` is text that contains `value` (case-sensitive), or a list that holds an item that `Equals` `value` |
| `IsEmpty` | | the value at `property` is missing, `null`, `""`, `[]` or `{}`. No `value` |
| `IsNotEmpty` | | not `IsEmpty`. No `value` |

How `value` (always text) is compared **(standard)**:
* **Equals / NotEquals**: when the value at `property` is a number, `value` is read as a number (`"5"` equals `5` and `5.0`); when it is a boolean, `"true"` / `"false"` in any case; when it is text, the texts are compared exactly (case-sensitive). `null` equals only `value` `"null"`.
* **GreaterThan, LessThan, GreaterThanOrEqual, LessThanOrEqual**: both sides are read as numbers (a number, or text that is a number such as `"12.5"`). If either is not a number, the condition is **not met**; it is not an error.
* **A `property` that does not exist at run time** (the path leads nowhere, or through `null`) does not stop the run: the condition is **not met**, except `IsEmpty`, which is met. With AND the node then takes `false`.

On import, names are read in any case (`greaterthan` → `GreaterThan`) and symbols become names. An unknown operator is kept as written and reported by Validate.

## Paths in property
**(standard)** `property` uses the same scopes as every other path field of the builder ([data-scopes.md](data-scopes.md), [node-references.md](node-references.md)):

| Path | Reads |
|---|---|
| `context.<field>` | the output of the node right before the If/Else |
| `global.<name>` | the Start input, `executionId`, and values kept with `globalOutputs` |
| `input.<name>` | the same as `global.<name>` (old alias) |
| `nodes.<nodeId>.<field>` | the output of any node that ran before |

`$.` before a path works as elsewhere (`$.context.x`; `$.x` = `context.x`). `variables.x` from the backend notes is **not** part of the standard: a value kept for later nodes is `global.<name>`. Validate reports `variables.` and any other start.

The backend rule "every `property` must exist in the input schema of the node" becomes: the backend validator may check `global.` / `input.` names against the Start input and the `globalOutputs` of earlier nodes, as the builder does; for `context.` and `nodes.` the fields are often not known before the run, so a missing field is no validation error there (see the run-time rule above).

## Output
The next node receives **the context the If/Else received, unchanged**, on both outputs. `context.x` after the node is the same `context.x` as before it, and `nodes.<ifNodeId>.x` reads the same data. The builder's suggestions and Data scopes panel show it that way.

## In the builder
* Palette: **Flow control → If/Else**. A new node is `if-1`, `if-2`, … (the nodeType has a slash, so the id does not use it).
* Two fixed dots on the right: green **true** on top, orange **false** below. Each connects to one node; a third edge is refused. While **false** has no edge it shows only when the mouse is over the node or it is selected (docs/port-dots.md).
* The edge label shows `true: <branchName>` or `false`; a `true` edge without a condition shows a warning.
* Panel: `branchName`, `logicOperator`, the condition rows (property with suggestions · operator · value) and the two outputs with their `EdgeId`.
* **Block from here** (edge panel, or the block button on the output in the node panel) works as for a Switch: the branch is greyed and left out of the export; the keys stay ([above](#a-key-without-an-edge-standard)).
* A Merge branch fed straight from an If/Else is named after `branchName` for `true` and `else` for `false`.
* Undo / Redo, copy / paste, Duplicate, Arrange and the Node JSON editor work as for other nodes. In the Node JSON editor `routeEdgeKey` / `elseRouteEdgeKey` are shown but not taken on Apply; the edges decide them.
* Validate reports: empty `branchName`, no condition (the backend then always takes `false`), a condition with a value but no property, a property that uses `variables.` or does not start with `context.`, `global.`, `input.` or `nodes.`, a `global.` / `input.` / `context.` name that is not known there, an unknown operator, an empty value where one is required, an output without an edge (its key would be `""`), extra branches, and two branches with the same name.

## What the backend has to change
Compared with the backend definition of 28 Dec 2026:

1. `routeEdgeKey` / `elseRouteEdgeKey` hold the **`EdgeId`** of the edge to follow. Edges from the builder also carry `SourceHandle` `"true"` / `"false"`.
2. A key that names no edge, or `""`, means "this branch ends here": no error at run time ([above](#a-key-without-an-edge-standard)).
3. `Contains`, `IsEmpty` and `IsNotEmpty` work at run time in `ConditionEvaluator`, with the meanings in [Operators](#operators). The comparison rules for text `value` and a missing `property` apply to all nine.
4. `logicOperator` is compared without case.
5. `property` reads `context.`, `global.` / `input.` and `nodes.<nodeId>.`, as in every other node. `variables.` is not used.
6. Nothing changes in the metadata keys: they are exactly those of the backend sample.
