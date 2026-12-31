# Activity log

Every change made on the page is written down, so that the record can be read later (by a person or by
🔍 AI Review) to see what was changed, when and by whom. The code is in `js/activity-log.js`. Nothing here
changes the exported workflow JSON, and nothing is sent anywhere: the log stays in this browser.

Open it with **📝 Log** in the top bar.

## What is logged

| Where | Entry type | Notes |
|---|---|---|
| Canvas and panels | `node.add`, `node.add-many`, `node.delete`, `node.edit`, `node.note` (docs/node-note.md), `node.resize`, `node.move`, `edge.connect`, `edge.delete`, `edge.edit`, `edge.block`, `edge.label`, `edge.style`, `edge.reshape`, `group`, `workflow.env`, `workflow.edit` | One entry for each Undo step (docs/undo.md): one drag, one click, one stretch of typing in a field. The type is the main change; `cats` lists every kind of change in the step. |
| Undo / Redo | `undo`, `redo` | What the Undo or Redo changed back. |
| Arrange, Reset | `arrange`, `workflow.reset` | |
| Paste curl | type from the change, source `curl` | |
| AI edit Apply / AI Review Apply | type from the change, source `ai-edit` / `ai-review` | |
| Workflows | `workflow.create`, `workflow.import` (source `import` or `share`), `workflow.duplicate`, `workflow.rename`, `workflow.delete` | A delete goes to the global log, and the deleted workflow's own log is removed with it. |
| Agents tab | `agent.create`, `agent.edit`, `agent.delete` | Global log. Checked 1.2 s after the last save, so a stretch of typing is one entry. |
| Environments tab | `env.create`, `env.edit`, `env.delete` | Global log. **Keys only**: a value change says `value changed`, never the value. |
| Backend calls that change something | `backend.workflow.<verb>`, `backend.agent.<verb>` (`create`, `update`, `draft`, `publish`, `review`, `trigger`, …) | Method, path and the result (`ok`, the HTTP status, `failed`). No body, no answer, no base URL. GET calls are not logged. |

Not logged: pan, zoom, Fit, opening a workflow, Validate, Export, Copy, the Backend / AI settings, and following an
agent's OutputSchema in Agent nodes (that is not an undo step either).

Moves of the same nodes less than 8 s apart are merged into one `node.move` entry (first position → last position).

## One entry

```json
{
  "id": "a…",
  "at": "2026-12-30T10:40:50.123Z",
  "type": "node.edit",
  "source": "user",
  "label": "Edited \"HTTP 1\": meta.url, meta.headers[0]",
  "wf": "wf-…", "wfName": "AI Underwriting Checklist",
  "cats": ["node.edit"],
  "targets": [{"kind": "node", "id": "http-1", "name": "HTTP 1"}],
  "changes": [
    {"kind": "node", "op": "edit", "id": "http-1", "name": "HTTP 1", "path": "meta.url", "before": "", "after": "https://x.com/api?api_key=•••"}
  ],
  "more": 0
}
```

- `source`: `user`, `ai-edit`, `ai-review`, `curl`, `import`, `share`.
- `changes[].kind`: `node`, `edge`, `group`, `workflow`, `agent`, `env`, `backend`. `op`: `add`, `remove`, `edit`, `move`,
  `rename-id` (a nodeId change: same type and place, new id), or the HTTP method for `backend`.
- `path` uses the app's own names inside the browser (`meta.url`, `meta.headers[0]`, `name`, `sides`), not the exported
  names (`metadata.url`, `displayName`). Edges: `blocked`, `style`, `lbl`, `points`, `route`.
- `before` / `after`: the value as short text (at most 160 characters, then `… (N chars)`). Missing = the value did not
  exist on that side.
- At most 30 change rows per entry; `more` counts the rest.

## Secrets

- Environment **values** are never in the log; only their keys, on / off and "value changed".
- `{{$KEY}}` placeholders are kept as they are (they hold no secret).
- A value under a key or header name that looks secret (`Authorization`, `api key`, `token`, `secret`, `password`,
  `cookie`, `credential`, `signature`, `subscription-key`, …) is shown as `•••`, unless it is only `{{$KEY}}` placeholders
  (with an auth word such as `Bearer`).
- Text that looks like a token is masked wherever it is: `Bearer …`, JWTs (`eyJ…`), Databricks `dapi…`, `sk-…`,
  GitHub `ghp_…`, Slack `xox…`, AWS `AKIA…`, Google `AIza…`, and secret-looking query values (`?api_key=…`, `&sig=…`).
- Request bodies and answers of backend calls are not logged.

This is a best effort: a secret typed as plain text into an ordinary field (for example a token pasted into a prompt)
can still end up in the log. Use environments (`{{$KEY}}`) for secrets.

## Where it is kept

localStorage `wf-activity-v1`: `{v:1, items:{<workflow id>:[entries…], "_global":[entries…]}}`, oldest first.
At most 500 entries per workflow (and for the global log), about 1.5 MB in all: the oldest entries of the largest log
go first. When the browser's storage is full, the older half is dropped; if it still fails, the log is kept while the
page is open and a message says so (Export it from 📝 Log).

## The 📝 Log dialog

- **This workflow** / **Agents, environments, deleted workflows** / **Everything**.
- Filter by action (`node` = every `node.*`, or one type), by who did it, and by text (label, ids, names, fields, values).
- Click an entry to see its changes (what, field, before, after) and **Show** buttons that select and centre the node.
- **Export JSON** downloads the entries shown: `{app, kind:"activity-log", version:1, exportedAt, scope, workflow, note, entries}`.
- **Copy text** copies them one per line (the same text AI Review gets).
- **Clear** (click twice) deletes the log shown.

## AI Review

The 🔍 AI Review panel has **Include recent changes: last N entries from 📝 Log** (off by default, N = 30, 1–100).
When it is on, the newest entries of the open workflow's log are added to the prompt, newest last, as text
(at most about 6000 characters), so the model can tell which edit may have broken a reference. The setting is kept
in localStorage `wf-activity-pref-v1`.
