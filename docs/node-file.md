# Node definition: File (`file`)

> **New node (23 Dec 2026), to be implemented by the backend.** The builder adds, edits, exports, imports and checks it.
> No backend code exists yet and no workflow was run. Key names are the builder's choice; the backend follows them.

A File node does **one operation on one file** and puts out **a new file**. The source file is never changed.
Which operation is set by `metadata.operation`, so later operations (merge files, image to PDF, …) can be added
to the same node type without a new `nodeType`. The first and only operation for now is **`pdfPages`**: keep
some pages of a PDF, with `skip` and `take`.

## Files between nodes: the file object

Nodes never pass file bytes through `context`, `global` or `nodes.<nodeId>`. They pass a small **file object**:

```json
{
  "fileId": "f_7c1e9a52",
  "fileName": "hop-dong.pdf",
  "mimeType": "application/pdf",
  "size": 482113
}
```

| Key | Type | Meaning |
|---|---|---|
| `fileId` | string | id the backend uses to find the bytes in its own file storage |
| `fileName` | string | file name with extension, for display and for the name of files made from it |
| `mimeType` | string | e.g. `application/pdf`, `image/jpeg` |
| `size` | integer | size in bytes |

How the engine resolves it:

1. The bytes live in the backend's own storage, keyed by `fileId`, for example Azure Blob Storage under
   `runs/<executionId>/<fileId>`. Storage, container and key layout are the backend's choice; the workflow JSON never
   holds a link, a key or the bytes.
2. A node that reads a file reads the file object at its path, then loads the bytes by `fileId`.
3. A node that makes a file writes the bytes to the storage under a **new** `fileId` and puts out a new file object.
4. A file object comes from whatever node produces one: a node that downloads a file (an HTTP binary response is a
   possible later step, not part of this node), the workflow input (a Start input field of type `object` that holds
   a file object), or another File node.
