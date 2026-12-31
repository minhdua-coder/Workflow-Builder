# `globalOutputs` on every node (alias → `global.<alias>`)

> **Agreed target (31 Dec 2026), at anh Đua's request, to be implemented by the backend.** Before, only Set Variable and HTTP had `globalOutputs`. Now almost every node type has it. The JSON shape does not change. The builder already edits, exports, imports, suggests and checks it. The backend code was not checked and no workflow was run.

`global` works like a common line that every later node can reach: a node writes a value of its own output under an **alias**, and every node that runs after it reads it as `global.<alias>`, however many nodes are in between, also after a Merge. There is no separate "Set Global" node: anh chose to put `globalOutputs` on the nodes themselves.

## JSON

The same key as before, inside `metadata`, on any node type listed below:

```json
{
  "nodeId": "customer-mapping",
  "nodeType": "agent",
  "metadata": {
    "agentId": "…",
    "promptPaths": [ { "alias": "documents", "path": "context.documents" } ],
    "globalOutputs": [
      { "name": "caseId",    "sourcePath": "caseId" },
      { "name": "riskDetail", "sourcePath": "detail.risk" }
    ]
  }
}
```

| Key | Type | Required | Meaning |
|---|---|---|---|
| `globalOutputs` | array | no | **left out when empty**, so existing workflows do not change |
| `globalOutputs[].name` | string | yes | the **alias**: later nodes read the value as `global.<name>` (`input.<name>` is the old alias of the scope) |
| `globalOutputs[].sourcePath` | string | yes | path **in this node's own output**, without a scope: `caseId`, `detail.risk`, `items[0].id`. `$.` in front is allowed and means the same |

* The key stays `name` (not `alias`) because the backend already reads `name`. The panel calls it alias. On import `alias` is accepted as another spelling of `name`, and `path` of `sourcePath`; the export always writes `name` / `sourcePath`.
* Rows without a name are not exported. Name and path are trimmed.

## Which nodes

| Node | `globalOutputs`? | `sourcePath` reads |
|---|---|---|
| HTTP | yes (as before) | the response data after `responsePath` |
| Set Variable | yes (as before) | the result of the mappings, e.g. `customerId` |
| Agent | **yes, new** | the answer: an `outputSchema` field (`caseId`), or `text` when the schema is off |
| Tool | **yes, new** | the tool result |
| Filter | **yes, new** | `filteredItems` (its `outputVariable`) or `firstItem` |
| Aggregate | **yes, new** | its `outputVariable` (e.g. `values`) or `count` |
| Join | **yes, new** | its `outputVariable`, `count`, `unmatchedLeft`, `unmatchedRight` |
| File | **yes, new** | `file`, `pages` (docs/node-file.md) |
| Merge | **yes, new** | `<alias>` of a branch, e.g. `a.caseId`; a branch that did not run is `null` |
| Loop | **yes, new** | the output **after** the loop: `results` (+ `accumulator` for Reduce / DoUntil). Written once, when the loop is done |
| Switch | **yes, new** | the context it passes on, including `matchedCase` (`matchedCase.label`) |
| If/Else | **yes, new** | the context it passes on, unchanged |
| Fork | **yes, new** | the context it passes on to every branch. Written once, before the branches start |
| Start | no | its input already is `global` |
| End | no | nothing runs after it |
| Conditional Split | no | every branch gets another output (its own items), so "the output of this node" has no single value. Write from the first node of a branch instead |

## Rules for the backend

1. **When it is written.** Right after the node has finished successfully and its output is known, before the next node starts. A node that fails or is skipped (a branch that is not taken, a Split branch without items, a blocked branch) writes nothing.
2. **Reading.** Every node that runs after the writer in the same run reads `global.<name>`. In a Fork or Split, a node on one branch cannot read what another branch wrote (the backend already blocks reads across branches, see the 25 Dec lesson); after the Merge every branch's writes can be read.
3. **Overwrite.** A later write of the same name replaces the value (last write wins). On one path this is an order the builder knows, so it is allowed without a warning.
4. **Two writers with no order between them** (two Fork branches, two Conditional Split branches, or two branches of a Merge that both can run) write the same name: which value is kept is not defined. Validate warns. Proposal for the backend: in `parallel` Fork, reject the workflow, or keep the value of the branch that finishes last; in `sequential` Fork and Conditional Split, the branch that runs last wins.
5. **Not inside a Loop body** (unchanged). Every iteration would overwrite the value, and parallel iterations would race. The Loop node itself may write from `results` after the loop.
6. **Missing path.** A `sourcePath` that does not exist in the output fails the node with `GLOBAL_EXPORT_SOURCE_MISSING` (unchanged). A path that exists with the value `null` writes `null`.
7. **Names.** Letters without accents, digits and `_`, not starting with a digit (`^[A-Za-z_][A-Za-z0-9_]*$`); not `executionId`, not a field of `Start.inputSchema`, not starting with `input`; unique within one node. Upper and lower case: the builder treats `CaseId` and `caseId` as the same name (warns); the backend should do the same or reject.
8. **Cache hit (Agent).** The output of a cache hit is written exactly like a real answer (docs/node-agent-cache.md, point 4).

## How a node knows which globals it can use (builder)

* **Autocomplete.** Typing `global.` (or `{{global:` in a text field) in any path field lists every name the node can read: `executionId`, the Start input, and every alias written by a node that comes before it on the canvas (a path of edges leads from the writer to this node). Each row says which node writes it and from which path: `globalOutputs of "Customer mapping" ← caseId`. Fields under the value are suggested too when the writer's output is known (`global.riskDetail.score`).
* **Maybe not set.** When a run can reach the node without passing any writer of that alias (the writer sits on one Switch / If/Else branch, a Conditional Split branch, or a Loop body), the row adds `maybe not set`. A writer on a Fork branch counts as run, because a Fork runs every branch; two writers on all outputs of one Switch count as set.
* **Data scopes panel.** The `global` group of the node panel lists the same names with the same note.
* **Validate** reports:
  * a node that reads `global.<name>` that no earlier node writes (and that is not Start input or `executionId`);
  * a node that reads a `global.<name>` that may not be set (see above): the path would be missing and the node would fail;
  * an invalid or reserved alias, an alias listed twice in one node, an empty `sourcePath`;
  * a `sourcePath` with a scope (`context.x`, `global.x`, `nodes.x`): it must be a path in the node's own output;
  * a `sourcePath` whose first name is not in the node's output, when that output is known exactly (Set Variable, Agent with a closed schema, File, Aggregate, Join, Merge);
  * `globalOutputs` inside a Loop body;
  * two writers of one alias that can run in the same run with no order between them (rule 4). Writers on different outputs of one Switch / If/Else are not reported: only one of them runs.
* **Canvas.** Clicking a node outlines the earlier nodes that write globals (orange dashed), as before.

## Open points for the backend

| Case | To decide | Proposal |
|---|---|---|
| two writers in `parallel` Fork branches | reject or last finisher wins | reject when the backend can see it at publish time; otherwise last finisher wins |
| reading `global.<name>` that was never written in this run (writer was on a branch not taken) | fail or `null` | fail like any missing path, so a typo is not hidden |
| `CaseId` vs `caseId` | same name or two names | same name; reject two writers that differ only in case |
| `globalOutputs` on Conditional Split in an imported JSON | reject or ignore | the builder drops it on import; the backend should reject it |
| `globalOutputs` on Loop: written once after the loop, or after every iteration | once | once, from the output after the loop |
