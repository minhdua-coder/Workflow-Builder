# If/Else node (`if/else`)

> **Added 28 Dec 2026, from the backend's own definition** (`IfElseRouterExecutor.cs`, `WorkflowIfElseNodeConfiguration.cs`; sample from `ExportWorkflowMermaidTests.cs:32`). The builder edits, exports, imports and checks it. No workflow with this node was run against the backend yet. Points the builder had to choose are marked **(builder's choice)** and listed under [Open points](#open-points).

The node checks its conditions on the data it receives, then sends that data, **unchanged**, to the `true` or the `false` output. It does not change business data; the backend only adds routing metadata of its own.

| | If/Else | Switch | Conditional Split |
|---|---|---|---|
| Looks at | conditions on any path | one value at `expressionPath` | each item of a list |
| Outputs | exactly two: `true`, `false` | one per case + `default` | one per case + `default` |
| Next node receives | the same context, unchanged | the same context + `matchedCase` | the items of its branch |

## Behaviour (from the backend)
1. The conditions are combined with **AND** (default) or **OR**.
2. With **no condition**, or when the input cannot be processed (`IsProcessable = false`), the node takes the `false` output.
3. The edges leaving the node must keep the `true` and the `false` path apart.
4. When a branch leads to a **Merge** and is not taken, the Merge gets a "not taken" signal for it. In the builder's Merge this is the branch that did not run: `context.<branch name>` is `null` ([node-merge.md](node-merge.md)).
5. **Only `branches[0]` is evaluated.** Later branches are ignored and the resolver logs a warning (`WorkflowContractResolver.cs:1365-1420`), so the node is really two-way. The builder edits exactly one branch.
6. Every `property` must exist in the input schema of the node, otherwise the backend validation fails.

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
          { "property": "input.threshold", "operator": "GreaterThan", "value": "5" }
        ]
      }
    ],
    "elseRouteEdgeKey": "edge-if-1-end-1"
  },
  "position": { "X": 400, "Y": 240 }
}
```

`metadata` has exactly the keys of the backend sample, in the same order. `nodeCode` and `position` are written as for every other node of the builder (the backend sample has neither).

| Key | Meaning |
|---|---|
| `branches` | required, not empty, branch names unique. The builder writes one branch; branches after the first that came with imported JSON are kept and written again after it (Validate warns, the backend ignores them) |
| `branches[0].branchName` | required. A new node starts with `True` |
| `branches[0].logicOperator` | the builder writes `"AND"` or `"Or"`. The backend reads `"Or"` as OR and any other value as AND, so `"Or"` is written exactly like that (**builder's choice**: on import `or` in any case is read as OR) |
| `branches[0].routeEdgeKey` | required. The **`EdgeId` of the edge on the `true` output** (**builder's choice**) |
| `branches[0].conditions[]` | `{ property, operator, value }`. Empty rows of the panel are not written |
| `conditions[].property` | path of the value to test, for example `input.x` or `variables.x` (backend examples) |
| `conditions[].operator` | see the table below |
| `conditions[].value` | always written as **text**, as in the backend sample (`"5"`). Left out for `IsEmpty` / `IsNotEmpty` |
| `elseRouteEdgeKey` | required. The **`EdgeId` of the edge on the `false` output** (**builder's choice**) |

### Operators

| Written by the builder | Also read on import | Status in the backend |
|---|---|---|
| `Equals` | `==` | validator and run time |
| `NotEquals` | `!=` | validator and run time |
| `GreaterThan` | `>` | validator and run time |
| `LessThan` | `<` | validator and run time |
| `GreaterThanOrEqual` | `>=` | validator and run time |
| `LessThanOrEqual` | `<=` | validator and run time |
| `Contains` | | **validator only**: the run-time `ConditionEvaluator` may only know the six comparisons above. Not confirmed; avoid until the backend confirms |
| `IsEmpty`, `IsNotEmpty` | | same as `Contains`. They need no `value` |

On import, names are read in any case (`greaterthan` → `GreaterThan`) and symbols become names. An unknown operator is kept as written and reported by Validate.

### Edges

```json
"edges": [
  { "EdgeId": "edge-if-1-agent-1", "SourceNodeId": "if-1", "TargetNodeId": "agent-1", "SourceHandle": "true" },
  { "EdgeId": "edge-if-1-end-1",   "SourceNodeId": "if-1", "TargetNodeId": "end-1",   "SourceHandle": "false" }
]
```

(`EdgeType`, `TargetHandle` left out here.) `SourceHandle` is `"true"` or `"false"` (**builder's choice**, after the port names of the backend). Each output has at most one edge.

On import, the output of an edge is found by its `SourceHandle` (`true` / `false`), or, when there is none, by its `EdgeId`: the edge named in `routeEdgeKey` goes to `true`, the one in `elseRouteEdgeKey` to `false`. So the backend sample (edges `e-true` / `e-false` without a `SourceHandle`) imports correctly. `routeEdgeKey` and `elseRouteEdgeKey` are not stored: on every export they are taken from the edges as they are then, so they always name the current edges.

## Output
The next node receives **the context the If/Else received, unchanged**, on both outputs. `context.x` after the node is the same `context.x` as before it, and `nodes.<ifNodeId>.x` reads the same data. The builder's suggestions and Data scopes panel show it that way.

## Paths in `property`
The backend examples use `input.x` and `variables.x`. In the builder:

* `input.x` is the old alias of `global.x`: the Start input ([data-scopes.md](data-scopes.md)). Validate checks the name against the Start input and the `globalOutputs` of earlier nodes, as for any other `global.x`.
* `context.x` (the output of the node before), `global.x` and `nodes.<nodeId>.x` work as in every other path field, with suggestions. `context.x` is checked against the output of the previous node when that output is known.
* `variables.x` is accepted as written; the builder does not know that scope and checks nothing.
* Any other start is reported by Validate.

Whether the backend reads `context.`, `global.` and `nodes.` here is **not confirmed** (see [Open points](#open-points)).

## In the builder
* Palette: **Flow control → If/Else**. A new node is `if-1`, `if-2`, … (the nodeType has a slash, so the id does not use it).
* Two fixed dots on the right: green **true** on top, orange **false** below. Each connects to one node; a third edge is refused.
* The edge label shows `true: <branchName>` or `false`; a `true` edge without a condition shows a warning.
* Panel: `branchName`, `logicOperator`, the condition rows (property with suggestions · operator · value) and the two outputs with their `EdgeId`.
* **⊘ Disable branch** (panel or edge toolbar) and **Block from here** work as for a Switch: the branch is greyed and left out of the export. The If/Else itself keeps its branch, and its keys still hold the `EdgeId` of the edge that was left out (**builder's choice**, see [Open points](#open-points)).
* A Merge branch fed straight from an If/Else is named after `branchName` for `true` and `else` for `false`.
* Undo / Redo, copy / paste, Duplicate, Arrange and the Node JSON editor work as for other nodes. In the Node JSON editor `routeEdgeKey` / `elseRouteEdgeKey` are shown but not taken on Apply; the edges decide them.
* Validate reports: empty `branchName`, no condition (the backend then always takes `false`), a condition with a value but no property, a property that does not start with `context.`, `global.`, `input.`, `variables.` or `nodes.`, an unknown operator, `Contains` / `IsEmpty` / `IsNotEmpty` (run time not confirmed), an empty value where one is required, an output without an edge (its key would be empty), extra branches, and two branches with the same name.

## Open points
| Point | Builder's choice now |
|---|---|
| What `routeEdgeKey` / `elseRouteEdgeKey` hold: the `EdgeId`, a `SourceHandle`, or another key of the edge | the `EdgeId` of the edge on that output |
| Which `SourceHandle` the backend expects on the two edges | `"true"` / `"false"` |
| Which scopes `property` can read (`input.`, `variables.` in the backend; `context.`, `global.`, `nodes.` in the builder) | all of them accepted as written, nothing rewritten |
| Whether `Contains`, `IsEmpty`, `IsNotEmpty` work at run time | offered, with a Validate warning |
| A disabled / blocked branch: its edge is left out of the export, but the key still names it. Does the backend accept a key without an edge? | the key is kept |
| `logicOperator` compared with or without case | `"AND"` / `"Or"` written exactly |
