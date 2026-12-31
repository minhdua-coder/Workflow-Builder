# Function expressions: `=last(split(context.q, '.'))`

Status: defined by the builder on 31 Dec 2026 at anh Đua's request. **The backend still has to implement it.**
The exported workflow JSON gets **no new key**: an expression is the text of a field that already takes a variable path or a
placeholder. Workflows without expressions do not change. Code in the builder: `js/expr.js` (parser, evaluator, checks), suggestions
in `js/autocomplete.js`. This file is the spec: a .NET implementation needs no JavaScript engine, only this grammar and the functions below.

Style: Power Automate / Excel. A function call nests other calls, paths and literals. There are **no operators** (`+`, `==`, `&&`):
everything is a function, so the grammar stays small and `-` inside a nodeId (`agent-1`) is never a minus.

## 1. Where an expression can be written

| Field | Form | Example |
|---|---|---|
| a field that is one variable path: Set Variable `mappings[].sourcePath`, Loop / Filter / Conditional Split / Aggregate `collectionPath`, Join `leftCollectionPath` / `rightCollectionPath`, Switch `expressionPath`, If/Else `conditions[].property`, Agent `promptPaths[].path` / `filePaths[].path`, Tool `argumentBindings[].value`, HTTP `queryBindings[].value`, File `filePath` | the whole field starts with `=` | `"sourcePath": "=last(split(context.q, '.'))"` |
| text with placeholders: HTTP `url`, header values, `body` | `{{= … }}`, any number of them, beside normal placeholders | `"url": "https://api/x/{{= lower(context.code) }}?id={{context:id}}"` |
| item fields: Filter / Conditional Split `conditions[].path`, Aggregate `valuePath`, Join `keys[].leftKey` / `rightKey` | the whole field starts with `=`; paths inside read the item by its alias, as the plain field does | `"path": "=lower(item.status)"`, `"leftKey": "=upper(left.code)"` |

