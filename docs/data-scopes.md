# Workflow data scopes (as implemented by the backend)

Source: review of `WORKFLOW_NODE_REFERENCE.md:61-72`, `DataScope.cs` and the controller executor (`…ControllerExecutor.cs:270-273`).
The conclusions come from reading the docs and code, **not from running a workflow**.

There are **two** data scopes — `global` and `context` — plus `nodes.<nodeId>.<field>`, which reads the output of any earlier node by its `nodeId` ([node-references.md](node-references.md)).

```
global.*  (= input.*)  : whole run; written by Start/trigger + globalOutputs (never inside a Loop body)
context.* (default)    : output of the node right before; replaced after every node
after a Switch         : context = the context the Switch received + matchedCase   (agreed target, see "Switch output")
after an If/Else       : context = the context the If/Else received, unchanged      (see node-if-else.md)
after a Cond. Split    : context = { items, firstItem } of that branch only          (new node, see node-conditional-split.md)
after a Merge          : context = { <alias>: output of that branch, or null when it did not run }  (new node, see node-merge.md)
loop body entry        : context = { currentItem, currentIndex, accumulator? }
nodes.<nodeId>.*       : output of any node that ran before, by nodeId; kept for the whole run  (new, see node-references.md)
```

| Scope | Contents | Lifetime | Written by |
|---|---|---|---|
| `global` | trigger input (overrides `Start.inputDefaults`), `executionId`, fields exported with `globalOutputs` | the whole run | Start/trigger and `globalOutputs[]` only |
| `context` | output of the node immediately before | until the next node finishes | every node (its output) |

