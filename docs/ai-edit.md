# AI edit: change a node with a prompt

The node panel has an **AI edit** section (above Node JSON). Type what should change in this node, click
**Send to AI** (or Ctrl+Enter), look at the change, then **Apply** or **Discard**.

The page talks to an LLM through the local forwarding service of PowerTools
(`minhdua-coder/PowerTools`, `npm start` or `service/start.bat`), which forwards to Azure AI Foundry. The Azure
endpoint, key and model live only in that service's `config.env` / `.env`. This page sends no key and keeps none.

## Settings per node (AI edit → LLM service for this node)

Every node has its own settings. They are kept with the node in the workflow, in this browser (`n.llm`, like
`ctxFrom`): they follow Undo / Redo, Duplicate, copy / paste and the Workflows library, and they are **not** in the
exported workflow JSON (Import JSON starts without them).

| Setting | Default | Meaning |
|---|---|---|
| Service address | empty = the default address | Only `http://localhost:<port>` or `http://127.0.0.1:<port>` is accepted, so the workflow is never sent to another machine by mistake. |
| Make default | | Makes the typed address the default for every node that has no address of its own (default of the default: `http://localhost:47821`, kept in localStorage `wf-llm-v1`). |
| Test | | Sends `{"messages":[]}` to this node's address. The service answers 400 ("Thiếu messages") without calling Azure, which shows that it runs and allows this page. Azure itself is checked on the first real prompt. |
| Instructions for this node | empty | Sent with every prompt of this node (for example "write displayName in Vietnamese"). |
| Send the spec of the node type | on | Adds the node type's spec from `docs/` (for example `node-if-else.md`) and `node-references.md`, at most 14,000 characters each. |

Kept in localStorage `wf-llm-v1`: the default address and the last prompt of each node (per workflow, the newest
300). The prompt box opens with the node's last prompt. The section's title shows "· own settings" when the node has
any.

## The request

Same contract as PowerTools `js/core/foundry.js` (mode `service`):

```
POST http://localhost:47821/api/chat
Content-Type: application/json

{"messages":[{"role":"system","content":"…"},{"role":"user","content":"…"}]}
```

The answer is streamed as Chat Completions chunks (`data: {"choices":[{"delta":{"content":"…"}}]}`), or comes as one
JSON object. The service refuses bodies over 1 MiB; the page stops at 900 KB and says so.

The user message holds, in this order:

1. the prompt;
2. the node's instructions, when set;
3. the node type (label and `nodeType`);
4. the node's current JSON, exactly as Export writes it (`nodeToJson`);
5. the empty template of its type: the same node with default metadata, so the model sees every key;
6. the variables the node can read (the same list as the autocomplete: `global.*`, `context.*`, `nodes.<nodeId>.*`,
   including fields seen in the last run);
7. the spec (when ticked);
8. the workflow JSON (`buildDefinition`, without the viewport and edge Appearance). Above 350,000 characters only node
   ids, types and names are sent, plus the edges.

The system message asks for one JSON object: `{"node": <full node object>, "notes": "<short explanation>"}`, keeping
`nodeType`, `nodeCode` and `position`, keeping `nodeId` unless the prompt asks to rename it, changing only what the
prompt needs, and naming in `notes` anything that would also need a change elsewhere (other nodes, edges). Text,
JSON and specs after the prompt are marked as data, not instructions.

## Checking and applying

- The answer may be bare JSON or inside a ```` ```json ```` fence. A bare node object (without the `node` wrapper)
  is accepted too.
- Refused: no JSON object, no `metadata` object, another `nodeType`, a new `nodeId` that is invalid or already used.
- `position` and `nodeCode` are always kept as they are.
- The change is shown as a line diff of the node JSON before and after, as Apply will leave it (keys the app does
  not know are dropped and listed as a warning; a renamed nodeId is shown as a warning).
- If the node was edited while waiting, Apply is refused: send the prompt again.
- Apply goes through the same code as the Node JSON editor (`applyNodeJson`): the same checks, the same handling of
  aliases, Agent schema, nodeId rename. It is one Undo step.
- Only the selected node changes. The model cannot add nodes or edges; it says so in its notes when that would be
  needed.
- Nothing is added to the exported workflow JSON.

## CORS / which pages may call the service

The service only answers pages listed in its `ALLOWED_ORIGINS` (PowerTools `serve.js`):

- GitHub Pages (`https://minhdua-coder.github.io`) is allowed by default. Chrome may ask to allow access to the
  local network the first time. Safari usually blocks `http://localhost` from an `https` page.
- A page opened from disk (`file://`) sends `Origin: null`, which the service refuses. Either open the GitHub Pages
  version, serve the folder from `http://localhost:<port>` and add that origin to `ALLOWED_ORIGINS`, or add `null`
  to `ALLOWED_ORIGINS` (then any page opened from disk can send prompts through the service; it still cannot read
  the key).
- When the page is refused, the browser reports only a network error, so the message names both causes: the service
  is not running, or this page's origin is not allowed.

## Tested

With PowerTools `serve.js` (`createService`) on port 47821 and a fake Azure endpoint that streams SSE, in headless
Chromium: Test (no model call), prompt and context sent, per-node address and instructions (not exported, Undo, Duplicate), diff, unknown keys warned, notes shown, Apply, Undo / Redo,
prompt kept per node, refused answers (type change, non-JSON, duplicate id), a page origin not allowed, a page from
`file://`. Not tested against the real service with Azure AI Foundry, in Firefox, Safari or on a phone.