* **A field is an expression when its first character after spaces is `=`.** Otherwise it is a plain path, read exactly as today.
* A placeholder expression starts with `{{`, optional spaces, `=` and ends at the first `}}` that is not inside a `'…'` text.
* Not an expression (a leading `=` is plain text there): `globalOutputs[].sourcePath` (a path in the node's own output), Set Variable
  `literal`, `targetField`, aliases, names, Switch case values, Filter / If/Else condition **values**, Agent / Loop settings.
* Environment variables `{{$KEY}}` are filled in on export before the backend sees the text. Inside an expression put them in quotes:
  `=concat('{{$BASE_URL}}', '/cases')` (a value with a `'` would break it).

## 2. Grammar

```
field        = ws "=" ws expr ws                       (the whole field)
placeholder  = "{{" ws "=" ws expr ws "}}"             (inside url / header value / body)
expr         = call | path | literal
call         = name ws "(" ws [ expr { ws "," ws expr } ] ws ")"
name         = letter_ { letter_ | digit }             (function name, case-insensitive)
path         = segment { "." segment }                 (first segment: see 3.)
segment      = idstart { idchar }    | digit { idchar }  (a later segment may start with a digit: a GUID nodeId)
idstart      = "A"–"Z" | "a"–"z" | "_" | "$"
idchar       = idstart | digit | "-"
literal      = text | number | "true" | "false" | "null"   (true / false / null: case-insensitive)
text         = "'" { any character except "'" | "''" } "'"  ('' is one quote: 'It''s' = It's; no backslash escapes)
number       = [ "-" ] digit { digit } [ "." digit { digit } ] [ ( "e" | "E" ) [ "+" | "-" ] digit { digit } ]
ws           = { space | tab | CR | LF }
```

* A name followed by `(` is a function call; a name with a dot followed by `(` is an error. A name without `(` is a path, unless it is
  `true`, `false` or `null`.
* A number may start with `-` only when a digit follows. A number directly followed by a letter (`12abc`) is an error.
* Not in the grammar (errors): double quotes `"…"` (in a JSON body they would end the JSON string), brackets without a function,
  `[0]` indexes in paths (use `first` / `last`), `{{ }}` inside an expression, operators.
* Limits: an expression of at most 4000 characters, at most 32 calls inside each other.

## 3. Paths inside an expression

A path reads a value exactly as the same text in a plain path field of that node would ([data-scopes.md](data-scopes.md),
[node-references.md](node-references.md), [global-outputs.md](global-outputs.md)):

| Path | Reads |
|---|---|
| `context.a.b`, `$.a.b`, `$.context.a` | the context (output of the node right before) |
| `context`, `$` | the whole context |
| `global.x`, `input.x`, `$.global.x` | the run-wide value (Start input, `executionId`, `globalOutputs`) |
| `nodes.<nodeId>.a`, `$.nodes.<nodeId>.a`, `nodes.<nodeId>` | the output of an earlier node |
| `<itemAlias>.a`, `<itemAlias>` | item fields only: the current item (Filter / Split / Aggregate `itemAlias`, Join `leftAlias` / `rightAlias`) |

Scope names are lower case. In an item field every path must start with the alias (as the plain field). Any other first segment is
an error (`foo` is not a path: text is written `'foo'`). `secret:` is not available inside expressions.

## 4. Evaluation

1. Values are JSON values: text (string), number (IEEE 754 double), true / false, null, list (array), object.
2. Arguments are worked out left to right, **except** `if` (only the chosen branch) and `coalesce` (stops at the first value that is
   not null). A path in a branch that is not taken is never read.
3. **A path that does not exist fails the node**, the same rule as for plain paths (a missing value is never silently null). Reading a
   field of `null` counts as a path that does not exist. Exception: a path written directly as an argument of `coalesce` counts as
   `null` when it does not exist, so `coalesce(context.nickname, context.name)` is the way to read an optional field.
   `nodes.<id>` of a node that did not run is `null` (as today).
4. "Text" arguments: a text is used as it is; a number or true / false is converted with `toString`; a list or object is an error.
5. The result replaces what the path would have given in that field: Set Variable maps it, `collectionPath` must give a list (else the
   node fails as with a path to a non-list), Switch compares it with the case values, If/Else compares it, Agent `promptPaths` /
   `filePaths` send it, and so on. An expression can give any type.
6. In a placeholder `{{= … }}` the result is converted to text: text as it is, number / true / false with `toString`, `null` → empty
   text, list / object → compact JSON. Then insert it the way the backend inserts the value of a `{{context:x}}` placeholder in that
   field (the same URL encoding in `url`, the same JSON escaping in `body`, if it does that today).

## 5. Functions

Names are case-insensitive (`toNumber` = `TONUMBER`). Wrong count of values → the workflow is invalid (see 6.).

| Function | Result | Rules | Examples |
|---|---|---|---|
| `split(text, separator)` | list of texts | cuts at every separator, ordinal and case-sensitive; empty parts are kept; text `null` → `null`; separator empty or `null` → error | `split('a.b.c','.')` → `["a","b","c"]`, `split('a..b','.')` → `["a","","b"]`, `split('','.')` → `[""]` |
| `join(list, separator)` | text | items converted with `toString`, `null` items → empty text; list `null` → `null`; not a list → error; separator `null` → error | `join(['x'…],', ')`, `join(split('a.b','.'),'/')` → `"a/b"` |
| `first(value)` | item | list → first item; text → first character; empty → `null`; `null` → `null`; other types → error | `first(split('a.b','.'))` → `"a"` |
| `last(value)` | item | as `first`, the last item / character | `last(split('a.b.c','.'))` → `"c"` |
| `trim(text)` | text | removes white space at both ends (Unicode White_Space: `string.Trim()` / JS `trim`); `null` → `null` | `trim('  a ')` → `"a"` |
| `upper(text)` / `lower(text)` | text | culture-invariant (`ToUpperInvariant` / `ToLowerInvariant`); `null` → `null` | `upper('nguyễn')` → `"NGUYỄN"` |
| `replace(text, old, new)` | text | every occurrence, ordinal, case-sensitive; `new` `null` → empty text; `old` empty or `null` → error; text `null` → `null` | `replace('090-123','-','')` → `"090123"` |
| `concat(value, …)` | text | 1 or more values, each converted with `toString`, `null` → empty text; list / object → error | `concat(context.first,' ',context.last)` |
| `substring(text, start, length?)` | text | `start` 0-based; `start` and `length` whole numbers ≥ 0 (`2.0` is fine), else error; counted in UTF-16 code units (`string.Length`); no error past the end: `start` ≥ length → `""`, the length is cut at the end; text `null` → `null` | `substring('abcdef',2,3)` → `"cde"`, `substring('abc',5)` → `""` |
| `length(value)` | number | text → UTF-16 code units; list → items; object → keys; `null` → `0`; number / true / false → error | `length(context.documents)` |
| `if(condition, whenTrue, whenFalse)` | value | condition must be `true` / `false`; `null` counts as `false`; any other type → error (no "truthy" text or numbers); only the chosen value is worked out | `if(equals(context.status,'ok'),'Pass','Review')` |
| `equals(a, b)` | true / false | no conversion: same type and value; numbers by value (`1` = `1.0`); text ordinal, case-sensitive; `null` = `null`; lists item by item; objects: same keys (order does not matter) with equal values | `equals('1',1)` → `false` |
| `coalesce(value, …)` | value | the first value that is not `null`, else `null`; a path argument that does not exist counts as `null` (4.3) | `coalesce(context.nickname, context.name, '—')` |
| `toNumber(value)` | number | number as it is; text: trimmed, must match `-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?` (dot for decimals, no thousand separators), parsed invariant; `null` → `null`; anything else → error | `toNumber(' 3.5 ')` → `3.5`, `toNumber('1,000')` → error |
| `toString(value)` | text | text as it is; number as JSON writes it (`3`, `2.5`, `-0.125`, no `.0`); `true` / `false`; `null` → `null`; list / object → compact JSON (no spaces, keys in their order, non-ASCII not escaped: `JavaScriptEncoder.UnsafeRelaxedJsonEscaping`) | `toString(2.50)` → `"2.5"` |

Numbers of 1e21 or more or below 1e-6 may be written differently by .NET and the builder's preview (`1E+21` / `1e+21`); not covered.

## 6. Errors

| When | Code (proposal) | What happens |
|---|---|---|
| Save / publish: syntax error, unknown function, wrong number of values, a path that starts with an unknown name, an item path without the alias | `EXPRESSION_INVALID` | the workflow is rejected; list each field (`metadata.mappings[0].sourcePath`), the message and the character position |
| Run: a path that does not exist (4.3), a wrong type (`upper` of a list, `if` with a text), `toNumber` of text that is no number, an empty separator from data, `substring` with a negative number | `EXPRESSION_FAILED` | the node fails; `errorJson` holds `{ field, expression, function, position, message }` |

The builder's Validate reports every `EXPRESSION_INVALID` case before export, with the character position.

## 7. Examples

Context `{ "q": "a.b.c", "firstName": "an", "lastName": "đua", "status": "ok", "phone": "090-123-456" }`:

```json
{ "mappings": [
  { "targetField": "tail",   "sourcePath": "=last(split(context.q, '.'))" },
  { "targetField": "name",   "sourcePath": "=upper(trim(concat(context.firstName, ' ', context.lastName)))" },
  { "targetField": "result", "sourcePath": "=if(equals(context.status, 'ok'), 'Pass', 'Review')" },
  { "targetField": "phone",  "sourcePath": "=replace(context.phone, '-', '')" },
  { "targetField": "nick",   "sourcePath": "=coalesce(context.nickname, context.firstName)" } ] }
```

Output: `{ "tail": "c", "name": "AN ĐUA", "result": "Pass", "phone": "090123456", "nick": "an" }`.

HTTP: `"url": "https://api.test/cases/{{= last(split(nodes.start-node.caseKey, '/')) }}"`,
`"body": "{ \"code\": \"{{= upper(context.code) }}\", \"n\": {{= length(context.items) }} }"`.

Switch: `"expressionPath": "=lower(trim(context.status))"` with case values `approved`, `rejected`.
Filter condition: `{ "path": "=lower(item.status)", "operator": "equals", "value": "valid" }`.

## 8. What the builder does (UI only)

* Typing `=` in a path field (or `{{=` in url / header / body) suggests the functions with their signature; inside `( )` the row on
  top shows the function and which value comes now; paths are suggested as in a plain field (`context.`, `global.`, `nodes.`, `$.`,
  the item alias).
* A tip above the field shows `✓ valid` or the first error, and the result worked out with the data of the last run that was read
  from the backend ([run-samples.md](run-samples.md): one sample per field, long text shortened, every item of a list is the same sample item).
* Validate reports the errors of 6. (`EXPRESSION_INVALID`) with the field and the character position, and the references inside an
  expression are checked like plain paths (unknown `nodes.<id>`, `global.x` not set, a context field that is not there).
* Renaming a nodeId, changing an itemAlias and putting a node in between rewrite the paths inside expressions too.

## 9. Open points for the backend

1. Error codes `EXPRESSION_INVALID` / `EXPRESSION_FAILED` and the `errorJson` keys are a proposal.
2. 4.3 "a field of `null` is a missing path": the same question is open for plain paths; whatever is chosen there should hold here.
3. Placeholder insertion (4.6): how `{{context:x}}` inserts a value today (URL encoding, JSON escaping, objects) was not checked.
4. Candidates for later, not in this version: `not`, `and`, `or`, `contains`, `startsWith`, `at(list, index)`, `formatDate`, `now`, maths.
