# Reading the output of any earlier node: `nodes.<nodeId>.<field>`

Status: defined by the builder on 22 Dec 2026. **The backend still has to implement it.** The exported workflow JSON gets no new key:
a reference is plain text inside the fields that already take a variable path or a placeholder.

`context` and `global` stay exactly as they are ([data-scopes.md](data-scopes.md)). `nodes` is a third way to read data: by the
`nodeId` of a node that ran earlier in the same run, in the style of n8n's `$('Node name').item.json.x`, Dify's node variables and Power
Automate's `outputs('Action')`.

## Syntax

| Where | Form | Example |
|---|---|---|
| a field that is one variable path (`collectionPath`, `expressionPath`, `mappings[].sourcePath`, `queryBindings`, `argumentBindings`, `promptPaths[].path`, `filePaths[].path`) | `nodes.<nodeId>.<field>.<field>…` | `nodes.agent-1.summary` |
| the same, JSONPath style | `$.nodes.<nodeId>.<field>` | `$.nodes.http-request-1.data.status` |
| placeholders (HTTP `url`, header values, `body`) | `{{nodes:<nodeId>.<field>}}` | `https://api.test/cases/{{nodes:setvar-1.caseId}}` |
| placeholders, dot form | `{{nodes.<nodeId>.<field>}}` | `{{nodes.agent-1.detail.risk}}` |
| the whole output of a node | `nodes.<nodeId>` | `nodes.filter-1` |

* `<nodeId>` is the node's `nodeId` exactly as it is in `workflowDefinition.nodes[].nodeId`. It is **case-sensitive**.
* A `nodeId` that is referenced may hold only letters without accents, digits, `_` and `-` (regex `^[A-Za-z0-9_][A-Za-z0-9_-]*$`).
  The builder refuses any other new `nodeId`; ids made by the builder (`http-request-1`, `agent-2`, `start-node`) and GUIDs already fit.
  Parse the id as everything up to the next `.`.
* After the id, each `.name` goes one level into the output. Field names follow the same rules as in `context.x`. An index into a list
  (`items[0]`) is not defined here, the same as for `context` today.
* `nodes` is a scope name like `global`, `input`, `context` and `secret`. A field called `nodes` in `global` or `context` is not affected
  (`global.nodes` and `context.nodes` still mean what they meant).

### Why `nodeId` and not `displayName`

`displayName` can have spaces and accents, two nodes can have the same one, and people rename it often. `nodeId` is already unique in a
workflow, it is already in the JSON (the backend has it for every node), and it changes only when someone edits it on purpose. When the
`nodeId` is changed in the builder, every reference to it in the workflow is rewritten (`nodes.agent-1.x` → `nodes.scoreAgent.x`), like
n8n does when a node is renamed. The autocomplete shows the `displayName` next to each `nodeId`, so people find a node by its name.

## What a node's output is

**The output of a node is exactly what that node hands to the next node as `context`.** The backend keeps it, under the node's `nodeId`,
for the rest of the run (for every node that ran, also after later nodes replaced `context`).

| Node | `nodes.<nodeId>` holds | Example |
|---|---|---|
| Start | the trigger input: the values the run started with (fields of `inputSchema`, with `inputDefaults` filled in), the same values as `global.<name>` of the input. Not `executionId` and not `globalOutputs`. | `nodes.start-node.applicant.name` |
| HTTP | the response data taken with `responsePath` (what the next node reads as `context`) | `nodes.http-request-1.data.status` |
| Agent, `outputSchema` on | the object of the `outputSchema` fields | `nodes.agent-1.score` |
| Agent, `outputSchema` off | `{ text }` | `nodes.agent-1.text` |
| Tool | the tool result | `nodes.tool-1.<field>` |
| Set Variable | the object built by its `mappings` | `nodes.set-variable-1.caseId` |
| Filter | `{ <outputVariable>: [items], firstItem }` | `nodes.filter-1.firstItem.id` |
| Switch | what it passes on: the context it received + `matchedCase { label, value, isDefault }` of the case that was taken | `nodes.switch-1.matchedCase.label` |
| Conditional Split | for a node inside a branch: `{ <outputVariable>: [items of that branch], firstItem }` of **that** branch | `nodes.conditional-split-1.items` |
| Merge | `{ <alias>: output of that branch or null }` | `nodes.merge-1.approved.status` |
| Aggregate | `{ <outputVariable>: [values], count }`: the collected values ([node-aggregate.md](node-aggregate.md)) | `nodes.aggregate-1.fileUrls` |
| Join | `{ <outputVariable>: [{ <leftAlias>, <rightAlias> }], count, unmatchedLeft, unmatchedRight }`: the pairs and the items without a partner ([node-join.md](node-join.md)) | `nodes.join-1.pairs` |
| File | `{ file: { fileId, fileName, mimeType, size }, pageCount }`: the new file ([node-file.md](node-file.md)) | `nodes.file-1.file` |
| Loop, read inside its body | the current iteration: `{ <itemAlias>, <indexAlias>, accumulator? }` | `nodes.loop-1.currentItem.code` |
| Loop, read after the loop | `{ results: [...], accumulator? }` | `nodes.loop-1.results` |
| a node inside a Loop body, read by a later node of the same body | its output in the **current** iteration | `nodes.set-variable-2.code` |
| End | nothing (no node runs after it) | — |

