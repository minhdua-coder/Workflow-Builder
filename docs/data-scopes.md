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
* **Off**: the `outputSchema` key is left out of the JSON. The node's output is then only `{ "text": "…" }`, so the next node can read `context.text` and Validate reports any other `context.*` name.
* On import, a node without `outputSchema` (or with `null`) is off. The same applies when the key is removed in the Node JSON editor.
* Workflows already saved in the browser stay on with the schema they have.
* The fields are kept in the browser while the switch is off and return when it is switched on. They are not in the exported JSON, so they do not survive export and import.
* Choosing an agent, or changing its `OutputSchema`, updates the fields but never changes the switch.

### Structure
`metadata.outputSchema` is a list of fields, **not** a JSON Schema. When it is present the node runs in structured mode: the answer is parsed as a JSON object, validated against the schema, and a JSON Schema is appended to the prompt.

```json
"outputSchema": {
  "schemaId": "agent.output",
  "version": 1,
  "description": "optional",
  "allowAdditionalFields": true,
  "fields": [
    { "name": "overallStatus", "type": "string", "required": true },
    { "name": "customers", "type": "array", "required": true,
      "items": { "name": "item", "type": "object", "fields": [
        { "name": "customerId", "type": "string", "required": true } ] } },
    { "name": "summary", "type": "object", "fields": [
        { "name": "total", "type": "integer" } ] }
  ]
}
```

| Root key | Rule |
|---|---|
| `schemaId` | required, 1–120 characters: letters, digits, `.` `_` `:` `-` |
| `version` | required, whole number ≥ 1 |
| `description` | optional |
| `allowAdditionalFields` | default `false` at the root |
| `fields` | list of fields. `[]` together with `allowAdditionalFields: true` is the smallest form (any object) |

| Field key | Rule |
|---|---|
| `name` | required; starts with a letter or `_`, at most 64 characters: letters, digits, `_` `-` (no dot) |
| `type` | `string`, `number`, `integer`, `boolean`, `object`, `array`, `any` |
| `required`, `sensitive`, `description` | optional; `sensitive` masks the value in logs and events |
| `fields`, `allowAdditionalFields` | type `object` only; `allowAdditionalFields` defaults to `true` here |
| `items` | type `array` only: one field that describes the elements. Without `items`, or with items of type `any`, OpenAI rejects the schema (`schema must have a 'type' key`) |

There is no `enum`, `format`, `minimum` / `maximum` or nullable type. Validate, the node panel and the agent editor report broken rules. A field with an invalid name is shown, never renamed.

Older data had the element fields of an array in `fields` on the array itself. It still loads and is exported as `items` of type `object`. The builder uses the same `items` form for arrays in Start's `inputSchema`; the naming and item type checks apply to the Agent node only.

### Agent `OutputSchema` → node `outputSchema`
The agent's `OutputSchema` is a JSON Schema and is only read, never changed. The conversion runs when an agent is chosen or its GUID typed, when the agent's schema changes (after leaving the text box), on agent import, on workflow import when the agent exists in the Agents tab, when the Node JSON editor points the node at another agent, and with **Re-sync now**.

| Agent (JSON Schema) | Node |
|---|---|
| `properties.x` | `fields[]` entry with `name: "x"` |
| `required: ["x"]` | `required: true` on that field |
| `type` | `type`; `["string","null"]` → `string`; `integer` + `number` → `number`; no type or several types → `any` |
| `description` | `description` |
| `additionalProperties` true / false / a schema | `allowAdditionalFields` true / false / true. Absent: the node keeps its own value |
| nested object | `type: "object"` + `fields` |
| `items` | `items` (named `item`), also for simple types and lists of lists |
| `$ref` to `$defs` / `definitions`, `allOf` | resolved; a recursive reference stops at the first repeat |
| `anyOf` / `oneOf` | with `null`: the other alternative. Several objects: fields merged, required only if every shape requires them. Otherwise `any` |
| `{name, strict, schema}`, `{type: "json_schema", json_schema: {schema}}` | the schema inside is used |
| already in the node structure (`fields: […]`) | taken over as it is, including `schemaId`, `version`, `sensitive` |
| `enum`, `const`, `format`, `pattern`, `minimum`, `default`, null allowed, … | no place in the node: listed under **Not carried over** |
| *(no counterpart)* `schemaId`, `version`, `sensitive` | the node's own values are kept; `sensitive` by field path |

If the agent's schema is not an object at the top level (for example a list), the node keeps its own fields and the panel says so.

## Placeholders (HTTP node only)
`{{global:x}}`, `{{input:x}}`, `{{context:x}}`, `{{secret:x}}`; `{{global.x}}` and `{{context.x}}` also work, including in `url` (path and query only). There is no `{{item:..}}` placeholder.

## What the builder checks (Validate, and a hint in the Export dialog)
* `global.x` / `{{global:x}}` that no Start input field, `executionId` or earlier `globalOutputs` defines.
* `context.x` that is not in the output of the previous node (Set Variable mappings, or an Agent's closed output schema when it is on).
* `globalOutputs` inside a Loop body; names equal to `executionId` or a Start input field, the `input` prefix, duplicates, or a missing `sourcePath`.
* Agent `promptPaths` entries without an `alias` or a `path`, and duplicate aliases.
* Agent `outputSchema` (when it is on): `schemaId`, `version`, field names, duplicate fields, arrays without an item type, and an empty schema that does not allow additional fields.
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
