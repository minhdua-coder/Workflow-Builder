# Agent node: result cache (`metadata.cache`)

> **New (29 Dec 2026), to be implemented by the backend.** The builder edits, exports, imports and checks the
> setting. No backend code exists yet and nothing was run. Key names and every choice marked **(builder's pick)**
> are the builder's; the backend follows them (the app defines the standard).

When the cache is on, an Agent node that gets **exactly the same input as an earlier run** does not call the model:
the backend looks up a key built from that input and returns the result it saved last time. Any change to the
agent, its version, the model settings, the filled-in prompt values, the files or the outputSchema gives another
key, so the agent runs again and the new result is saved.

This is a **result cache** on the backend. It is not the provider's prompt caching (Azure OpenAI caches the
repeated start of a long prompt by itself and bills it cheaper, but still runs the model every time); both can be
used together.

## In the workflow JSON

Only on Agent nodes, inside `metadata`. **Cache off = no `cache` key at all**, so workflows without the cache
export exactly as before.

```json
{
  "nodeId": "chk01-personal-info",
  "nodeType": "agent",
  "metadata": {
    "bindingMode": "reference",
    "agentId": "0f3c…",
    "agentRevisionNo": 3,
    "promptPaths": [{ "alias": "policy", "path": "global.policy" }],
    "filePaths":   [{ "alias": "document", "path": "context.file" }],
    "outputSchema": { "schemaId": "agent.output", "version": 1, "allowAdditionalFields": true, "fields": [] },
    "cache": { "enabled": true, "ttlSeconds": 86400 }
  }
}
```

| Key | Type | Meaning |
|---|---|---|
| `cache.enabled` | boolean | `true`. Written only when the cache is on (the key is left out when off). Read `false` as off. |
| `cache.ttlSeconds` | integer ≥ 1, or `null` | How long a saved result can be reused, counted from when it was saved. `null` = no expiry: kept until its key changes or the backend clears it. |

The panel offers 1 hour, 6 hours, 1 day (default), 7 days, 30 days, No expiry, or a custom number of seconds.
Validate flags a custom value that is empty, not a whole number, or below 1.

## The cache key