## Rules

1. **Only nodes that run before the reading node.** A node can read `nodes.<id>` when a path of edges leads from `<id>` to the reading
   node. The edge that closes a Loop (body → Loop, TargetHandle `continue`) does not count. A node never reads itself.
2. **A node inside a Loop body is read only inside that body**, by a node that comes after it in the body, and the value is the one of the
   current iteration. After the loop, read the collected values through `nodes.<loopId>.results`.
3. **A node that did not run in this run gives `null`.** That is the case for a node on a Switch branch that was not taken, on a
   Conditional Split branch that was skipped (no items), or on a Merge branch that did not run. `nodes.<id>` is then `null`. The builder
   shows such nodes with "null when it did not run" (it marks every node that is not on every path from Start to the reading node).
4. **Conditional Split:** inside a branch, `nodes.<splitId>` is the output of that branch. A node that several branches of the same
   Split lead to (after a Merge) cannot tell which branch is meant; the builder reports it, and such a node should read the branches
   through the Merge (`context.<alias>`). See open point 3.
5. Reading a node changes nothing: `context` of the reading node is still the output of the node right before it.

## Examples

```
Start (start-node) → Agent "Score" (agent-1) → Filter "Valid docs" (filter-1) → Switch (switch-1) → HTTP "Send" (http-request-1)
```

HTTP body after the Switch, reading the Agent two nodes back and the Filter one node back:

```json
{ "score": "{{nodes:agent-1.score}}", "firstDoc": "{{nodes:filter-1.firstItem.id}}", "case": "{{context:matchedCase.label}}" }
```

Set Variable later on, keeping the applicant name from the trigger and the risk from the Agent:

```json
{ "mappings": [
  { "targetField": "name", "sourcePath": "nodes.start-node.applicant.name" },
  { "targetField": "risk", "sourcePath": "nodes.agent-1.detail.risk" } ] }
```

Loop over a list from an earlier Agent, and a body node that reads the current item through the Loop:

```json
{ "collectionPath": "nodes.agent-1.items" }
{ "mappings": [ { "targetField": "code", "sourcePath": "nodes.loop-1.currentItem.code" } ] }
```

## What the builder does (UI only)

