# Backend API from the page

The **🔌 Backend** button (top bar, every tab) and the **Backend** section of an agent (Agents tab) call the
agent and workflow API straight from the browser. Code: `js/backend.js`.

## Endpoints

Read from the curl file anh Đua recorded on 28 Dec 2026 (Notepad++, 400 lines, phone video). The paths, methods
and request bodies below are what that file shows. **Unverified** marks what the file does not show.

| What | Call | Body sent | Button |
|---|---|---|---|
| Create agent | `POST /agents` | `{ schemaName, displayName, description, draft }` | Agents tab → Backend → Create on backend |
| Update agent | `PUT /agents/{agentId}/draft` | `{ draft }` | Update draft |
| Publish agent | `POST /agents/{agentId}/publish` | none | Publish |
| Create workflow | `POST /workflows` | `{ schemaName, displayName }` | Backend → Save draft (first time) |
| Update workflow | `PUT /workflows/{workflowId}` | `{ workflowDefinition }` | Save draft |
| Review workflow | `POST /workflows/{workflowId}/review` | none | Review |
| Publish workflow | `POST /workflows/{workflowId}/publish` | none | Publish |
| Trigger workflow | `POST /workflows/{workflowId}/trigger?wait=true` (or `wait=false`, see below) | `{ inputs, inputSchemaVersion: "1.0", initiatedBy }`, plus `bypassCache: true` when **Bypass cache** is ticked (docs/node-agent-cache.md) | Trigger |
| Get run | `GET /workflow-runs/{runId}` | — | Get run, Show on canvas |
| Run events | `GET /workflow-runs/{runId}/events`, `Accept: text/event-stream` | — | Watch events |
| List workflows | `GET /workflows` | — | Workflows on the backend → Refresh, and Connection → Test |
| Get one workflow | `GET /workflows/{workflowId}` (**unverified**, not in the curl file) | — | Open, only when the list item has no definition |

Default base URL: `http://localhost:5100` (Connection → Base URL, kept in this browser).

**Polling interval** (Connection, seconds, default 2, from 0.5 to 300): how often Show on canvas and Trigger (when the
events do not show the end) read `GET /workflow-runs/{runId}` again while the run runs. A change applies from the next read.

Results of Save draft, Review, Publish, Trigger, Get run and the agent buttons show the whole answer, pretty JSON,
in a box that scrolls (drag its corner for more room) with **Copy**. Error answers show title / detail / errors and
then the whole body.

### The draft of an agent

The Agents tab keeps PascalCase (`Identity`, `Instructions` …). The backend's draft is camelCase, so
`beAgentDraft()` maps it, in one place:

```
draft: {
  version, identity: { schemaName, displayName, description, tags[] }, agentType,
  instructions: { systemPrompt, responseStyle, guardrails[] },
  outputSchema,                     // unverified: only sent when the agent has one
  model: { provider, key, temperature?, maxTokens? },   // temperature / maxTokens unverified: only sent when filled
  channels[], skills[], tools: [ { toolRegistryId, bindingMode, displayName } ],
  knowledge[], connectedAgents[], memory: { enabled, retentionPolicy }, harness
}
```

Create sends `schemaName`, `displayName`, `description` from Identity next to the draft, as in the curl file.
Keys the Agents tab keeps as "extra" (unknown top-level keys of an imported agent) are not sent.
The backend's agent id (`01a2bbb7-…` in the curl file) is not the AgentId GUID of the Agents tab. The page
remembers which backend id belongs to which agent.

### Agent revisions

