# Fork node (`workflow.fork`)

> **New node (29 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports, checks and arranges it. The backend code was not checked and no workflow was run. The key names and the rules marked *(builder's pick)* are the builder's proposal; the backend follows the app's definition.

Splits the flow into several branches **without any condition**. **Every branch runs**, and every branch receives **the same input**: the context the Fork received, unchanged. The branches run **at the same time** (`parallel`) or **one after the other** (`sequential`). A [Merge](node-merge.md) after the branches waits for all of them and keeps the result of each branch under its own name.

| | Switch / If/Else | Conditional Split | **Fork** |
|---|---|---|---|
| Which branches run | one | the ones that get items | **all** |
| What a branch receives | the context + `matchedCase` (If/Else: the context) | its own items | **the context the Fork received, unchanged** |
| `default` output | yes | yes | **no** |

## Rules
1. When the Fork runs, **every branch that has an edge runs**, once (inside a Loop body: once per iteration).
2. Every branch receives the same `context`: what the Fork received. `global` is shared by the whole run, as always.
3. `parallel` *(default, builder's pick)*: every branch starts at the same time. Nothing is said about which one finishes first.
4. `sequential`: branch 0 (`output-0`) runs to its end, then branch 1 starts, and so on, in the order of `branches`. The order of the dots on the canvas does not count, only the index.
5. A **branch has finished** when every node of it that runs has finished: the nodes from its first node up to (not including) the Merge where it joins the others, or up to its End or its last node when it does not join.
6. The Fork itself has finished when all its branches have finished. A node after the Fork that is not inside a branch does not exist: everything after a Fork belongs to one of its branches until a Merge.
7. A branch **cannot read the nodes of another branch** (`nodes.<nodeId>`), not even in `sequential` mode, where the other branch has already run. This is the backend's existing rule for branches (seen 25 Dec 2026); read such results after the Merge, by branch name. Validate reports it.

Why `parallel` is the default: the branches get the same input and cannot read each other, so their order cannot change their results, and running them together is faster. `sequential` is for branches whose side effects must happen in order (for example: save a record, then send a mail about it) or that must not call the same service at the same time.

## JSON

```json
{
  "nodeId": "fork-1",
  "nodeCode": "workflow.fork",
  "nodeType": "fork",
  "displayName": "Check everything",
  "metadata": {
    "mode": "parallel",
    "branches": [
      { "alias": "ocr" },
      { "alias": "customer" },
      { "alias": "claims" }
    ]
  },
  "position": { "X": 400, "Y": 240 }
}
```

| Key | Meaning |
|---|---|
| `mode` | `parallel` or `sequential`. Always exported. An unknown value is kept as written and Validate reports it; read a missing key as `parallel` |
| `branches[]` | the branches. `branches[i]` belongs to the edge with `SourceHandle: "output-i"`; in `sequential` mode it is also the run order |
| `branches[].alias` | name of the branch, for run events, logs and people. Letters without accents, digits, `_`, `-`; does not start with a digit; unique in the node (upper / lower case is ignored). The same rule as a Merge branch name |

```json
"edges": [
  { "SourceNodeId": "fork-1", "TargetNodeId": "agent-1", "SourceHandle": "output-0" },
  { "SourceNodeId": "fork-1", "TargetNodeId": "http-1",  "SourceHandle": "output-1" },
  { "SourceNodeId": "fork-1", "TargetNodeId": "agent-2", "SourceHandle": "output-2" },
  { "SourceNodeId": "agent-1", "TargetNodeId": "merge-1", "TargetHandle": "input-0" },
  { "SourceNodeId": "http-1",  "TargetNodeId": "merge-1", "TargetHandle": "input-1" },
  { "SourceNodeId": "agent-2", "TargetNodeId": "merge-1", "TargetHandle": "input-2" }
]
```

(`EdgeId`, `EdgeType` left out here.) Each output has at most one edge. There is **no `default` handle**: a `"default"` edge from a Fork in imported JSON becomes the next free branch. Two outputs of one Fork may lead straight into the same Merge (an empty branch); to any other node they may not.

A `branches` entry without an edge can be exported (Validate reports it); the backend skips it, there is nothing to run.

## Output
The Fork passes on what it received, unchanged: the first node of every branch gets as `context` exactly what the Fork got as `context`.

* `nodes.fork-1.<field>` ([node-references.md](node-references.md)) is that same input. Reading the node before the Fork gives the same values.
* With a Merge after it, the next node gets one key per branch, as described in [node-merge.md](node-merge.md#output). After a Fork **no branch is ever `null`** in the Merge output: every branch runs (unless the run fails, see below). The builder does not mark such branches `| null` in suggestions.

### Example
The node before `fork-1` put out `{ "policyNumber": "P-1", "documents": [ … ] }`. `agent-1`, `http-1` and `agent-2` each receive exactly that as `context`. After the Merge:

```json
{
  "ocr":      { "fullName": "Nguyen Van A" },
  "customer": { "customerId": "C-9" },
  "claims":   { "count": 0 }
}
```

## Errors *(builder's pick)*
| Mode | A branch fails | Result |
|---|---|---|
| `parallel` | the run fails; branches still running are cancelled; no new node of the Fork's branches starts | the Merge does not start; the run's `errorJson` names the failed node |
| `sequential` | the run fails; later branches do not start | the Merge does not start |

Inside a Loop body, `continueOnIterationError` decides as usual: when it is true, the iteration fails as a whole and the Loop goes on with the next item. A per-node "go on with the other branches" option is not part of this version (see the open points).

## What the backend has to do
1. Register `workflow.fork` and read `mode` and `branches`.
2. Find the branches by `SourceHandle` (`output-i`), not by target node.
3. Give the first node of every branch the Fork's input `context`. The branches do not share one "current context": each branch keeps its own, as for a Conditional Split.
4. `parallel`: start all branches. With the Microsoft Agent Framework (the backend's run events, `executor.invoked`, suggest it is built on it; inferred, not checked) this is `AddFanOutEdge(fork, [first node of each branch])`, and the Merge that joins them is `AddFanInBarrierEdge([last node of each branch], merge)`.
5. `sequential`: run branch 0 until it has finished (rule 5), then branch 1, and so on. Every branch still gets the Fork's input, not the output of the branch before it. With the Agent Framework this is not a fan-out: run the branch executors one after the other (for example a small sequential runner for the branch subgraphs), then hand over to the Merge.
6. Mark every outgoing edge of the Fork as **taken** (all of them, unlike a Switch), so a Merge after it waits for every branch ([node-merge.md](node-merge.md#what-the-backend-has-to-do), step 2).
7. Write run events for the Fork like for any node, and the nodes of each branch with their own `nodeKey` as usual. The run preview in the builder needs nothing more.

## Open points for the backend
| Case | To decide | Proposal |
|---|---|---|
| two branches write the same `globalOutputs` name | which value wins | `sequential`: the later branch. `parallel`: not defined; Validate warns since 31 Dec 2026 ([global-outputs.md](global-outputs.md)) |
| a branch reaches an **End** while others still run | stop the run, or let the others finish | let the others finish; the run ends when every branch has finished |
| an option to **go on** when one branch fails (Merge gets `null` for it) | add `onBranchError: "stop" \| "continue"` later | not now; stop the run |
| a limit on how many branches run at the same time in `parallel` | add `maxParallel` later | not now |
| run events per branch (branch started / finished, with `alias`) | add them | nice to have for the run preview; not needed |

## In the builder
* Palette: **Flow control → Fork**, between Conditional Split and Merge. The node shows *Parallel* or *Sequential* under its name.
* One output dot per branch + one empty dot (shown only while the mouse is over the node or it is selected, docs/port-dots.md), no `default` dot. Dragging from the empty dot to a node adds a branch with the name `branch<N>`; the edge shows the branch name.
* Panel: `mode`, and one row per branch: name, ↑ ↓ (the run order in `sequential` mode), Block from here, remove. **+ Add branch** adds a branch without an edge.
* Removing an edge removes its branch when the name is still the one the builder gave (`branch<N>`); a name typed by hand stays, so the next edge can take it over. Later branches move up (`output-i` follows).
* Block from here on a branch: the branch is left out of the export and later branches move up, as for a Switch case ([disabled-branches.md](disabled-branches.md)).
* A Merge branch whose edge comes straight from a Fork gets the Fork branch name.
* Validate reports: fewer than 2 connected branches, a branch without a name, an invalid or repeated name, a branch without an edge, and an unknown `mode`.
* Not tested yet: the backend, Firefox, Safari, a phone. Tested in headless Chromium only.