* `input.*` is only an old alias of `global.*` (it is not read-only and not a separate scope).
* `$.data…` is JSONPath syntax, not a scope. `$.global.x` is valid.
* **Set Variable** is a mapping node: `mappings[]` `{ targetField, sourcePath | literal }` build a **new output** that becomes the context of the next node. It does not write to global. To keep a value, use `globalOutputs`.
* **Loop** has no scope of its own. The first node of the body gets `context = { itemAlias, indexAlias, accumulator? }` (defaults `currentItem`, `currentIndex`); `global` is untouched. Output: `results[]`, plus `accumulator` for Reduce / DoUntil. Loops cannot be nested.
* **Filter** uses its `itemAlias` (default `item`) only in its own conditions: `item.status`; see [Condition paths](#condition-paths-and-itemalias-filter-and-conditional-split). Its output is the filtered list plus `firstItem`; see [Filter output](#filter-output-limit-and-firstitem).
* **Switch** passes its context on and adds `matchedCase`; see [Switch output](#switch-output-matchedcase).
* **If/Else** checks its conditions and passes its context on unchanged to the `true` or the `false` output; see [node-if-else.md](node-if-else.md).
* **Conditional Split** divides a list over its branches; the first node of a branch gets only the items of that branch plus `firstItem`, not the rest of the context. A branch without items is skipped. See [node-conditional-split.md](node-conditional-split.md).
* **Aggregate** collects one field of every item of a list into one list: `{ <outputVariable>: [values], count }`, for example the links for Agent `filePaths`. See [node-aggregate.md](node-aggregate.md).
* **Join** pairs the items of two lists whose keys are equal, like a SQL JOIN: `{ <outputVariable>: [{ <leftAlias>, <rightAlias> }], count, unmatchedLeft, unmatchedRight }`. Both lists are read by path, so they can come from any earlier node. See [node-join.md](node-join.md).
* **Merge** joins branches: it waits for every branch that runs, and the next node reads each result as `context.<alias>.<field>`. See [node-merge.md](node-merge.md).
* **Function expressions**: a path field that starts with `=` is an expression (`=last(split(context.q, '.'))`), and `{{= … }}` in HTTP url, headers and body. Defined 31 Dec 2026, the backend still has to implement it; see [expressions.md](expressions.md).
* **Output of any earlier node** by its `nodeId`: `nodes.<nodeId>.<field>` in paths, `{{nodes:<nodeId>.<field>}}` in placeholders. Defined 22 Dec 2026, the backend still has to implement it; see [node-references.md](node-references.md). `globalOutputs` keeps working.

## Rules and errors
* **Every node except Start, End and Conditional Split** can have `globalOutputs` `[{ name, sourcePath }]`: `name` is the alias read as `global.<name>`, `sourcePath` a path in that node's own output. Since 31 Dec 2026, before only Set Variable and HTTP; see [global-outputs.md](global-outputs.md).
* `globalOutputs` is not allowed in a Loop body.
* `globalOutputs[].name` must not be `executionId`, a field of `Start.inputSchema` or start with `input`; letters, digits and `_` only (reserved names such as `item`, `index` are not checked yet).
* Two writers of one name with no order between them (parallel branches): which value is kept is not defined; Validate warns ([global-outputs.md](global-outputs.md)).
* A missing path in `globalOutputs` fails the node with `GLOBAL_EXPORT_SOURCE_MISSING`; a missing path in an Agent's `metadata.promptPaths` fails with `NODE_EXECUTION_FAILED`. Unset values are never silently `null` / empty.

## Switch output (`matchedCase`)
> **Agreed target (22 Dec 2026), to be implemented by the backend.** The builder already suggests and validates variables this way. The backend code was not checked and no workflow was run.

The output of a Switch is **the context it received, unchanged, plus one key `matchedCase`**. This output becomes the `context` of the first node of the branch that was taken.

Context the Switch receives, and its metadata:

```json
{ "status": "approved", "customerId": "C01" }
```
```json
"metadata": {
  "expressionPath": "context.status",
  "cases": [
    { "label": "Approved", "value": "approved" },
    { "label": "Rejected", "value": "rejected" }
  ]
}
```

Output when `status` is `approved` (edge `SourceHandle: "output-0"`):

```json
{
  "status": "approved",
  "customerId": "C01",
  "matchedCase": { "label": "Approved", "value": "approved", "isDefault": false }
}
```

Output when no case matches (edge `SourceHandle: "default"`), here with `status` = `pending`:

```json
{
  "status": "pending",
  "customerId": "C01",
  "matchedCase": { "label": "default", "value": null, "isDefault": true }
}
```

| Key | A case matched | Default branch |
|---|---|---|
| `label` | `cases[i].label` as configured (`""` when it was left empty) | `"default"` |
| `value` | `cases[i].value` as configured, a string; `null` for an `isNull` case | `null`: no case value applies. The value that was compared is still at `expressionPath` |
| `isDefault` | `false` | `true` |

What the backend has to do:

1. **Pass the received context through.** Copy every key as it is. If the Switch returns only `matchedCase`, everything the nodes before it produced is lost, because the next node sees only the output of the node right before it.
2. **Always write all three keys**, also on the default branch, so that a path such as `context.matchedCase.value` exists there with the value `null`.
3. **Overwrite an existing `matchedCase`.** With a Switch after a Switch the nearest one wins. A field of that name from any other node is replaced too; Validate warns about it.
4. **Use `isDefault` to recognise the default branch**, not the label (a normal case may also be labelled "default") and not `value` (it is `null` for an `isNull` case too).
5. If the received context is not a JSON object (a list or plain text), a key cannot be added. This case has not been agreed.

`matchedCase` lives as long as any other context: only the node right after the Switch reads it, unless that node is another Switch. To keep it longer, put a Set Variable after the Switch, map `context.matchedCase.label` (and every other field that is still needed, because its output replaces the context) and export it with `globalOutputs`. Inside a Loop body `globalOutputs` is not allowed.

`matchedCase` is runtime output only; it is not part of the exported metadata.

## Switch cases: `equals` and `isNull`
> **Agreed target (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports and checks this. The backend code was not checked and no workflow was run.

`metadata.cases[]` has two kinds of case:

| Case | JSON | Matches when |
|---|---|---|
| equals text | `{ "label": "Approved", "value": "approved" }` | the value at `expressionPath` equals `value`, as before. There is **no `operator` key**; read a missing `operator` as `"equals"` |
| is null | `{ "label": "Not found", "operator": "isNull" }` | the path in `expressionPath` exists and its value is `null`. There is **no `value` key** |

Existing workflows do not change: a case without `operator` is exported exactly as before.

Branching when a Filter found nothing:

```json
"metadata": {
  "expressionPath": "context.firstItem",
  "cases": [
    { "label": "Not found", "operator": "isNull" }
  ]
}
```

The edge of the case (`SourceHandle: "output-0"`) goes to End or to the "nothing found" steps. The `default` edge goes on with the item; there `context.firstItem.id` can be read safely.

Output on the "is null" branch, with `{ "filteredItems": [], "firstItem": null }` received:

```json
{
  "filteredItems": [],
  "firstItem": null,
  "matchedCase": { "label": "Not found", "value": null, "isDefault": false }
}
```

The rule, step by step:

1. **Resolve `expressionPath`.** If the path does not exist, the node **fails** with `NODE_EXECUTION_FAILED`. No case is checked and the default branch is not taken. A missing path is not `null`.
2. **Check the cases in list order** and take the first one that matches.
   * `isNull` matches only the value `null`. It does not match `""`, `"null"`, `0`, `false`, `[]` or `{}`.
   * An `equals` case never matches `null`, not even with the value `""` or `"null"`.
3. **No match: take `default`.** A `null` value therefore goes to `default` when there is no `isNull` case.
4. **Any other `operator`** is an error: reject the workflow, do not treat it as `equals`.

| Value at `expressionPath` | `isNull` case | `equals` case |
|---|---|---|
| path exists, value is `null` | matches | does not match |
| path exists, any other value | does not match | compared with `value` |
| path does not exist (`context.firstItem.id` while `firstItem` is `null`, or a wrong name) | the node fails | the node fails |

Why a missing path fails: it is the rule for the other nodes too, and a misspelled path would otherwise look like "nothing found". Check this against the backend: if a Switch with a missing path goes to `default` today, step 1 changes that.

### Order of the output dots (builder only)
The dots on a Switch are placed top to bottom in the order their target nodes stand (highest target first), so the edges do not cross; moving a target node above another swaps the two dots at once. Nothing in the JSON changes: case `i` keeps `SourceHandle: "output-i"` and `cases[]` keeps its order. The empty dot comes after the connected ones and `default` stays last. The same holds for Conditional Split (docs/node-conditional-split.md).

## Filter output (`limit` and `firstItem`)
> **Agreed target (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports, suggests and checks this. The backend code was not checked and no workflow was run. The rest of the Filter metadata (`collectionPath`, `itemAlias`, `matchMode`, `conditions`, `outputVariable`) is still the builder's own proposal.

* `metadata.limit` (optional): keep at most the first N items that satisfy the conditions. Whole number of 1 or more. **No limit: the key is left out of the JSON**, so existing workflows do not change.
* The output has two keys: the filtered list, under the name in `outputVariable`, and `firstItem`: the first matching item, or `null` when nothing matches.

Metadata with a limit:

```json
"metadata": {
  "collectionPath": "context.documents",
  "itemAlias": "item",
  "matchMode": "all",
  "conditions": [ { "path": "item.status", "operator": "equals", "value": "valid" } ],
  "limit": 2,
  "outputVariable": "filteredItems"
}
```

Context the Filter receives:

```json
{
  "documents": [
    { "id": "D1", "status": "valid" },
    { "id": "D2", "status": "expired" },
    { "id": "D3", "status": "valid" },
    { "id": "D4", "status": "valid" }
  ]
}
```

Output without `limit`:

```json
{
  "filteredItems": [
    { "id": "D1", "status": "valid" },
    { "id": "D3", "status": "valid" },
    { "id": "D4", "status": "valid" }
  ],
  "firstItem": { "id": "D1", "status": "valid" }
}
```

Output with `"limit": 2`:

```json
{
  "filteredItems": [
    { "id": "D1", "status": "valid" },
    { "id": "D3", "status": "valid" }
  ],
  "firstItem": { "id": "D1", "status": "valid" }
}
```

Output when nothing matches, with or without `limit`:

```json
{
  "filteredItems": [],
  "firstItem": null
}
```

What the backend has to do (besides the [condition paths](#condition-paths-and-itemalias-filter-and-conditional-split)):

1. **Filter first, then limit.** `limit` counts matching items, not items that were looked at. Keep the order of the input list.
2. **Always write both keys.** With no match the list is `[]` and `firstItem` is `null`. The node succeeds and the run continues.
3. **`firstItem` is the whole element**, unchanged, the same value as the first entry of the filtered list.
4. **Accept `null` as a value that exists.** `context.firstItem` must resolve to `null`, not fail as a missing path.
5. Reject a `limit` that is not a whole number of 1 or more. The builder reports it, but still exports the value as it was typed.

### When `firstItem` is `null`
`context.firstItem` exists, but **`context.firstItem.id` does not**: there is no object to read `id` from. By the rule for missing paths, an Agent `promptPaths` entry, a Set Variable mapping or a `globalOutputs` entry with that path fails the node. `firstItem` removes the `[0]` error, not this one.

What a workflow can do:

* **Branch with a Switch** on `context.firstItem` and an `isNull` case: null goes to its own branch, and the other branches can read `context.firstItem.id`. See [Switch cases](#switch-cases-equals-and-isnull).
* **Pass the whole `context.firstItem`** (Agent `promptPaths`, Set Variable) and let the receiver handle `null`. This relies on point 4.
* **Loop over the filtered list**, with `limit` 1 for only the first item, and read `context.currentItem.id` in the loop body. With an empty list there is nothing to iterate over, so the body should not run (backend not checked). `globalOutputs` is not allowed in the body.

### Open points for the backend
None of these is settled. The proposals are the builder side's suggestions.

| Case | To decide | Proposal |
|---|---|---|
| reading a field of a `null` value (`context.firstItem.id`) | fail, or resolve to `null` | not proposed; today's rule for missing paths says fail |
| `collectionPath` does not exist, is `null` or is not a list | fail or treat as an empty list | fail, as for other missing paths; do not hide it as "nothing matches" |
| `conditions` is empty | keep every item or none | keep every item, so that `limit` alone takes the first N |
| the first matching element is itself `null` (a list with `null` values) | `firstItem` is `null` although something matched | accept it; the list shows the difference |
| `outputVariable` is `firstItem` | which value wins | Validate reports it; the backend should reject it |

## Condition paths and `itemAlias` (Filter and Conditional Split)
> **Changed on 22 Dec 2026 (evening).** Before, this page described condition paths as relative to the element (`status`, `address.city`, an empty path for the element itself), and `itemAlias` was not read by anything. Now a condition path **starts with the alias**. To be implemented by the backend; the backend code was not checked.

`metadata.itemAlias` is the name of the current item inside `conditions[].path`. It is not a data scope and does not exist outside the conditions of that node.

With `"itemAlias": "item"`:

| `path` | Reads |
|---|---|
| `item` | the item itself, for lists of plain values such as `["a", "b"]` |
| `item.status` | the field `status` of the item |
| `item.address.city`, `item.lines[0].id` | a nested value |
| `item.item` | a field that is really called `item` |

With `"itemAlias": "doc"` the same paths are `doc`, `doc.status`, … .

**The exact rule.** `alias` is `itemAlias`, or `item` when the key is missing or empty. Upper and lower case differ.

1. Trim `path` and remove a leading `$.` (`$` alone becomes an empty path).
2. `path` equals `alias` → the value is the **item itself**.
3. `path` starts with `alias` followed by `.` or `[` → remove the alias (and the dot) and read the rest from the item. **Only the first name is the alias**, so a field with the same name as the alias is `item.item`.
4. Anything else is the **older form**: read the whole path from the item (`status` = `item.status`); an empty path is the item itself.

Rule 4 keeps workflows that are already stored in the backend working. The builder does not write the older form for complete conditions: it converts such paths when a workflow is opened or imported, and exports them with the alias.

**The one case that changes meaning:** an older path that starts with the alias itself, such as `item.status` with the alias `item`. Before, it read a field named `item`; now it reads `status` of the item. The two cannot be told apart in the JSON. Such a condition has to be written as `item.item.status`, or the node needs another alias.

A path cannot read `global.x` or `context.x`: conditions look at the item only.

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

## Agent `filePaths` (optional)
> **Agreed target (22 Dec 2026), to be implemented by the backend.** The builder already edits, exports, imports and checks this key. The backend code was not checked and no workflow was run.

`metadata.filePaths` lists files that the model looks at **itself** (an image or a PDF), instead of getting their text through the prompt. Each entry has the same two keys as `promptPaths`:

| Key | Meaning |
|---|---|
| `alias` | the name the prompt uses for the file |
| `path` | path of a variable (`global.x`, `context.x`) whose value is **one file link** (a URL string) or **a list of file links** |

```json
"metadata": {
  "agentId": "…",
  "promptPaths": [
    { "alias": "policyNumber", "path": "global.policyNumber" }
  ],
  "filePaths": [
    { "alias": "document", "path": "context.fileUrl" },
    { "alias": "idCards", "path": "context.idCardUrls" }
  ]
}
```

Context the Agent node receives, with one link and a list of links:

```json
{
  "fileUrl": "https://files.example.com/claim-form.pdf",
  "idCardUrls": [
    "https://files.example.com/id-front.jpg",
    "https://files.example.com/id-back.jpg"
  ]
}
```

What the builder guarantees:

* No entries: the key `filePaths` is **left out** of the JSON. Treat a missing key as "no files"; existing workflows do not change.
* Entries without a `path` are not exported.
* The order of the entries is the order in the panel.
* The JSON holds the path only, never the link or the file.

What the backend has to do:

1. Read each `path` from the data scopes, in the same way as `promptPaths`.
2. Accept a string (one link) or an array of strings (several links, order kept).
3. Download every link and attach the file to the model request as an image or PDF input. Putting the link in the prompt as text is not enough: the model would not see the file.
4. Tell the model which attachment belongs to which `alias`, for example with a short text line before each attachment, so that a prompt can say "compare `document` with `idCards`".

### Open points for the backend
None of these is settled. The proposals are the builder side's suggestions.

| Case | To decide | Proposal |
|---|---|---|
| `path` does not exist, or its value is `null` / `""` | fail or skip | fail with `NODE_EXECUTION_FAILED`, as for `promptPaths` |
| the value is an empty list | fail or run without files | run the node without files for that alias |
| the value is not a link (number, object, list of objects) | error code | fail and name the alias |
| a link cannot be downloaded (404, expired, timeout) | retries, and whether one bad file of a list fails the node | fail the node and name the alias; do not run on part of the files silently |
| file type | which types are allowed, and how the type is recognised | images and PDF; look at the content, not only at the extension or the `Content-Type` header. Audio is not for `filePaths`: use the `speech_to_text` tool and pass its text through `promptPaths` |
| the agent's model cannot read images or PDF | where this is checked | fail with a clear message before the model is called; never drop the file silently |
| several files under one alias | how the prompt names one of them | `idCards[0]`, `idCards[1]` |
| links that need a sign-in | how the backend gets access | signed links, or credentials kept in the backend; no secrets in the workflow JSON |
| links inside a list of objects (`documents[].url`), or one link per Loop iteration, and the number of files is only known at run time | how the Agent gets a list of links | **decided 24 Dec 2026: an [Aggregate node](node-aggregate.md) before the Agent** collects the field of every item into one list (`context.documents` + `item.url` → `context.fileUrls`); `filePaths[].path` points at that list. No `[*]` paths |

**Downloading a link that is only known at run time is a security risk (SSRF)**: a link could point into the internal network. The limits are to be chosen by the backend, but these are needed: `https` only, a list of allowed hosts, no private / loopback / link-local addresses (checked again after every redirect), a maximum size per file and per node, a maximum number of files, a timeout, and the allowed file types. Do not write signed links to the logs.

## Agent `outputSchema` (optional)
`metadata.outputSchema` can be switched on or off per Agent node (**Include outputSchema** in the panel).

* **On** (default for a new node, together with **Empty schema** below): the schema is exported and its fields are the known `context.*` of the next node.
* **Off**: the `outputSchema` key is left out of the JSON. The node's output is then only `{ "text": "…" }`, so the next node can read `context.text` and Validate reports any other `context.*` name.
* On import, a node without `outputSchema` (or with `null`) is off. The same applies when the key is removed in the Node JSON editor.
* Workflows already saved in the browser stay on with the schema they have.
* The fields are kept in the browser while the switch is off and return when it is switched on. They are not in the exported JSON, so they do not survive export and import.
* Choosing an agent, or changing its `OutputSchema`, updates the fields but never changes the switch.

### Empty schema (accept any fields)
While the schema is on, the panel has a checkbox **Empty schema (accept any fields)** (added 25 Dec 2026 at anh Đua's request).

* **Default**: a new Agent node (dropped from the palette) starts with both **Include outputSchema** and **Empty schema** checked, so it exports `{ "schemaId": "agent.output", "version": 1, "allowAdditionalFields": true, "fields": [] }`. Choosing an agent then fills only the fields put aside. Nodes already in saved workflows, duplicated or pasted nodes, and imported nodes keep what they have (import goes by the JSON).

* **Checked**: the exported `metadata.outputSchema` is `{ "schemaId": …, "version": …, "allowAdditionalFields": true, "fields": [] }`. `schemaId`, `version` and `description` stay as they were. The text view shows exactly that and is read only while the box is checked.
* The fields it replaces are put aside in the browser (`outputSchemaKept`) and come back, with the same `schemaId` / `version`, when the box is unchecked.
* While it is checked, the agent sync (choosing the agent, a change of its `OutputSchema`, **Re-sync now**, reload, undo / redo, workflow import) never fills the empty schema again; it updates the fields put aside instead, so unchecking gives the agent's current fields.
* The box itself is **not** in the exported JSON (`outputSchemaEmpty` lives in the saved workflow in this browser, like the fields kept while the switch is off). On import, or when the Node JSON editor is applied, an `outputSchema` with `fields: []` and `allowAdditionalFields: true` is read as the box checked, so an export / import round trip keeps it empty.
* Undo / Redo cover checking and unchecking. Validate accepts it (an empty schema that allows additional fields is the smallest valid form), and the next node's known `context.*` fields are then open: any name is allowed.

In the panel the schema is shown as **JSON** (default) or **YAML** text; the choice is kept per browser. The text is exactly the `metadata.outputSchema` the export writes, with the same keys and defaults, so a field always carries `required`, `sensitive` and `description`. Valid text is applied while typing. Text that does not parse, has a value of the wrong kind (a `type` outside the list below, `required: "yes"`, `fields` that is not a list…) or a field without `name` is not applied: the node keeps its last valid schema and the error is shown under the box, and switching to another view waits until it is fixed. Keys that are not part of the format (for example `enum`) are reported and dropped. YAML uses `vendor/js-yaml`; without that folder only JSON is offered. The exported JSON is the same whichever view was used. Keys, strings, numbers, `true` / `false` / `null` and punctuation are shown in colour, as in a code editor (display only: a `<pre>` under a transparent textarea, `highlightSchemaText` in js/node-meta.js).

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
`{{global:x}}`, `{{input:x}}`, `{{context:x}}`, `{{nodes:<nodeId>.x}}`, `{{secret:x}}`; `{{global.x}}`, `{{context.x}}` and `{{nodes.<nodeId>.x}}` also work, including in `url` (path and query only). There is no `{{item:..}}` placeholder.

## What the builder checks (Validate, and a hint in the Export dialog)
* `global.x` / `{{global:x}}` that no Start input field, `executionId` or earlier `globalOutputs` defines.
* `context.x` that is not in the output of the previous node (Set Variable mappings, or an Agent's closed output schema when it is on). Through a Switch the fields of the node before it count too, plus `matchedCase`.
* Switch with an `isNull` case: an empty `expressionPath`, a second `isNull` case (never reached), and an `expressionPath` that reads a field inside a value that can be `null` itself (`context.firstItem.id` instead of `context.firstItem`). Also a case `operator` that does not exist.
* A Switch that receives a field called `matchedCase` from a node other than a Switch: the Switch replaces it.
* `globalOutputs` inside a Loop body; names equal to `executionId` or a Start input field, the `input` prefix, duplicates, or a missing `sourcePath`.
* Filter `limit` that is not a whole number of 1 or more, and an `outputVariable` named `firstItem` (it collides with the key for the first matching item; upper and lower case are treated as the same).
* Filter and Conditional Split: a condition `path` that is missing, not complete, or does not start with the `itemAlias`, and an `itemAlias` that is empty, not a valid name, or the name of a data scope (`global`, `input`, `context`, `secret`).
* Conditional Split: no case at all, a case without a condition, a condition without a value (operators that need one), an empty `collectionPath` or `outputVariable`, and an `outputVariable` named `firstItem`. After it, `context.x` other than its two keys is reported.
* Agent `promptPaths` entries without an `alias` or a `path`, and duplicate aliases.
* Agent `filePaths`: the same checks, plus
  * an alias that is also used in `promptPaths`: the two lists share the names the prompt uses, so an alias should occur only once;
  * a `path` that is itself a link (`https://…`) instead of the path of a variable;
  * a `path` whose type is known and cannot hold a link: `number`, `integer`, `boolean`, `object`, or a list of one of these or of lists. Text that is not a link cannot be recognised, and nothing is reported when the type is not known (HTTP or Tool output, `any`, a list without an item type).
* Agent `outputSchema` (when it is on): `schemaId`, `version`, field names, duplicate fields, arrays without an item type, and an empty schema that does not allow additional fields.
* Agent `cache` (when it is on): a custom `ttlSeconds` that is empty, not a whole number or below 1 ([node-agent-cache.md](node-agent-cache.md)).
* `nodes.<nodeId>` references: an unknown `nodeId`, a node that does not run before this one, a node read from outside its Loop body, a node reading itself, a Conditional Split read where several of its branches lead, and a field that is not in a closed output. Details: [node-references.md](node-references.md#what-the-builder-does-ui-only).
* Aggregate: `collectionPath` empty, `itemAlias` not valid, `valuePath` empty / not complete / not starting with the `itemAlias`, and an `outputVariable` that is empty, not a valid name or `count` ([node-aggregate.md](node-aggregate.md#what-the-builder-checks-validate)).
* Join: `mode` other than `byKey`, a list path empty, `leftAlias` / `rightAlias` empty, not valid, a data scope or the same, no key pair, a key path empty / not complete / not starting with its side's alias, `joinType` / `multipleMatches` not known, and an `outputVariable` that is empty, not a valid name or one of `count`, `unmatchedLeft`, `unmatchedRight` ([node-join.md](node-join.md#what-the-builder-checks-validate)).
* File: `operation` empty or unknown, `filePath` empty / a link / not a file object, `skip` and `take` that are not valid whole numbers ([node-file.md](node-file.md#what-the-builder-checks-validate)).
* Set Variable mappings without a `targetField`, with an invalid or duplicate `targetField`, or without a value.

Open points: whether `literal` is the real key for constants, and whether other nodes (Agent, Tool, Filter) accept `globalOutputs`.

## Scope viewer in the builder (UI only)
Clicking a node (except Start / End) shows **"Data scopes — what this node can read"** in its panel: the `global.*` names that exist at that point (executionId, Start input fields and defaults, `globalOutputs` of every earlier node) and the `context.*` fields of the node(s) right before it (Agent `outputSchema` when it is on, Set Variable mappings, Filter `outputVariable` and `firstItem`, Conditional Split the same two keys for the branch that leads here, Loop `currentItem` / `currentIndex` or `results`; HTTP / Tool outputs are unknown). After a Switch it shows the fields that reached the Switch plus `matchedCase`, and which case(s) lead to this node; when the Switch has an `isNull` case, the tested field is shown as `null` on that branch and without `null` on the others; when several nodes lead to the Switch, the fields of all of them. Below that, a **nodes** section lists every node that runs before this one, folded, with the fields of its output (`nodes.<nodeId>.<field>`). Click a row to copy its path. On the canvas the previous node is outlined blue (context source; after a Switch also the node before the Switch) nodes that export globals are outlined orange/dashed, and nodes read through `nodes.` are outlined purple/dotted. This is computed from the graph and is never written to or read from the exported / imported JSON.

## Variable autocomplete in the builder (UI only)
* **Inside `{{ }}`** (HTTP `url`, header values, `body`, and the HTTP Node JSON editor): typing `{{` lists the variables the node can read; the pick is inserted as `{{global:x}}` / `{{context:x}}` and closed when needed. Typing `global.` keeps the dot form, `input:` lists the same names as `global`, and `secret:` only inserts the prefix (the builder does not know the secret names).
* **Fields that are one variable**: `queryBindings`, `argumentBindings`, `promptPaths[].path`, `filePaths[].path`, `collectionPath` (Loop, Filter, Conditional Split, Aggregate), `leftCollectionPath` / `rightCollectionPath` (Join), `expressionPath`, `mappings[].sourcePath`. The list opens when an empty field is focused or while typing, and inserts the plain path (`global.x`, `context.x`; a leading `$.` is kept). Literal constants get no suggestions.
* `globalOutputs[].sourcePath` suggests the node's own fields (Set Variable only; HTTP responses are unknown). Filter and Conditional Split condition `path`, Aggregate `valuePath`, and Join `keys[].leftKey` / `rightKey` (each with the alias and the list of its own side), suggest the alias itself and, when the list comes from a schema, the fields of one item (`item.status`). A name typed without the alias gets it when the field is left; a new `itemAlias` is written into the conditions right away.
* **`$.`** (fields that are one variable): `$` is the context, so typing `$.` lists the same fields as `context.`, inserted as `$.<field>` (`$.data` = `context.data`), followed by `$.global.…` and `$.nodes.…`. After `$.global.` / `$.input.` / `$.context.` / `$.nodes.` the list is the same as without the `$.`, and the `$.` is kept. Validate checks these paths the same way: `$.x` as `context.x`, `$.global.x` as `global.x`. Not inside `{{ }}`, where `{{$` is an environment variable.
* **`nodes`**: typing `nodes.` (or `{{nodes:`) lists the nodes that run before this one, with their `displayName`; picking one inserts `nodes.<nodeId>.` and lists the fields of its output, one level at a time. See [node-references.md](node-references.md).
* Keys: ↑ / ↓, Enter, Tab, Esc; Ctrl+Space (or ↓ in a one-line field) opens the list.
* After a Filter or a branch of a Conditional Split, `context.firstItem` is suggested too. Its fields (`context.firstItem.id`) are listed when the item type of the filtered list is known: an Agent `outputSchema` or Start `inputSchema` array with `items`, also through a Switch or another Filter.
* Children of objects are listed as `a.b`. Whether the backend resolves nested names in the colon form (`{{global:a.b}}`) has not been checked.
