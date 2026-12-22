# Workflow data scopes (as implemented by the backend)

Source: review of `WORKFLOW_NODE_REFERENCE.md:61-72`, `DataScope.cs` and the controller executor (`…ControllerExecutor.cs:270-273`).
The conclusions come from reading the docs and code, **not from running a workflow**.

There are **two** data scopes — `global` and `context`.

```
global.*  (= input.*)  : whole run; written by Start/trigger + globalOutputs (never inside a Loop body)
context.* (default)    : output of the node right before; replaced after every node
loop body entry        : context = { currentItem, currentIndex, accumulator? }
```

| Scope | Contents | Lifetime | Written by |
|---|---|---|---|
| `global` | trigger input (overrides `Start.inputDefaults`), `executionId`, fields exported with `globalOutputs` | the whole run | Start/trigger and `globalOutputs[]` only |
| `context` | output of the node immediately before | until the next node finishes | every node (its output) |

* `input.*` is only an old alias of `global.*` (it is not read-only and not a separate scope).
* `$.data…` is JSONPath syntax, not a scope. `$.global.x` is valid.
* **Set Variable** is a mapping node: `mappings[]` `{ targetField, sourcePath | literal }` build a **new output** that becomes the context of the next node. It does not write to global. To keep a value, use `globalOutputs` (allowed on Set Variable and HTTP).
* **Loop** has no scope of its own. The first node of the body gets `context = { itemAlias, indexAlias, accumulator? }` (defaults `currentItem`, `currentIndex`); `global` is untouched. Output: `results[]`, plus `accumulator` for Reduce / DoUntil. Loops cannot be nested.
* **Filter** uses the alias `item` only to evaluate its conditions.
* Node output by id (`nodes.<id>.output`) does **not** exist yet; use `globalOutputs` to carry a value forward.

## Rules and errors
* `globalOutputs` is not allowed in a Loop body.
* `globalOutputs[].name` must not be `executionId` or a field of `Start.inputSchema` (reserved names such as `item`, `index`, `$`, `_` are not checked yet).
* A missing path in `globalOutputs` fails the node with `GLOBAL_EXPORT_SOURCE_MISSING`; a missing path in an Agent's `metadata.promptPaths` fails with `NODE_EXECUTION_FAILED`. Unset values are never silently `null` / empty.

## Agent `promptPaths`
`promptPaths` is part of the Agent node's `metadata`; each entry has an `alias` and a `path`:

```json
"metadata": {
  "agentId": "…",
  "promptPaths": [
    { "alias": "policyNumber", "path": "global.policyNumber" },
    { "alias": "documents", "path": "context.documents" }
  ]
}
```

* Older workflows had a list of plain path strings beside `metadata`. The builder still reads them and exports the new shape. The alias is the last name of the path (`global.policyNumber` → `policyNumber`), numbered when it is already taken (`id`, `id_2`).
* On import `promptPath` is accepted as another spelling; the export always writes `promptPaths`.
* Entries without a `path` are not exported.

## Agent `outputSchema` (optional)
`metadata.outputSchema` can be switched on or off per Agent node (**Include outputSchema** in the panel).

* **On** (default for a new node): the schema is exported and its fields are the known `context.*` of the next node.
* **Off**: the `outputSchema` key is left out of the JSON. The next node's `context.*` fields are then unknown, so Validate does not report them and autocomplete has no field names to suggest.
* On import, a node without `outputSchema` (or with `null`) is off. The same applies when the key is removed in the Node JSON editor.
* Workflows already saved in the browser stay on with the schema they have.
* The fields are kept in the browser while the switch is off and return when it is switched on. They are not in the exported JSON, so they do not survive export and import.
* Choosing an agent, or changing its `OutputSchema`, updates the fields but never changes the switch.

## Placeholders (HTTP node only)
`{{global:x}}`, `{{input:x}}`, `{{context:x}}`, `{{secret:x}}`; `{{global.x}}` and `{{context.x}}` also work, including in `url` (path and query only). There is no `{{item:..}}` placeholder.

## What the builder checks (Validate, and a hint in the Export dialog)
* `global.x` / `{{global:x}}` that no Start input field, `executionId` or earlier `globalOutputs` defines.
* `context.x` that is not in the output of the previous node (Set Variable mappings, or an Agent's closed output schema when it is on).
* `globalOutputs` inside a Loop body; names equal to `executionId` or a Start input field, the `input` prefix, duplicates, or a missing `sourcePath`.
* Agent `promptPaths` entries without an `alias` or a `path`, and duplicate aliases.
* Set Variable mappings without a `targetField`, with an invalid or duplicate `targetField`, or without a value.

Open points: whether `literal` is the real key for constants, and whether other nodes (Agent, Tool, Filter) accept `globalOutputs`.

## Scope viewer in the builder (UI only)
Clicking a node (except Start / End) shows **"Data scopes — what this node can read"** in its panel: the `global.*` names that exist at that point (executionId, Start input fields and defaults, `globalOutputs` of every earlier node) and the `context.*` fields of the node(s) right before it (Agent `outputSchema` when it is on, Set Variable mappings, Filter `outputVariable`, Loop `currentItem` / `currentIndex` or `results`; HTTP / Tool outputs are unknown). Click a row to copy its path. On the canvas the previous node is outlined blue (context source) and nodes that export globals are outlined orange/dashed. This is computed from the graph and is never written to or read from the exported / imported JSON.

## Variable autocomplete in the builder (UI only)
* **Inside `{{ }}`** (HTTP `url`, header values, `body`, and the HTTP Node JSON editor): typing `{{` lists the variables the node can read; the pick is inserted as `{{global:x}}` / `{{context:x}}` and closed when needed. Typing `global.` keeps the dot form, `input:` lists the same names as `global`, and `secret:` only inserts the prefix (the builder does not know the secret names).
* **Fields that are one variable**: `queryBindings`, `argumentBindings`, `promptPaths[].path`, `collectionPath` (Loop, Filter), `expressionPath`, `mappings[].sourcePath`. The list opens when an empty field is focused or while typing, and inserts the plain path (`global.x`, `context.x`; a leading `$.` is kept). Literal constants get no suggestions.
* `globalOutputs[].sourcePath` suggests the node's own fields (Set Variable only; HTTP responses are unknown). Filter condition `path` suggests the fields of one element when the list comes from a schema.
* Keys: ↑ / ↓, Enter, Tab, Esc; Ctrl+Space (or ↓ in a one-line field) opens the list.
* Children of objects are listed as `a.b`. Whether the backend resolves nested names in the colon form (`{{global:a.b}}`) has not been checked.