The key is a **SHA-256 of a canonical JSON** (keys sorted, no spaces, UTF-8) of the object below, built **after**
`{{ }}` variables, `{{$key}}` environment values and `nodes.<nodeId>.<field>` references are filled in, i.e. from
exactly what would be sent to the model. **(builder's pick)**

```json
{
  "v": 1,
  "agentId": "0f3c…",
  "agentVersion": 3,
  "model": { "provider": "AzureAIFoundry", "deployment": "gpt-…", "temperature": 0, "maxOutputTokens": 4000, "…": "every setting sent to the model" },
  "instructions": "sha256 of the agent's system prompt / instructions and knowledge as sent",
  "prompt": { "policy": { "…": "resolved value of each promptPaths alias" } },
  "files": [ { "alias": "document", "sha256": "…", "size": 482113, "mimeType": "application/pdf" } ],
  "outputSchema": "sha256 of the outputSchema as sent to the model"
}
```

| Part | Why it is in the key |
|---|---|
| `v` | version of this key format; raise it when the key changes, so old entries are simply never found again |
| `agentId` + `agentVersion` | the published version that actually runs (from `agentRevisionNo`, or the version the backend resolves when it is 0). A new version = new key, so editing and publishing an agent never returns stale answers |
| `model` | provider, deployment / model key, temperature and every other setting sent with the call |
| `instructions` | hash of the system prompt, knowledge and tool list as sent. Usually fixed by the agent version, but hashing what is sent also catches settings filled in at run time |
| `prompt` | each `promptPaths` alias with its **resolved value** (the object itself, canonical JSON), not the path text. Two runs with different data at the same path give different keys |
| `files` | for each `filePaths` alias, a hash of the **bytes**, plus size and mime type. Not `fileId`: a new run makes a new `fileId` for the same document, which would never hit. A list of files keeps its order |
| `outputSchema` | the schema the result must follow; another schema needs another answer |

Not in the key: `nodeId`, `displayName`, `workflowId`, `runId`, `executionId`, time, `initiatedBy`.

### Scope: shared across workflows and runs, per tenant (builder's pick)

The key has no `workflowId`, so the same agent with the same input reuses one result in any workflow and any run.
This gives the most hits (for example the same CHK01 agent in a test workflow and in the real one) and is safe,
because the key already holds everything the answer depends on. The backend should still separate entries by
**tenant / environment** (put the tenant id in the storage key prefix, not in the hash input), so data never
crosses between customers or between test and production.

If a workflow must not share results, the backend can later add `"scope": "workflow"` to `cache`; not needed now.

## What is stored

Store one entry per key:

| Field | Meaning |
|---|---|
| `key` | the hash above (plus tenant prefix) |
| `output` | the node's **final output** exactly as it is passed to the next node (the object that matched the outputSchema, or `{ "text": "…" }` without one). Not the streaming chunks, not the raw provider answer |
| `usage` | tokens of the call that made it (for reports: saved tokens on a hit) |
| `createdAt`, `expiresAt` | `expiresAt = createdAt + ttlSeconds`, or `null` for no expiry |
| `sourceRunId`, `sourceNodeId` | the run and node that made it, for tracing |
| `agentId`, `agentVersion` | to clear entries of one agent (see below) |

Storage is the backend's choice (a SQL table, Redis, Blob). Uploaded files are not stored again: only their hash
is part of the key.

## How a run uses it

1. Fill in the prompt values and files as usual, build the key.
2. If the node has `cache.enabled` and the run is not bypassing the cache: look up the key. An entry that exists and
   has not expired (`expiresAt` is null or in the future) → use its `output`, **do not call the model**, mark the
   node as finished with a cache hit (below).
3. Otherwise call the model. When the call succeeds **and** the output is valid against the outputSchema, save
   (or replace) the entry with the node's `ttlSeconds`.
4. The node's output, `globalOutputs` and `nodes.<nodeId>.<field>` work the same on a hit and on a real call: later
   nodes cannot tell the difference.

Two runs with the same key at the same time may both call the model; the second save simply replaces the first.
No lock is needed. **(builder's pick)**

### Never saved

- a failed call, a timeout, a cancelled run, a guardrail / content-filter refusal;
- an output that does not match the outputSchema (also when a repair retry is still running);
- output from a node whose files could not all be read (a missing or unreadable file is an error, not a result).

## Bypass for one run

`POST /workflows/{workflowId}/trigger` takes an optional **`bypassCache: true`** in its body (beside `inputs`,
`inputSchemaVersion`, `initiatedBy`). Then no Agent node reads the cache in that run, every one calls the model,
and nodes with the cache on **save the new result** (it replaces the old one). Left out or `false` = normal.
The Backend dialog sends it when **Bypass cache** is ticked in Trigger.

## Run events and the run result

On a hit, send the node's finished event as usual with `cacheHit: true`, for example

```json
{ "type": "NodeCompleted", "nodeId": "chk01-personal-info", "status": "Succeeded", "cacheHit": true,
  "cache": { "hit": true, "createdAt": "2026-12-29T03:20:11Z", "expiresAt": "2026-12-30T03:20:11Z", "sourceRunId": "…" } }
```

A real call sends `cacheHit: false` (or leaves it out). The node's entry in `GET /workflow-runs/{runId}` carries the
same `cacheHit` and `cache` fields, so a run can show which results were reused and from when.
The Backend dialog counts hits while it follows a run ("3/5 nodes · 60% · 2 from cache"); it reads `cacheHit: true`,
`cache.hit: true`, or an event name that contains `cachehit`.

## Clearing

Entries expire by `ttlSeconds`. Publishing a new agent version needs no clearing (new key). Useful later, not
needed now: an admin call `DELETE /agents/{agentId}/cache` that removes every entry of one agent.

## Open questions for the backend

- Where the agent's version comes from when `agentRevisionNo` is 0 (latest published?): the key must use the
  version that really runs.
- Whether `temperature` above 0 should still be cached. The builder's pick: yes, the user turned the cache on to
  get the same answer back for the same input.