The agent answer (anh Đua's photo of a real one, 30 Dec 2026) carries, next to `id`, `schemaName`, `displayName`,
`description` and `draft`:

```
lifecycleStatus            e.g. Published
currentDraftRevisionNo     e.g. 3
currentPublishedRevisionNo e.g. 4
concurrencyToken           e.g. 3
lastModifiedAt             ISO time
```

After **Create on backend**, **Update draft** and **Publish**, the page keeps these for the agent (localStorage
`wf-backend-v1`, `ag[<AgentId GUID>]`: `draftRev`, `pubRev`, `token`, `status`, `modAt`) and takes the agent's current
revision `rev` from the call: `currentDraftRevisionNo` after Create / Update draft, `currentPublishedRevisionNo` after
Publish. The Backend section of the agent shows them, and the result says how many Agent nodes of the open workflow
still use an older revision. `concurrencyToken` is kept and shown but **not sent** (the curl file sends none);
**unverified**: whether Update draft needs it.

An **Agent node** whose `agentRevisionNo` is lower than its agent's `rev` gets a blue **↻ N** mark. Click the mark, or
**Use revision N** in the node panel, to set `agentRevisionNo` to N (it is exported as usual). The node finds its agent by
`agentId`: the Agents tab GUID, or the agent's backend id. The marks come back after a reload; they follow the last
answer this browser got, not later changes made elsewhere (there is no GET agent call in the curl file).

### Workflow changes: Save draft and Publish needed

The page tells when the open workflow needs **Save draft** or **Publish**:

- **Save draft** keeps a fingerprint of the definition it sent (viewport left out, so panning and zooming are no change;
  `{{$key}}` are filled in first, so a change of environment value counts). **Publish** marks the last saved fingerprint
  as published. Both are kept with the link (localStorage `wf-backend-v1`, `wf[<local workflow>]`: `sentHash`, `savedAt`,
  `pubHash`, `pubAt`).
- After each edit (with a short delay) the open workflow is compared with them:
  - changed since the last Save draft → orange dot on **🔌 Backend**, "● Changed since the last Save draft — Save draft,
    then Publish" in the dialog, **Save draft** highlighted;
  - saved but not published → dot, "● Draft saved, not published yet — Publish", **Publish** highlighted;
  - saved and published, no change → "✓ Saved and published".
- Publish while the canvas has unsaved changes says that those changes are not in what was published.
- A link made before this (or a backend id pasted by hand) shows "Not tracked yet" until the next Save draft.
- Revision fields are read from the Create, Save draft (PUT), Review and Publish answers as for agents
  (`currentDraftRevisionNo`, `currentPublishedRevisionNo`, `concurrencyToken`, `lifecycleStatus`, `lastModifiedAt`) and
  shown in the status line. **Unverified**: the workflow answers were not seen yet (PUT may answer nothing); the
  fingerprints work without them. Changes made on the backend by someone else are not seen (no GET workflow call).

### Agent changes: Update draft and Publish needed

The same for agents in the Agents tab. **Create on backend** and **Update draft** keep a fingerprint of the draft they
sent (`beAgentDraft`, the camelCase body), **Publish** marks it published (`ag[<AgentId>]`: `sentHash`, `savedAt`,
`pubHash`, `pubAt`). After each edit of the agent:

- changed since the last Update draft → "● Update draft" under the agent in the list, an orange dot on the Agents tab,
  "● Changed since the last Update draft — Update draft, then Publish" in its Backend section and **Update draft**
  highlighted;
- updated but not published → "● Publish" in the list, the dot, "● Draft updated, not published yet — Publish" and
  **Publish** highlighted;
- updated and published, no change → "✓ Updated and published".

Editing an agent back to what was sent counts as no change. Publish with unsent changes says that they are not in what
was published. A link made before this shows "Not tracked yet" until the next Update draft.

### The workflow definition

`PUT /workflows/{id}` sends exactly what Export JSON builds with "Wrap in workflowDefinition" on
(`buildDefinition()`: `version "2.0"`, `viewport`, `nodes`, `edges`, `Groups`), with every `{{$key}}` filled in from
the environment picked in the top bar, because the backend cannot fill them. Switched-off branches are left
out, as in Export. **Show body** shows the JSON before it is sent. Save draft does not stop on Validate
problems or unfilled `{{$key}}`; it says how many there are.

### Answers

The curl file shows no answers, so the page reads them loosely (`beIdOf()`):

- Create workflow / agent: the new id from `workflowId` / `agentId` / `id` (also inside `data`, `result`, `value`).
  If none is found the page says so; paste the id into "Backend id".
- Trigger: the run id from `runId` / `workflowRunId` / `id`. It fills the Run id field.
- List: an array, or one inside `items`, `data`, `value`, `workflows` or `results`. Each item's name from
  `displayName` / `name` / `schemaName`, its definition (for Open) from `workflowDefinition`,
  `draft.workflowDefinition` or `definition`.
- Errors: status and the ASP.NET ProblemDetails `title`, `detail` and `errors`, or `message`.

The backend should confirm these shapes; the readers are in `js/backend.js` and easy to narrow later.

### Trigger: seconds and the red bar

While Trigger runs, a red bar and the seconds since the click show under the button. "While it runs" picks how:

- **Show progress** (default): `trigger?wait=false`, then the page follows `GET /workflow-runs/{runId}/events`.
  The bar fills left to right: nodes finished / nodes in the workflow (as Save draft sends it), for example
  `2/4 nodes · 50% · 2.2 s`. It stops at 99% until the run ends, then shows the final status and time, for example
  `Succeeded · 4/4 nodes · 3.1 s`. Each node counts once (a node inside a Loop does not count again), and nodes on a
  branch that did not run are not counted, so the bar can jump to 100% at the end.
  At the end the page reads `GET /workflow-runs/{runId}` once for the final status and result.
  If the events cannot be read, or none of them names a node, the bar moves without a % ("no progress from the
  events") and the page asks `GET /workflow-runs/{runId}` every polling interval (default 2 s) until the status is final.
- **Wait for the answer**: `trigger?wait=true` as in the curl file. The bar moves without a % and the seconds count
  until the answer comes.

A second click (the button reads Stop) stops watching. It does not cancel the run on the backend.

**Unverified, read loosely** (`beEventKind()`, `beStatusOf()` in `js/backend.js`):

- the `wait=false` answer has the run id (`runId` / `workflowRunId` / `id`); without it the progress cannot be followed;
- the run's status: `runStatus` (seen in the real answer), then `status` / `state`;
- an event names its node with `nodeKey` (seen in GET run's `nodeEvents`), or `nodeId` / `node.nodeId` / `node.id` / `data.nodeId`;
- an event's name is `eventType` (seen in GET run), or the SSE `event:` field, or `type` / `event` / `kind` / `name` in its data;
- a node event counts as finished when its name has completed / succeeded / finished / done / ended / skipped /
  failed / error, or its `status` is final; started / running / progress events do not count;
- an event about the run or workflow (name starts with run / workflow, no nodeId) with one of those words ends the run;
- final statuses: Succeeded, Completed, Done, Finished, Failed, Faulted, Error, Cancelled, Aborted, TimedOut,
  Terminated, Rejected (any case). Failed / Faulted / Error / Cancelled / Aborted / TimedOut / Terminated / Rejected
  count as not succeeded.

### Run events

Read with `fetch` and the response stream (not `EventSource`), so the page sends `Accept: text/event-stream`
and shows HTTP errors. Standard SSE: events split by a blank line, `event:`, `data:` (several joined by a
new line), `id:`. Each event shows its name, id and the data (pretty JSON when it is JSON). Stop closes the stream.

## Run preview on the canvas

**Show on canvas** (Backend → Run, also next to Trigger) loads `GET /workflow-runs/{runId}` and shows on the open
workflow how far the run got. Code: `js/run-view.js`.

The answer, as anh Đua's recording of a real run shows it (29 Dec 2026, YAML view of the JSON):

```
workflowRunId, workflowId, workflowRevisionId,
runStatus            e.g. Failed
inputSchemaVersion   "1.0"
triggerInputJson     JSON text (8 keys in the recording)
outputJson           null in the recording
errorJson            JSON text (3 keys in the recording)
startedAt, endedAt   ISO times
initiatedBy, correlationId
checkpoints          []
nodeEvents           [ { nodeKey, eventType, eventPayloadJson, createdAt } ]
humanReviewTasks     []
```

- `nodeKey` is the node's `nodeId` in the workflow. A node inside a Loop has many events.
- `eventType` values seen: `executor.invoked`, `executor.completed`, `http.response`. No failed-node event was visible
  in the recording; the page also reads names with failed / error / fault / exception / timeout / cancelled / skipped.
- `eventPayloadJson`, `triggerInputJson`, `outputJson`, `errorJson` are JSON text. The page parses them, also JSON text
  inside them, and decodes leftover `\uXXXX`, then pretty-prints with colours. Text that is not JSON is shown as it is.
- Not read in the recording: what the payloads hold (collapsed), the 3 keys of errorJson, the run status names other
  than Failed.

What the page shows:

- Only **executor-level events** decide a node's status (anh Đua, 29 Dec 2026): a node is finished on
  `executor.completed` alone. Sub-events (`http.response`, an agent's own steps, anything else whose name holds
  "completed") stay in the timeline and the node's log but never mark a node finished or failed.
  Read as executor-level: `executor.invoked` / `executor.started` (start), `executor.completed` (finished),
  `executor.failed` / `faulted` / `error` / `errored` / `exception` / `timedout` / `timeout` / `cancelled` / `canceled` /
  `aborted` (failed), `executor.skipped`. Only `executor.invoked` and `executor.completed` were seen in a real run; the
  fail and skip names are guesses: **the backend should say what it sends when a node fails**.
- Each node of the open workflow gets a mark from its last executor-level event: green ✓ finished
  (`executor.completed`), red ✕ failed, pulsing red running (run not ended, last one `executor.invoked`), amber ■ did not
  finish (run ended, invoked but never completed), ↷ skipped, grey = not reached. When the run failed, the node of the
  last event and any node invoked but not completed count as failed. "×3" = the node ran 3 times (count of
  `executor.invoked`, sub-events not counted).
- A run with no `executor.*` event at all (another backend) falls back to the old reading: the last event whose name
  holds completed / succeeded / finished / failed / error / skipped.
- The same rule feeds the Trigger progress (only `executor.completed`, failed or skipped ends a node; a dotted event
  name that is not `executor.*` never does) and the `nodes.` suggestions from a run (docs/run-samples.md: outputs are
  read from `executor.completed` only).
- Edges between two nodes that both ran are green and thick; the others fade.
- **The run bar** (small, floating at the top of the canvas, like VS Code's run toolbar; drag it by ⠿): status,
  ⏸ pause / ▶ continue reading the run (↻ read again once it ended), ⟲ run again (triggers the same workflow with the
  inputs kept in Backend → Trigger, `wait=false`, and follows the new run), ■ stop watching (closes the run view; the
  run on the backend goes on), nodes finished / nodes and the time, the newest event (click it to open that node),
  ☰ Timeline, and a thin line at the bottom that fills with the finished nodes. No debugger steps: the backend has none.
- **Click a node** to open its popup next to it: **Timeline** (its events in time order), **Node** (status, how many
  times it ran, first and last event), **Input / output** (payload of its last `executor.invoked` and last
  `executor.completed`), **Error** (its failed events and the run's errorJson). Click an event to open its JSON.
  ☰ Timeline on the bar opens the same popup for the whole run (all events, triggerInputJson / outputJson, errorJson).
  The popup can be dragged by its head and resized by its corner; Esc closes it.
- The mouse wheel over the bar or the popup scrolls them and never zooms the canvas.
- Reading the run again does not rebuild the popup when nothing changed. New events are added at the end of the open
  timeline; the scroll position and the opened events stay.
- **Trigger** with "Show progress" and **Follow the run on the canvas** (on by default) closes the dialog as soon as the
  run id comes back and follows the run with the bar and the node marks. Untick it to keep the progress in the dialog.
- nodeKeys that are not on the canvas are listed ("Not on this canvas"), and the page warns when the run's
  workflowId is not the backend id linked to the open workflow.
- While the run is not finished (`runStatus` not final and no `endedAt`), the page reads the run again every polling interval (default 2 s)
  (Live box).
- Trigger with "Show progress" also counts finished nodes from `nodeEvents` when it asks for the run, so the red bar
  fills even when the events stream gives nothing.

## CORS (needed)

The page runs on GitHub Pages (`https://minhdua-coder.github.io`) or from disk (`file://`, Origin `null`), so every call is
cross-origin. Without CORS on the backend the browser blocks every call and the page shows
"Could not reach … the backend has to allow CORS for …". The backend has to:

- answer the preflight `OPTIONS` for `GET, POST, PUT` with `Access-Control-Allow-Origin` (the page origin, or `null`
  for a page opened from disk, or `*`), `Access-Control-Allow-Methods` and
  `Access-Control-Allow-Headers: Content-Type, Accept`;
- send `Access-Control-Allow-Origin` on the real answers too, the SSE stream included.

ASP.NET Core example:

```csharp
builder.Services.AddCors(o => o.AddPolicy("builder", p => p
    .WithOrigins("https://minhdua-coder.github.io", "null", "http://localhost:8080")
    .AllowAnyHeader().AllowAnyMethod()));
// …
app.UseCors("builder");
```

A page on `https://` calling `http://localhost` is allowed by Chrome, Edge and Firefox (localhost counts as
secure). Newer Chrome may ask once for permission to reach devices on the local network: allow it.

## What the page keeps

localStorage key `wf-backend-v1`: base URL, polling interval, initiatedBy, inputSchemaVersion, the "While it runs" choice, the last run id,
the backend id of each local workflow and agent, and the trigger inputs of each workflow. No token or key.
Unlink forgets a workflow's backend id; nothing is deleted on the backend. The page has no delete calls.

## Calls

The **Calls** section lists the last 30 calls with status and time, the request body, the answer, and
**Copy as curl**.

## Tested

With a mock backend (CORS on and off, and a run in the real GET run shape) in headless Chromium, page from `file://` and over `http://`.
Not run against the real backend yet.
