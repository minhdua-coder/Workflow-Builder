# Node definition: Join (`join`)

> **New node (24 Dec 2026), to be implemented by the backend.** The builder adds, edits, exports, imports and checks it.
> No backend code exists yet and no workflow was run. Key names and the rules below are the builder's choice; the backend follows them.

A Join node reads **two lists** and puts out **one list of pairs**: each item of the left list together with the item(s) of
the right list whose key is equal, like a `JOIN` in SQL or the "Combine by matching fields" mode of n8n's Merge node.

The main use: a list of selfies and a list of ID cards, each item with a `customerId`. The Join puts each selfie next to
the ID card of the same customer: `{ "selfie": {…}, "idCard": {…} }`, so a Loop or an Agent after it gets one pair per customer.

It is not the [Merge node](node-merge.md): Merge waits for branches of the graph; Join combines two lists of data. The two lists
are read by path, so they can come from any node that ran before (`nodes.<nodeId>.<field>`), from the context or from global.

`mode` says how the two lists are combined. Only `byKey` exists now; `append` (one list after the other) and `byPosition`
(item *i* with item *i*) are planned on the same node ([later modes](#later-modes)).

## Example (exactly what the builder exports)

```json
{
  "nodeId": "join-1",
  "nodeCode": "workflow.join",
  "nodeType": "join",
  "displayName": "Selfie + ID card",
  "metadata": {
    "mode": "byKey",
    "leftCollectionPath": "nodes.http-selfies.documents",
    "leftAlias": "selfie",
    "rightCollectionPath": "nodes.http-idcards.documents",
    "rightAlias": "idCard",
    "keys": [
      { "leftKey": "selfie.customerId", "rightKey": "idCard.customerId" }
    ],
    "joinType": "inner",
    "multipleMatches": "all",
    "outputVariable": "pairs"
  },
  "position": { "X": 640, "Y": 260 }
}
```

The builder always writes all nine keys. A key row left blank in the editor is not exported.

Left list (`nodes.http-selfies.documents`):

```json
[
  { "documentId": "S1", "customerId": "C1", "url": "https://files.example.com/s1.jpg" },
  { "documentId": "S2", "customerId": "C2", "url": "https://files.example.com/s2.jpg" },
  { "documentId": "S3", "customerId": "C3", "url": "https://files.example.com/s3.jpg" },
  { "documentId": "S4", "url": "https://files.example.com/s4.jpg" }
]
```

Right list (`nodes.http-idcards.documents`):

```json
[
  { "documentId": "I1", "customerId": "C1", "side": "front" },
  { "documentId": "I2", "customerId": "C1", "side": "back" },
  { "documentId": "I3", "customerId": "C2", "side": "front" },
  { "documentId": "I9", "customerId": "C9", "side": "front" }
]
```

Output:

```json
{
  "pairs": [
    { "selfie": { "documentId": "S1", "customerId": "C1", "url": "https://files.example.com/s1.jpg" },
      "idCard": { "documentId": "I1", "customerId": "C1", "side": "front" } },
    { "selfie": { "documentId": "S1", "customerId": "C1", "url": "https://files.example.com/s1.jpg" },
      "idCard": { "documentId": "I2", "customerId": "C1", "side": "back" } },
    { "selfie": { "documentId": "S2", "customerId": "C2", "url": "https://files.example.com/s2.jpg" },
      "idCard": { "documentId": "I3", "customerId": "C2", "side": "front" } }
  ],
  "count": 3,
  "unmatchedLeft": [
    { "documentId": "S3", "customerId": "C3", "url": "https://files.example.com/s3.jpg" },
    { "documentId": "S4", "url": "https://files.example.com/s4.jpg" }
  ],
  "unmatchedRight": [
    { "documentId": "I9", "customerId": "C9", "side": "front" }
  ]
}
```

`S1` matches two ID cards (front and back), so with `multipleMatches: "all"` it is in two pairs. `S3` has no ID card,
`S4` has no `customerId`, and nobody has `C9`: with `joinType: "inner"` they are not in `pairs`, only in `unmatchedLeft` /
`unmatchedRight`. With `joinType: "left"`, `pairs` would also hold `{ "selfie": S3, "idCard": null }` and `{ "selfie": S4, "idCard": null }`.

A node after it reads `context.pairs`, a Loop over the pairs uses `collectionPath: "nodes.join-1.pairs"` and then
`currentItem.selfie.url` / `currentItem.idCard.side`.

## Fields

| Path | Type | Required | Meaning |
|---|---|---|---|
| `nodeId` | string | yes | unique id in the workflow |
| `nodeCode` | string | yes | always `"workflow.join"` |
| `nodeType` | string | yes | always `"join"` |
| `displayName` | string | yes | label |
| `metadata.mode` | string | yes | how the lists are combined. Now only `"byKey"`. Any other value: the node fails (`JOIN_UNSUPPORTED_MODE`); the builder reports it before export |
| `metadata.leftCollectionPath` | string | yes | path of the **left list**: `context.<field>`, `global.<name>` (`input.<name>` = alias), `nodes.<nodeId>.<field>`, or JSONPath `$.…` on the context. Same path rules as `collectionPath` of Filter / Loop / Aggregate ([data-scopes.md](data-scopes.md), [node-references.md](node-references.md)) |
| `metadata.leftAlias` | string | yes | name of the left item. It is used (1) in the key paths, as the `itemAlias` of a Filter is used in its conditions, and (2) as the key of the left item in every pair of the output. Letters, digits, `_`, `-`; not `global`, `input`, `context`, `secret`, `nodes` |
| `metadata.rightCollectionPath` | string | yes | path of the **right list**, same rules as `leftCollectionPath` |
| `metadata.rightAlias` | string | yes | name of the right item, same rules as `leftAlias`; must differ from it |
| `metadata.keys` | array | yes (`byKey`) | one or more key pairs `{ leftKey, rightKey }`. Two items belong together when **every** pair is equal (several pairs = a composite key, e.g. `customerId` and `role`) |
| `metadata.keys[].leftKey` | string | yes | what to read from the left item, written with `leftAlias`: `selfie.customerId`, `selfie.person.id`, `selfie.ids[0]`, or `selfie` alone for the item itself (a list of strings). It can only read the left item, never `global` / `context` / `nodes` |
| `metadata.keys[].rightKey` | string | yes | the same for the right item, written with `rightAlias` |
| `metadata.joinType` | string | yes | `"inner"` (default): only items that found a partner · `"left"`: also every left item without a partner, paired with `null` · `"right"`: also every right item without a partner, with `null` on the left · `"full"`: both |
| `metadata.multipleMatches` | string | yes | what happens when a left item matches several right items. `"all"` (default): one pair per match, as in SQL · `"first"`: only the first right item in list order |
| `metadata.outputVariable` | string | yes | name of the output key that holds the list of pairs. Letters, digits, `_`, `-`; no dot; not `count`, `unmatchedLeft`, `unmatchedRight` (upper and lower case are treated as the same) |

The builder writes every key path with its alias. A path saved without it (`customerId`) is read as `<alias>.customerId`
when the workflow is imported, as for Filter conditions.

## Output (= `context` of the next node, and `nodes.<nodeId>`)

```json
{
  "<outputVariable>": [ { "<leftAlias>": { … } | null, "<rightAlias>": { … } | null } ],
  "count": 0,
  "unmatchedLeft": [ … ],
  "unmatchedRight": [ … ]
}
```

| Key | Type | Meaning |
|---|---|---|
| `<outputVariable>` | array | the pairs (always a list, `[]` when there are none). Each pair is an object with exactly two keys, `<leftAlias>` and `<rightAlias>`, each holding **the whole item** as it is in its list. `null` only on the side that found no partner (`left` / `right` / `full` joins) |
| `count` | integer | the number of pairs in `<outputVariable>` |
| `unmatchedLeft` | array | the left items that are in **no** pair with a right item, in left order, whatever the `joinType` (with `left` / `full` they are also in `<outputVariable>` with `null`) |
| `unmatchedRight` | array | the right items that are in no pair with a left item, in right order, whatever the `joinType` |

The output has exactly these four keys. The items keep their values and types; the node copies them, it does not change them.

## What the backend has to do (`mode: "byKey"`)

1. **Read both lists.** A path that does not exist or whose value is `null` makes the node fail (the rule for every missing
   path). A value that is not a list fails with `JOIN_NOT_A_LIST`. An empty list is fine.
2. **Compute the key of every item.** For each pair of `keys`, read `leftKey` on the left item (the alias stands for the
   item) and `rightKey` on the right item. A path that does not exist on that item, `null` and `""` are a **missing** key
   part, not an error. An item with any missing key part **has no key**: it never matches (as `NULL` in SQL) and goes to
   `unmatchedLeft` / `unmatchedRight`.
3. **Compare.** Two keys are equal when every part is equal:
   * a string, a number and a boolean are compared by their text: `"C1"` = `"C1"`, `1` = `"1"`, `1.0` = `1`, `true` = `"true"`.
     Text is compared exactly: upper and lower case differ, spaces are not trimmed (`"c1"` ≠ `"C1"`, `"C1 "` ≠ `"C1"`).
   * an object or a list as a key part is equal to the same JSON value (same keys with equal values, key order does not matter).
4. **Pair**, in order of the left list. For each left item, in order:
   * take the right items with an equal key, in order of the right list; with `multipleMatches: "first"`, only the first of them;
   * add one pair `{ <leftAlias>: left, <rightAlias>: right }` per right item taken;
   * when none is taken: add the item to `unmatchedLeft`, and with `joinType` `left` or `full` also add `{ <leftAlias>: left, <rightAlias>: null }`.
5. **Right items without a partner**: every right item that is in no pair (also one that matched a key but was not taken
   because of `multipleMatches: "first"`) goes to `unmatchedRight`, in right order; with `joinType` `right` or `full` also add
   `{ <leftAlias>: null, <rightAlias>: right }` for each, **after** the pairs of step 4.
6. Write the four keys; `count` = number of pairs. With two empty lists the output is
   `{ "<outputVariable>": [], "count": 0, "unmatchedLeft": [], "unmatchedRight": [] }` and the node **succeeds**.

Several left items may pair with the same right item (two selfies of `C1` both get the front card), and with
`multipleMatches: "first"` each of them gets the first right item. Duplicates are never removed.

A lookup table of the right list by key (hash join) gives the same result as comparing every pair and is the suggested way.

### Errors (the node fails: `NODE_EXECUTION_FAILED`, with the reason in the message)

| Case | Reason (proposal) |
|---|---|
| a list path does not exist, or its value is `null` | the rule for every missing path: the node fails. It does not put out empty lists |
| the value at a list path is not a list | `JOIN_NOT_A_LIST` |
| `mode` is not `byKey` | `JOIN_UNSUPPORTED_MODE` (the builder reports it before export) |
| `keys` empty, the two aliases equal or empty, `joinType` / `multipleMatches` unknown, `outputVariable` empty or reserved | `JOIN_INVALID_ARGUMENT` (the builder reports it before export) |
| a key path does not start with the alias of its side | `JOIN_INVALID_PATH` (the builder reports it before export) |

A missing key inside an item is never an error (step 2). If a workflow must stop when something did not match, put a
Switch after the node on `context.unmatchedLeft` (for example with a Filter / Aggregate count) or compare `context.count`.

## Edges

One incoming and one outgoing edge, like HTTP / Set Variable / Filter / Aggregate (no special handles). The two lists are
**not** two incoming edges: they are read by path. When the lists come from two branches, join the branches with a
[Merge](node-merge.md) first and read `context.<branch>.…`, or read `nodes.<nodeId>.…` of the two nodes. The node can sit
inside a Loop body.

## Later modes

Planned on the same node, chosen by `mode`; not built yet, the builder reports them as not supported:

| `mode` | Output (proposal) | Fields it uses |
|---|---|---|
| `append` | `{ <outputVariable>: [...left, ...right], count }`: one list after the other | the two list paths, `outputVariable` |
| `byPosition` | pair *i* = `{ <leftAlias>: left[i], <rightAlias>: right[i] }`; the longer list's extra items paired with `null` | the two list paths, the aliases, `outputVariable` |

`keys`, `joinType` and `multipleMatches` would be ignored there. The exact rules come with those modes.

## What the builder checks (Validate)

* `mode` other than `byKey`.
* `leftCollectionPath` / `rightCollectionPath` empty. Both are path fields like any `collectionPath`: the `nodes.<nodeId>`,
  `context` and `global` checks apply to them, and renaming a nodeId rewrites them.
* `leftAlias` / `rightAlias` empty, not a valid name, the name of a data scope (`global`, `input`, `context`, `secret`, `nodes`), or the same.
* `keys` with no pair; a key path that is empty, not complete (`selfie.`) or not starting with the alias of its side
  (`global.x`; a name typed without the alias, `customerId`, gets it when the field is left).
* `joinType` / `multipleMatches` not one of the values above (only possible by editing the node JSON).
* `outputVariable` empty, not a valid name, or `count` / `unmatchedLeft` / `unmatchedRight`.
* After the node: `context.x` other than the four output keys, and `nodes.<nodeId>.x` other than those, are reported.

In the panel, each key field suggests the alias of its own side and, when that list comes from a schema, the fields of one
of its items (`selfie.customerId`). Renaming an alias rewrites the key paths of its side. The Data scopes panel and the
suggestions of later nodes show `<outputVariable>` as a list of pairs whose two fields carry the item fields of each list
(`null` added on the side that can miss), `count` as an integer, and the two `unmatched` lists with the item type of their list.

## Open points for the backend

| # | Point | Proposal |
|---|---|---|
| 1 | Compare text keys without case / spaces (`"c1"` = `"C1 "`) | not now; an option `caseSensitive` / `trim` can be added. Until then, clean the keys with a Set Variable before |
| 2 | `1` = `"1"` across types | yes (step 3), since ids often come as a number from one source and as text from another |
| 3 | Order of `right` / `full` joins | left order first, unmatched right items at the end (step 5) |
| 4 | Very large lists | no limit set by the builder; a hash join is linear |