5. Files of a run may be deleted when the run is over (retention is the backend's choice).

## Example (exactly what the builder exports)

```json
{
  "nodeId": "file-1",
  "nodeCode": "workflow.file",
  "nodeType": "file",
  "displayName": "First 3 pages after the cover",
  "metadata": {
    "operation": "pdfPages",
    "filePath": "nodes.http-1.file",
    "skip": 1,
    "take": 3
  },
  "position": { "X": 420, "Y": 260 }
}
```

The same node with `take` empty in the builder (keep every page after `skip`) has **no `take` key**:

```json
"metadata": { "operation": "pdfPages", "filePath": "context.file", "skip": 2 }
```

## Fields

| Path | Type | Required | Meaning |
|---|---|---|---|
| `nodeId` | string | yes | unique id in the workflow |
| `nodeCode` | string | yes | always `"workflow.file"` |
| `nodeType` | string | yes | always `"file"` |
| `displayName` | string | yes | label |
| `metadata.operation` | string | yes | what to do. Only `"pdfPages"` exists for now. An unknown value is an error (the node fails) |
| `metadata.filePath` | string | yes | path of the **file object** to read: `nodes.<nodeId>.<field>`, `context.<field>`, `global.<name>` (`input.<name>` = alias), or JSONPath `$.…` on the context. Same path rules as every other path field ([data-scopes.md](data-scopes.md), [node-references.md](node-references.md)) |
| `metadata.skip` | integer ≥ 0 | yes for `pdfPages` (the builder always writes it, `0` when empty) | number of pages to leave out at the start. Treat a missing key as `0` |
| `metadata.take` | integer ≥ 1 | no | number of pages to keep after `skip`. **Missing key = every page that is left** |

`skip` and `take` are plain numbers, not paths.

## Output (= `context` of the next node, and `nodes.<nodeId>`)

```json
{
  "file": {
    "fileId": "f_2b90d1e4",
    "fileName": "hop-dong_p2-4.pdf",
    "mimeType": "application/pdf",
    "size": 120944
  },
  "pageCount": 3
}
```

| Key | Type | Meaning |
|---|---|---|
| `file` | file object | the new file, under a new `fileId` |
| `pageCount` | integer | number of pages of the new file (always 1 or more) |

The output has exactly these two keys. The next node reads `context.file`; any later node reads `nodes.<nodeId>.file`,
for example a second File node with `"filePath": "nodes.file-1.file"`.

## `pdfPages`: skip and take

Pages are counted from 1. With `N` = number of pages of the source PDF:

* The node keeps pages `skip + 1` up to `min(skip + take, N)`, in their original order. Without `take`, up to `N`.
* Example: `N = 10`, `skip = 2`, `take = 3` → pages 3, 4, 5. `skip = 0`, `take = 1` → page 1 only. `skip = 8`, no `take` → pages 9, 10.
* `take` larger than what is left is **not** an error: the node keeps what is left (`N = 10`, `skip = 8`, `take = 5` → pages 9, 10; `pageCount` 2).
* The new PDF keeps the pages as they are (content, size, rotation). Bookmarks, form fields and links to pages that were
  left out may be dropped; that is fine.

### Errors (the node fails, like any node error: `NODE_EXECUTION_FAILED`, with the reason in the message)

| Case | Reason |
|---|---|
| `skip >= N`: no page is left | `FILE_NO_PAGES_LEFT` — say `N` and `skip` in the message |
| `take` is `0` or negative, `skip` negative, either not a whole number | `FILE_INVALID_ARGUMENT` (the builder reports these before export, see below) |
| `filePath` does not exist, or its value is `null` (e.g. read from a node that did not run) | the same rule as every missing path: the node fails. It does not put out `null` |
| the value at `filePath` is not a file object (no `fileId`), or a list of file objects | `FILE_INVALID_INPUT`. One file per node; to work on a list, put the node in a Loop body |
| `fileId` is not found in the storage | `FILE_NOT_FOUND` |
| the file is not a PDF: `mimeType` is not `application/pdf`, **or** the bytes do not start with `%PDF-` | `FILE_NOT_PDF`. Check the bytes too, a wrong `mimeType` must not get through |
| the PDF is damaged or password protected | `FILE_UNREADABLE_PDF` |
| unknown `operation` | `FILE_UNKNOWN_OPERATION` |

The error codes are proposals; the backend may use its own, as long as the cases stay apart.

### Output file name

`<name of the source without .pdf>_p<first>-<last>.pdf`, with the page numbers of the **source** that were kept:

* `hop-dong.pdf`, pages 2 to 4 → `hop-dong_p2-4.pdf`
* one page kept (page 3) → `hop-dong_p3.pdf`
* a source name without `.pdf` (`scan`) → `scan_p2-4.pdf`

`mimeType` of the output is always `application/pdf`; `size` is the size of the new bytes.

### Implementation note (.NET)

PdfSharp (or PdfSharpCore) is enough: open the source with `PdfReader.Open(stream, PdfDocumentOpenMode.Import)`,
add pages `skip … skip + take - 1` (0-based) to a new `PdfDocument`, save to a stream, write the stream to the storage.

## Edges

One incoming and one outgoing edge, like HTTP / Set Variable (no special handles). The node can sit inside a Loop body.

## What the builder checks (Validate)

* `operation` empty or unknown.
* `filePath` empty, a link itself (`https://…`, `data:`), of a known type that is not an object (for example
  `nodes.file-1.pageCount`, an `integer`), or an object whose fields are known and have no `fileId`.
  Nothing is reported when the type is not known (HTTP or Tool output, `any`).
* `skip` that is not a whole number of 0 or more; `take` that is `0`, or not a whole number of 1 or more.
* `filePath` is a path field like the others: the `nodes.<nodeId>` and `context` / `global` checks apply to it.
* After the node: `context.x` other than `file` and `pageCount`, and `nodes.<nodeId>.x` other than those two, are reported.

The builder shows the output in the Data scopes panel and suggests `nodes.<nodeId>.file`, `nodes.<nodeId>.file.fileId`,
… and `nodes.<nodeId>.pageCount` in later nodes.

## Open points for the backend

| # | Point | State |
|---|---|---|
| 1 | Which node produces the first file object in a real workflow (HTTP binary response, a download node, the Start input) | not decided; not part of this node |
| 2 | Retention of run files in the storage | backend's choice |
| 3 | Should `skip` / `take` later also accept a path (for example `context.pageCount`)? | not now: numbers only |
