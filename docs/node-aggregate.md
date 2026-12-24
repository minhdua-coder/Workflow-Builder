# Node definition: Aggregate (`aggregate`)

> **New node (24 Dec 2026), to be implemented by the backend.** The builder adds, edits, exports, imports and checks it.
> No backend code exists yet and no workflow was run. Key names are the builder's choice; the backend follows them.

An Aggregate node reads **one field of every item of a list** and puts out **the values as one list**, like the
Aggregate node of n8n ("individual fields"). It is the way to get a list when the number of items is only known at run
time and the values sit inside a list of objects.

The main use: an Agent `filePaths` entry needs a link or a list of links ([data-scopes.md](data-scopes.md#agent-filepaths-optional)),
but the links usually come as `documents[].url`, or as one value per Loop iteration (`nodes.loop-1.results[].fileUrl`).
An Aggregate node before the Agent turns that into `["https://…", "https://…"]`, however many there are.

## Example (exactly what the builder exports)

```json
{
  "nodeId": "aggregate-1",
  "nodeCode": "workflow.aggregate",
  "nodeType": "aggregate",
  "displayName": "Document links",
  "metadata": {
    "collectionPath": "context.documents",
    "itemAlias": "item",
    "valuePath": "item.url",
    "skipEmpty": true,
    "flatten": false,
    "unique": false,
    "outputVariable": "fileUrls"
  },
  "position": { "X": 420, "Y": 260 }
}
```

The builder always writes all seven keys.

Context the node receives:

```json
{
  "documents": [
    { "id": "D1", "url": "https://files.example.com/claim-form.pdf" },
    { "id": "D2", "url": "https://files.example.com/id-front.jpg" },
    { "id": "D3", "url": null },
    { "id": "D4" }
  ]
}
```

Output:

```json
{
  "fileUrls": [
    "https://files.example.com/claim-form.pdf",
    "https://files.example.com/id-front.jpg"
  ],
  "count": 2
}
```

The Agent after it reads the list directly:

```json
"filePaths": [ { "alias": "documents", "path": "context.fileUrls" } ]
```

or, from a node further on, `"path": "nodes.aggregate-1.fileUrls"`.

## Fields

| Path | Type | Required | Meaning |
|---|---|---|---|
| `nodeId` | string | yes | unique id in the workflow |
| `nodeCode` | string | yes | always `"workflow.aggregate"` |
| `nodeType` | string | yes | always `"aggregate"` |
| `displayName` | string | yes | label |
| `metadata.collectionPath` | string | yes | path of the **input list**: `context.<field>`, `global.<name>` (`input.<name>` = alias), `nodes.<nodeId>.<field>`, or JSONPath `$.…` on the context. Same path rules as `collectionPath` of Filter / Loop ([data-scopes.md](data-scopes.md), [node-references.md](node-references.md)). After a Loop: `nodes.<loopId>.results` or `context.results` |
| `metadata.itemAlias` | string | yes | name of the current item in `valuePath`, default `"item"`. Same rules as the `itemAlias` of Filter ([condition paths](data-scopes.md#condition-paths-and-itemalias-filter-and-conditional-split)): it is no data scope, it exists only in `valuePath` |
| `metadata.valuePath` | string | yes | what to take from each item, written with the alias: `item.url`, `item.file.fileId`, `item.lines[0].id`, or `item` alone for the item itself. It can only read the item, never `global` / `context` / `nodes` |
| `metadata.skipEmpty` | boolean | yes | `true`: leave out the items where the value is missing, `null` or `""`. `false`: keep them, as `null` for a missing value, so value *i* belongs to item *i*. Treat a missing key as `true` |
| `metadata.flatten` | boolean | yes | `true`: when the value of an item is itself a list, add its elements one by one instead of the list (one level only). A value that is not a list is added as it is. Treat a missing key as `false` |
| `metadata.unique` | boolean | yes | `true`: keep only the first of equal values, order kept. Treat a missing key as `false` |
| `metadata.outputVariable` | string | yes | name of the output key that holds the list. Letters, digits, `_`, `-`; no dot; not `count` |

## Output (= `context` of the next node, and `nodes.<nodeId>`)

```json
{ "<outputVariable>": [ … ], "count": 0 }
```

| Key | Type | Meaning |
|---|---|---|
| `<outputVariable>` | array | the collected values, in the order of the input list (always a list, `[]` when nothing is left) |
| `count` | integer | the number of entries of that list (after `skipEmpty`, `flatten` and `unique`) |

The output has exactly these two keys. The values keep their type: strings, numbers, objects (for example
[file objects](node-file.md#files-between-nodes-the-file-object) with `valuePath: "item.file"`) and lists stay as they are.

## What the backend has to do, in this order

For every item of the list at `collectionPath`, in order:

1. **Read** `valuePath` on the item (the alias stands for the item). A path that does not exist on this item is a
   *missing* value, **not an error**: items of a list often differ (`D4` above has no `url`).
2. **Flatten** (only with `flatten: true`): when the value is a list, its elements take its place, one level deep.
   `[["a","b"],["c"]]` → `"a","b","c"`; `[[["a"]]]` → `["a"]`. An empty list adds nothing.
3. **Skip empty** (only with `skipEmpty: true`): leave out a missing value, `null` and `""`. `0`, `false`, `[]` and `{}` are values and are kept.
   With `skipEmpty: false` a missing value becomes `null` in the list; `null` and `""` are kept as they are.
   With `flatten`, this test applies to each element.
4. **Unique** (only with `unique: true`): drop a value that is equal to one already in the list. Equal means the same JSON value:
   `"a"` = `"a"`, `1` ≠ `"1"`, objects are equal when they have the same keys with equal values (key order does not matter).

Then write both keys. With an empty input list the output is `{ "<outputVariable>": [], "count": 0 }` and the node **succeeds**.

Example with `valuePath: "item.pages"`, `flatten: true`, `unique: true` on
`[{ "pages": ["a.pdf", "b.pdf"] }, { "pages": [] }, { "pages": ["a.pdf"] }, { "pages": null }]` →
`{ "values": ["a.pdf", "b.pdf"], "count": 2 }`.

### Errors (the node fails: `NODE_EXECUTION_FAILED`, with the reason in the message)

| Case | Reason (proposal) |
|---|---|
| `collectionPath` does not exist, or its value is `null` | the rule for every missing path: the node fails. It does not put out an empty list |
| the value at `collectionPath` is not a list (an object, a string, …) | `AGGREGATE_NOT_A_LIST` |
| `valuePath` does not start with `itemAlias` (it would read another scope) | `AGGREGATE_INVALID_PATH` (the builder reports it before export) |
| `outputVariable` empty or `count` | `AGGREGATE_INVALID_ARGUMENT` (the builder reports it before export) |

A missing value inside an item is never an error (step 1). If a workflow must stop when an item has no link,
put a Switch after the node and compare `context.count` with the number of items, or leave `skipEmpty` off and let the
Agent fail on the `null` entry ([filePaths open points](data-scopes.md#open-points-for-the-backend-1)).

## Edges

One incoming and one outgoing edge, like HTTP / Set Variable / Filter (no special handles). The node can sit inside a Loop body.

## Common workflows

| Source | `collectionPath` | `valuePath` |
|---|---|---|
| links in a list of documents | `context.documents` | `item.url` |
| one link per Loop iteration (the last node of the body put out `{ fileUrl }`) | `nodes.loop-1.results` (or `context.results` right after the Loop) | `item.fileUrl` |
| several links per document | `context.documents` | `item.pageUrls`, `flatten: true` |
| the file objects of a list | `context.attachments` | `item.file` |
| the ids of the items a Filter kept | `nodes.filter-1.filteredItems` | `item.id` |

## What the builder checks (Validate)

* `collectionPath` empty.
* `itemAlias` empty, not a valid name, or the name of a data scope (`global`, `input`, `context`, `secret`).
* `valuePath` empty, not complete (`item.`), or not starting with the `itemAlias` (`global.x`, `url` is turned into `item.url` when the field is left).
* `outputVariable` empty, not a valid name (for example with a dot), or `count` (upper and lower case are treated as the same).
* `collectionPath` is a path field like the others: the `nodes.<nodeId>` and `context` / `global` checks apply to it, and renaming a nodeId rewrites it.
* After the node: `context.x` other than `<outputVariable>` and `count`, and `nodes.<nodeId>.x` other than those two, are reported.
* An Agent `filePaths` entry that reads the list is checked as before: when the type of the values is known and cannot be a link
  (numbers, objects, lists), Validate says so.

In the panel, `valuePath` suggests the alias and, when the list comes from a schema, the fields of one item (`item.url`).
The Data scopes panel and the suggestions of later nodes show `<outputVariable>` as a list of the type of that field (with
`flatten`: of its elements) and `count` as an integer.

## Open points for the backend

| # | Point | Proposal |
|---|---|---|
| 1 | Several fields at once (n8n can collect several fields into several lists in one node) | not now: one field per node; use two nodes, or a Set Variable after it |
| 2 | Collect whole items into one list (n8n "all item data") | already possible: `valuePath` = the alias (`item`) |
| 3 | Agent `filePaths` with file objects instead of links | not part of this node; the node passes file objects through unchanged when `valuePath` points at them |
