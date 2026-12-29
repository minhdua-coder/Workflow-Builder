# Suggestions from an earlier run: `nodes.<nodeId>.<field>`

Status: builder only, 29 Dec 2026. **Nothing changes in the exported workflow JSON** and the backend has nothing to do.
Code: `js/run-samples.js`.

When you type `nodes.<nodeId>.` (or `$.nodes.<nodeId>.`, `{{nodes:<nodeId>.`, `{{nodes.<nodeId>.`), the suggestions also
show the fields that node really put out the last time a run of this workflow was read from the backend, with the type and a
short sample value, e.g. `nodes.agent-1.risk.level · string · last run (5 min ago) of "Agent 1": "low"`.
These come next to the fields the builder works out from the node's settings; a field that both know shows the sample after
its usual text. Typing `nodes.` marks each node that has run data with "fields from the last run".

## Where the data comes from

Every time the page reads `GET /workflow-runs/{runId}`: Show on canvas (and its live refresh every 2 s), Trigger with
Show progress, and Get run in the Backend dialog.

* For each node (`nodeKey`), its `executor.completed` events are read. Sub-events (`http.response`, an agent's own
  "…completed" steps), failed, skipped and started events are not used. A run with no `executor.*` event at all falls
  back to events whose name holds completed / succeeded / finished / done / ended (not failed). Same rule as the run
  preview (docs/backend-api.md).
* The output is `eventPayloadJson`, parsed like the run preview does (JSON inside JSON too). Keys that describe the event
  (`executorId`, `nodeKey`, `eventType`, `timestamp`, `createdAt`, `runId`, `status`, `durationMs`, `cacheHit`, …) are dropped.
  When what is left is one wrapper key (`output`, `outputs`, `result`, `data`, `value`, `context`, `response`, `payload`),
  its value is the output: `{"executorId":"agent-1","data":{"summary":"…"}}` → `{"summary":"…"}`. Otherwise the payload
  without those keys is the output. **The payload shape has not been seen yet** (it was collapsed in the recording of
  29 Dec), so this is a guess; if the real payload holds the output under another key, tell the builder.
* A node that finished several times in the run (inside a Loop) gives every field seen in any of those runs, and a type such
  as `integer | null` when the runs differ.
* Start: when it has no finished event with a payload, `triggerInputJson` is its output.

## What is kept

* In this browser only: localStorage key `wf-run-samples-v1`, per workflow of the library, per node:
  `{runId, at, sh}` where `sh` is the shape (types, nested fields up to 8 levels, at most 200 keys per object, the item
  shape of a list from its first 50 items, list length) with one sample value per field cut to 40 characters.
  Whole outputs are not kept.
* A node keeps the shape from the last run that reached it; a later run that did not reach it leaves it as it was.
* The 30 workflows used last are kept.
* A run whose `workflowId` is not the backend id linked to the open workflow is not kept.
* The run panel says how many nodes' outputs were kept, with **Forget** to drop the kept data of this workflow.

## Limits

* Fields of a list's items are not offered after the list (`nodes.agent-1.items.code`): a path cannot hold an index
  (docs/node-references.md). The list shows its length and item type, e.g. `array (2 × object)`.
* Only nodes that run before the node being edited are offered, as before.
* Names a path cannot hold (spaces, accents, starting with a digit) are not offered.
* Validate still checks references against what the settings say, not against the run data.
