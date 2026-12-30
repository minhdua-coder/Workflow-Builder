# Share link

**🔗 Share** in the top bar packs the open workflow into one link. Open the link on another device (or another
browser) and the workflow loads there. No backend is involved.

## What is in the link

Everything in the workflow, the same data that is kept when the page reloads:

- nodes with their whole config, positions, names, port sides, `ctxFrom`
- edges with their labels, shape, colour, bends, blocks ("Block from here")
- groups, the view (pan / zoom), the id counters
- the agents that the workflow's Agent nodes point at (`meta.agentId`), as Agents tab JSON

Not in the link (decided by anh Đua, 30 Dec 2026: "tất cả những gì trong workflow không bao gồm environment"):

- environments: no definitions, no values, and the environment the workflow picked (`state.envId`) is dropped.
  `{{$key}}` stays as text in the nodes; on the other device pick or make an environment there.
- Backend settings (`wf-backend-v1`), AI settings (`wf-llm-v1`), run samples (`wf-run-samples-v1`), undo history.

An Agent node that points at an agent missing from the Agents tab is shared without that agent; the Share dialog
says how many.

## Format

```
<page address>#wf=<letter><base64url>
```

- The data sits after `#` (the URL fragment). Browsers never send it to the server, so GitHub Pages only sees the
  page address and nothing is uploaded or kept anywhere but in the link itself.
- `z`: the JSON compressed with `deflate-raw` (the browser's `CompressionStream`), then base64url.
  `j`: the JSON as it is, base64url (a browser without `CompressionStream`; such a link is about twice as long).
- The JSON: `{ app: "workflow-builder", v: 1, name, created, state, agents: [ … ] }`. A link with a higher `v`
  is refused with "made by a newer Workflow Builder, reload the page".
- Page opened from disk (`file://`): the link points at the GitHub Pages site
  `https://minhdua-coder.github.io/Workflow-Builder/`, because a `file://` address does not open on another device.

## Length

Measured 30 Dec 2026:

| Workflow | Link |
|---|---|
| 4 nodes, no agents | about 730 characters |
| 22 nodes, no agents | about 2,700 characters |
| 22 nodes + 7 agents (the AI Underwriting agents, about 12 KB each) | about 18,700 characters |

Over 8,000 characters the dialog warns that chat apps and mail clients may cut the link; **Download .txt** saves
the link as a file to send instead. Over about 1.9 million characters (more than an address bar takes) Copy is
switched off: use Export JSON.

## Opening a link

- At start-up, and when a `#wf=` link is pasted into a tab that already has the page open, the dialog
  **Open shared workflow** shows the name, counts and what happens to the agents. The fragment is taken off the
  address at once, so a reload does not ask again.
- **Open as new workflow** adds it to the workflow list as a new workflow and opens it. The workflow that was open
  is saved first and stays as it is, so nothing is overwritten. A name already in the list gets " (shared)".
  The view is fitted to this screen.
- Agents: an agent that is not here yet is added to the Agents tab. One that is here with the same content is left
  alone. One that is here with other content is kept as it is unless **Replace my copy with the one in the link**
  is ticked; then it is replaced and the Agent nodes of other workflows that use it follow it (like an Agents tab
  import).
- A link opened before on this device is noticed (a fingerprint of the link is kept on the workflow as
  `sharedKey`): the dialog offers **Open that one** next to opening it again as a new copy.
- A damaged, cut or foreign link gives a message and changes nothing: "the link is damaged or cut off",
  "this is not a Workflow Builder share link", "this browser cannot open compressed links".

## Tested

Round trip in jsdom with Node's `CompressionStream`: the 22-node workflow with 7 agents and a group opens on a
second, empty "device" with the same state (apart from the view, which is fitted) and the same export JSON;
agents added, kept and replaced; the link opened before; start-up link and pasted link; plain `j` links; cut and
foreign links. Not tried on a real phone, Safari or Firefox, or through real chat apps.