* **Autocomplete** in every variable field and in `{{ }}`: typing `nodes.` (or `{{nodes:`) lists the nodes that run before this one,
  nearest first, with their `displayName` and type. Picking one inserts `nodes.<nodeId>.` and lists the fields of its output; typing a
  field name and `.` lists the next level. Fields come from Agent `outputSchema`, Start `inputSchema`, Set Variable mappings, Filter /
  Conditional Split items (when the list's item type is known), Merge branches, Loop aliases and Switch (received fields + `matchedCase`).
  HTTP and Tool outputs are not known: the name is typed.
* **Data scopes panel**: a `nodes` section lists every earlier node (folded) with the fields of its output. On the canvas, the nodes that
  the clicked node reads through `nodes.` are outlined purple (dotted).
* **Validate** reports: a `nodeId` that does not exist (with a hint when only upper / lower case differs), a node that does not run
  before the reading node, a node read from outside its Loop body, a node reading itself, a Conditional Split read where more than one of
  its branches leads, and a first field that is not in the output when that output is known to be closed (Set Variable, Agent with a
  closed `outputSchema` or without one, Conditional Split, Merge, Switch after such a node).
* **Renaming a `nodeId`** rewrites every `nodes.<old>` and `{{nodes:<old>…}}` in the workflow; undo brings both back. Duplicating a node
  gives it a new `nodeId`; references keep pointing to the original.

## Inserting a node in between (builder only)

Added 29 Dec 2026 at anh Đua's request. `context.x`, `$.x` and `{{context:x}}` read the output of the node right before. When a node
**N** is put between **A** and **B** (A → N → B), those references in B would silently read N's output. The builder now rewrites them so
they keep reading A:

| Before (B after A) | After N is put in between |
|---|---|
| `$.data.status` | `nodes.<A>.data.status` |
| `context.items` | `nodes.<A>.items` |
| `$` (the whole context) | `nodes.<A>` |
| `{{context:id}}` (HTTP url, header, body) | `{{nodes:<A>.id}}` |
| `{{ context.id }}` | `{{ nodes.<A>.id }}` |
| `$.global.x`, `global.x`, `$.nodes.…`, `{{$key}}` | unchanged |

* **When.** Every time the workflow is saved (after each edit), the builder compares, per node, where its context came from before and
  now. It rewrites when that changed **and the old source still runs before the node** (a path leads from it to the node). So it works
  however N was put in: by dragging the end of the edge A → B onto N and connecting N → B, or by deleting A → B and connecting A → N and
  N → B, also with several nodes in a row, and when a Loop body gets a new first node (`context.currentItem` → `nodes.<loop>.currentItem`).
  Connecting B to a node that A does not lead to changes nothing: then the new context is meant.
* **Switch, If/Else, Fork** pass the context on, so the source is the first node behind them that makes an output. A Switch or If/Else
  put between A and B changes nothing (B's context still holds A's fields). A node put before a Switch rewrites both the Switch's
  `expressionPath` and the nodes after the Switch. `matchedCase` comes from the nearest Switch: `context.matchedCase.label` changes only
  when a node is put between that Switch and B (`nodes.<switch>.matchedCase.label`).
* **Not touched:** a Merge (it reads its branches by name), Start, End, `globalOutputs[].sourcePath` (it reads the node's own output),
  Filter / Split condition paths (they read the item), a node that has two inputs at that moment, an old source whose `nodeId` cannot
  be referenced (accents, spaces).
* A message says which node changed and how many references. **Ctrl+Z** undoes the edge change and the rewrite together.
* Where each node's context came from is kept as `ctxFrom` in the workflow saved in this browser. It is **not** exported; the exported
  JSON keeps its shape, only the rewritten path texts differ. A workflow that was saved or imported before this change starts tracking
  when it is opened.
* Not handled: putting a node in between while the old source is renamed in the same step; removing the middle node again does not turn
  `nodes.<A>.x` back into `context.x` (it still reads the right data).

## Open points for the backend

| # | Question | Builder's proposal |
|---|---|---|
| 1 | Reading a field that is not there in the output of a node that **did** run (`nodes.agent-1.nope`) | the same as a missing `context.x` path today: fail the node (`NODE_EXECUTION_FAILED`), never a silent `null` |
| 2 | Reading a field of a node that did **not** run (`nodes.x.field` when `nodes.x` is `null`) | the same open question as a field of a `null` Merge branch ([node-merge.md](node-merge.md)): `null` or an error — not decided yet |
| 3 | `nodes.<splitId>` in a node that several branches of that Split lead to | reject the workflow (Validate already reports it); otherwise give the output of the last branch that finished |
| 4 | `nodes.<id>` of a node inside a Loop body, read after the loop | not allowed (Validate reports it); use `nodes.<loopId>.results` |
| 5 | Memory: outputs are kept for the whole run | keep every node's output for the run (a large HTTP response stays in memory); a limit may be needed later |
| 6 | Whether `{{nodes:id.a.b}}` (nested names after the colon) is resolved like `{{global:a.b}}` | yes — the same rule as for `global` and `context`, which has not been checked on the backend either |
| 7 | The `nodeId` rule (`^[A-Za-z0-9_][A-Za-z0-9_-]*$`) | the backend may reject a workflow whose referenced `nodeId` breaks it |

## Suggestions from an earlier run

The builder also suggests the fields a node really returned the last time a run was read from the backend, with a sample
value ([run-samples.md](run-samples.md)). This is only in the builder; nothing changes for the backend.
