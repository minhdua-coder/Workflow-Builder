# Merge node (`workflow.merge`)

> **New node (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports, suggests and checks it. The backend code was not checked and no workflow was run. The behaviour (wait for every branch that runs, results kept apart by name) is agreed; the key names are the builder's proposal.

Joins branches that run in the same run. It **waits until every branch that runs has finished**, then continues **once**. The result of each branch is stored under the name of that branch, so equal field names do not overwrite each other.

## Rules
1. A branch that **did not run is not waited for**: a Conditional Split branch without items (it is [skipped](node-conditional-split.md), settled 22 Dec 2026) or the outputs that a Switch did not take.
   After a [Fork](node-fork.md) every branch runs, so the Merge waits for all of them and none of them is `null`.
2. The node runs one time per run (inside a Loop body: one time per iteration), after the last branch that runs has finished.
3. There is no "continue with the first branch" option. This was considered and rejected.
4. The order in which the branches finish does not change the output.

## JSON

```json
{
  "nodeId": "merge-1",
  "nodeCode": "workflow.merge",
  "nodeType": "merge",
  "displayName": "Merge results",
  "metadata": {
    "inputs": [
      { "alias": "ocr" },
      { "alias": "customer" },
      { "alias": "others" }
    ]
  },
  "position": { "X": 720, "Y": 240 }
}
```

| Key | Meaning |
|---|---|
| `inputs[]` | the branches. `inputs[i]` belongs to the edge with `TargetHandle: "input-i"` |
| `inputs[].alias` | name of the branch in the output. Letters without accents, digits, `_`, `-`; does not start with a digit; unique in the node (upper / lower case is ignored) |

```json
"edges": [
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "agent-1", "SourceHandle": "output-0", "TargetHandle": null },
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "http-1",  "SourceHandle": "output-1", "TargetHandle": null },
  { "SourceNodeId": "agent-1", "TargetNodeId": "merge-1", "SourceHandle": null, "TargetHandle": "input-0" },
  { "SourceNodeId": "http-1",  "TargetNodeId": "merge-1", "SourceHandle": null, "TargetHandle": "input-1" },
  { "SourceNodeId": "conditional-split-1", "TargetNodeId": "merge-1", "SourceHandle": "default", "TargetHandle": "input-2" }
]
```

(`EdgeId`, `EdgeType` left out here.)

**Find a branch by its edge (`TargetHandle`), not by `SourceNodeId`.** Several outputs of one Conditional Split or Switch may lead straight into the same Merge, and then those edges have the same `SourceNodeId` and `TargetNodeId`. Merge is the only node for which this is allowed.

`inputs` holds no node id: the edge is the only place that says where a branch comes from.

### Blocked or unconnected inputs are not exported (30 Dec 2026)
An input whose edge is **blocked** ("Block from here" on that edge, or on an edge before it so that its source node is cut off, [disabled-branches.md](disabled-branches.md)) or that has **no edge at all** counts as if that branch did not exist. It is left out of `metadata.inputs`, and the inputs after it move up together with the `TargetHandle` of their edges:

| In the builder | Exported |
|---|---|
| `input-0` ra ← A · `input-1` rb (no edge) · `input-2` rc ← C | `inputs: [ra, rc]`, edges `A → input-0`, `C → input-1` |

So the backend never gets an entry of `inputs` without an edge, and every `input-i` it gets has exactly one entry. Such an input also adds no key to the `context` of the next node.

## Output
The `context` of the next node has exactly **one key per entry of `inputs`**, always all of them:

| Branch | Value of `context.<alias>` |
|---|---|
| ran | the output of the last node of the branch, unchanged: what the next node would have received as `context` over that edge |
| did not run | `null` |

* Edge straight from a Conditional Split: `{ "items": […], "firstItem": … }` of that output.
* Edge straight from a Switch: the context the Switch passes on, with `matchedCase`.
* Edge from the `completed` output of a Loop: `{ "results": […] }`.
* Only the **last** node of a branch is in the output. Earlier results of the branch can still be read by `nodeId` (`nodes.<nodeId>.<field>`, [node-references.md](node-references.md)), or exported with `globalOutputs`.

### Example
`conditional-split-1` found items for `output-0` and `default`, none for `output-1`. So `http-1` did not run. The next node receives:

```json
{
  "ocr": { "fullName": "Nguyen Van A", "status": "ok" },
  "customer": null,
  "others": {
    "items": [ { "id": "D3", "type": "claim" } ],
    "firstItem": { "id": "D3", "type": "claim" }
  }
}
```

It reads `context.ocr.fullName` and `context.others.firstItem.id`. `context.ocr.status` and a `status` of another branch stay apart.

`context.customer` exists and is `null`. **`context.customer.id` does not exist**, and by today's rule a node that reads a missing path fails. This happens whenever a branch is skipped, so it needs a decision; see the open points. A workflow can branch on it: a Switch on `context.customer` with an `isNull` case, see [Switch cases](data-scopes.md#switch-cases-equals-and-isnull).

## What the backend has to do
1. Register `workflow.merge` and read the metadata above.
2. Know for every edge whether it was **taken** or **not taken** in this run:
   * a node that finished marks its outgoing edges as taken; a Switch only the chosen output, a Conditional Split only the outputs that have items. The other outputs are marked not taken;
   * a node whose incoming edges are all not taken does not run, and its outgoing edges are marked not taken as well. This way a skipped branch of any length reaches the Merge as "not taken".
3. Start the Merge when **every** incoming edge is marked, and at least one of them is taken. Do not count only the edges that arrived: with branches that run one after another, the second one may not have started yet.
4. Keep the output of each branch until the Merge runs. One shared "current context" is not enough.
5. Write all keys, with `null` for a branch that did not run, and accept `null` as a value that exists.
6. `global` is not merged: it is shared by the whole run.

The return edge of a Loop (`TargetHandle: "continue"`) is not part of this: the marks start again in every iteration.

## Open points for the backend
None of these is settled. The proposals are the builder side's suggestions.

| Case | To decide | Proposal |
|---|---|---|
| the next node reads a **field of a branch that did not run** (`context.customer.id`) | fail, or resolve to `null` | not proposed; today's rule for missing paths says fail. The same question exists for `context.firstItem.id` |
| **no branch ran** (empty list in the Conditional Split; that the run then ends normally is settled) | skip the Merge, or run it with only `null` values | skip it and the nodes after it |
| one branch **fails** | stop the run, or merge the others | stop the run, the Merge does not start; in a Loop body `continueOnIterationError` decides as usual |
| two branches export the same `globalOutputs` name | which value wins | the same question as in [node-conditional-split.md](node-conditional-split.md#open-points-for-the-backend); a Merge does not solve it; Validate warns when both can run ([global-outputs.md](global-outputs.md)). The Merge itself can write `globalOutputs` from `<alias>.<field>` |
| one ordinary node with several outgoing edges (no Switch or Conditional Split) | whether both paths run | the builder allows such edges; not confirmed for the backend |
| other nodes with several incoming edges | what their `context` is when several branches run | not described; use a Merge wherever more than one incoming branch can run |

## In the builder
* The node has one input dot per branch, with the name next to it, and one empty dot at the bottom. The empty dot shows only while the mouse is over the node, it is selected, or an edge being drawn is over it (docs/port-dots.md); the dots are spread evenly along the side. Dropping an edge anywhere on the node adds a branch.
* **The order of the dots on the node follows the source nodes, not the branches.** Connected dots are placed top to bottom in the order their source nodes stand (highest first, by the middle of the node), so the edges do not cross; moving a source node above another swaps the two dots, with their names, at once. Several edges from one Switch, Conditional Split or If/Else keep that node's case order (`default` last), which is also the order of its own dots, so those do not cross either. This is only where the dots are drawn: branch `i` stays `inputs[i]` with `TargetHandle: "input-i"`, and the exported order and names do not change. Branches without an edge and the empty dot come after the connected ones, in branch order. Undo takes the swap back with the node move. Switch and Conditional Split do the same for their outputs (docs/node-conditional-split.md).
* A new branch gets a name automatically: the name of its last node (`HTTP 1` → `http1`), or the case label when the edge comes straight from a Conditional Split or Switch. It can be changed in the panel; the name does not follow later changes of the node name.
* Removing an edge removes its branch. A name that was typed by hand stays, and the next edge takes it over, so that `context.<name>` in later nodes keeps working.
* Suggestions and the Data scopes panel after the node: `context.<alias>` with the fields of the branch when they are known, and `| null` when that branch can be skipped while another one runs.
* A branch that is blocked or has no edge stays in the panel, greyed with a **blocked** or **not connected** tag and "left out of the export", so its name is kept for when it is connected or unblocked again. The Node JSON editor of the panel still lists every branch; Export leaves those out and numbers the rest again.
* Validate checks the branches as they are exported: fewer than 2 exported branches, a branch without a name, an invalid or repeated name, a branch that starts after the Merge itself, and a `context.x` after the node that is not one of the names. A branch without an edge gets one message (it is left out of the export; connect it or remove it); a blocked branch gets none, the block is on purpose. A node that still **reads** a branch that is left out gets its own message, naming the branch and why it is out: `context.<name>` right after the Merge (also through a Switch, If/Else or Fork in between, and as `$.<name>` or `{{context:<name>}}`) and `nodes.<mergeId>.<name>` anywhere after it. Fix it before Save draft / Publish: the backend refuses a reference to a branch it does not have. It does not report a path inside a branch that may be `null`.
