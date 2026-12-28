# Environments (`{{$key}}`)

Environments work like Postman's: each one has a name and a list of variables (key, value, on / off), for example
`Dev` with `baseUrl = https://dev.api.example.com` and `Prod` with `baseUrl = https://api.example.com`.

**Backend: nothing to do.** The builder fills in `{{$key}}` itself when the workflow is exported, so the exported JSON
holds plain values and never a `{{$…}}` placeholder (unless the builder could not fill one in, see below).

## Where things are kept

| What | Where | In the exported workflow JSON? |
|---|---|---|
| The environments and their variables | This browser only, localStorage key `workflow-builder-envs-v1` | No |
| Which environment a workflow uses | Saved with the workflow in the browser (`state.envId`), picked in the top bar | No |

So environments do not travel with a workflow. To move them to another browser, use **Export JSON** / **Export all**
in the Environments tab and **Import JSON** there.

Picking an environment is part of undo / redo. Edits in the Environments tab are not (like the Agents tab).
**Reset** keeps the workflow's environment (like its name). A new or imported workflow starts with no environment.
**Duplicate** copies the pick.

## Writing a variable

Write `{{$key}}` in any text of any node: HTTP URL, header, body, query value, Agent prompt or file path, Tool
argument, Set Variable value, and so on. Spaces inside are allowed: `{{ $key }}`. A key starts with a letter or `_`
and then has letters, digits, `_`, `.` or `-`.

It is not the same as the other placeholders:

| Placeholder | Filled in by | When |
|---|---|---|
| `{{$baseUrl}}` | the builder (this page) | at export, from the picked environment |
| `{{global:x}}`, `{{context:x}}`, `{{nodes:<nodeId>.x}}` | the backend | while the workflow runs (docs/data-scopes.md, docs/node-references.md) |
| `{{secret:x}}` | the backend | while the workflow runs, from the backend's own secrets |

Autocomplete: type `{{$` in any text field of the node panel (also fields that suggest nothing else, such as header
names, Set Variable values or If/Else values) to see the keys of the picked environment with their values (or the keys
of every environment, and which one has them, when none is picked). After `{{` the list offers `$…`. When nothing can be
suggested, one grey row says why (no environment picked, the environment has no variables, no key matches).

## Colours and the value popover (node panel)

In every text field of the node panel, each `{{$key}}` (braces included) is drawn in colour on a soft rounded background, like Postman (UI only, nothing is saved in the workflow):

| Colour | Meaning |
|---|---|
| green | defined in the workflow's environment, filled in on export |
| amber | in the environment but switched off, not filled in |
| red | not defined, or the workflow has no environment (or a deleted one) |

Hover a mark (or click / tap it) to see the environment and the value. The value can be changed there and is saved in
that environment as you type; a missing key can be added (**Add to "…"**) and a switched-off one turned on. These are
edits of the environment, like the Environments tab: they are not undo steps of the workflow. Esc closes the popover.

## What Export does

The Export JSON dialog has the option **Fill {{$…}} from "<environment>"** (on by default, remembered with the other
export options in `wf-export-opts` as `env`). It applies to what the dialog shows, **Copy JSON** and **Download .json**.

- Every `{{$key}}` in every string of the JSON (and in object keys) is replaced by the value, as text.
  `"timeout": "{{$t}}"` with `t = 30` gives `"timeout": "30"`, a string. Values are put in as they are: a value that
  itself holds `{{$other}}` is not filled in again.
- **Lists and objects keep their type** (added 25 Dec 2026). When a string is **only** `{{$key}}` (spaces around it
  allowed, nothing else) and the value is written as JSON that starts with `[` or `{` (a list or an object), the parsed
  value goes in, with no quotes around it. Details below.
- Numbers, `true` / `false`, `null` and `"quoted"` values stay text, as before (`"30"`, `"true"`), so that an id, a port
  or a header value never changes type. Only lists and objects are typed.

### Lists and objects (`["a","b"]`, `{"k":1}`)

With `codes = ["A01","B02",3]` and `opts = {"lang":"vi"}` in the environment:

| Field in the node | In the exported JSON |
|---|---|
| `"{{$codes}}"` | `["A01","B02",3]` (a real list) |
| `"{{ $opts }}"` | `{"lang":"vi"}` (a real object) |
| `"codes: {{$codes}}"` (other text around it) | `"codes: [\"A01\",\"B02\",3]"` (text, as before) |
| any field, value `a,b,c` (not JSON) | `"a,b,c"` (text; there is no splitting at commas) |
| any field, value `[a,b]` (starts like JSON but is not valid JSON, the strings need double quotes) | `"[a,b]"` (text) |

**`in` / `notIn` conditions** (Filter and Conditional Split). Their value is a list written with commas, and each item
between commas counts on its own. An item that is only `{{$key}}` with a JSON list value is replaced by the items of
that list, so the condition gets one flat list:

| Value typed in the condition | Exported `value` |
|---|---|
| `{{$codes}}` | `["A01","B02",3]` |
| `X99,{{$codes}}` | `["X99","A01","B02",3]` |
| `{{$txt}}` with `txt = a,b,c` | `["a,b,c"]`, one item (Validate warns) |

In general: inside any list of the JSON, an item that is only `{{$key}}` with a JSON list value is replaced by that
list's items (it is not nested). With a JSON object value, the item becomes that object.

**Validate** warns when a field holds only `{{$key}}` and its value starts with `[` or `{` but is not valid JSON, and
when an `in` / `notIn` condition is only `{{$key}}` and the value is not a JSON list. The value popover in the node
panel says how the value will go in (a list of n items, an object, or text).
- A variable that is switched off counts as not defined. When a key is listed twice, the first row is used and the
  editor marks the second.
- **Not filled in, export is not blocked:** a key that the environment does not define, or a workflow with no
  environment (or one whose environment was deleted), keeps `{{$key}}` as text in the JSON. The dialog says which
  keys were left, Copy says so in its message, and **Validate** lists each one on its node.
- Option off: every `{{$key}}` stays as it is, for example to share the workflow without the values.

The per-node JSON editor in the node panel shows the node as it is stored, with `{{$key}}` unfilled.

## ⚠ Secrets

Filled-in values are plain text in the exported file. Anything secret put in an environment ends up in that file
(and in the clipboard). For secrets the backend keeps, use `{{secret:name}}` instead.

## Environment JSON (import / export)

Postman's environment format, so Postman exports can be imported as they are:

```json
{
  "id": "env-my1d3chgcvyd",
  "name": "Dev",
  "values": [
    { "key": "baseUrl", "value": "https://dev.api.example.com", "type": "default", "enabled": true }
  ],
  "_postman_variable_scope": "environment"
}
```

Import also takes an array of these, `{ "environments": [ … ] }`, and `values` written as an object
(`{ "name": "Dev", "values": { "baseUrl": "https://…" } }`). An environment with the same `id` as an existing one
replaces it; deleting an environment and importing it again with the same `id` reconnects the workflows that picked it.
