# Node definition: Set Variable (`set_variable`)

Mapping node. `mappings[]` build a **new output object**; that output becomes the `context` of the next node only. The node never writes to `global` by itself — `globalOutputs[]` copies fields of its own output into `global`.

## Example (exactly what the builder exports)
```json
{
  "nodeId": "set-variable-1",
  "nodeCode": "workflow.set_variable",
  "nodeType": "set_variable",
  "displayName": "Map customer",
  "metadata": {
    "mappings": [
      { "targetField": "customerId",   "sourcePath": "context.customer.id" },
      { "targetField": "policyNumber", "sourcePath": "global.policyNumber" },
      { "targetField": "channel",      "literal": "web" },
      { "targetField": "retryLimit",   "literal": 3 },
      { "targetField": "active",       "literal": true }
    ],
    "globalOutputs": [
      { "name": "customerId", "sourcePath": "customerId" }
    ]
  },
  "position": { "X": 300, "Y": 250 }
}
```
Output of this node (= context of the next node): `{ "customerId": …, "policyNumber": …, "channel": "web", "retryLimit": 3, "active": true }`.

## Fields
| Path | Type | Required | Meaning |
|---|---|---|---|
| `nodeId` | string | yes | unique id in the workflow (used by edges) |
| `nodeCode` | string | yes | always `"workflow.set_variable"` |
| `nodeType` | string | yes | always `"set_variable"` |
| `displayName` | string | yes | label |
| `metadata.mappings[]` | array | yes (≥ 1 expected) | one entry per output field, evaluated in order |
| `mappings[].targetField` | string | yes | field name in the new output. Pattern `^[A-Za-z_][A-Za-z0-9_.-]*$`, unique within the node |
| `mappings[].sourcePath` | string | one of the two | path read at run time: `context.…`, `global.…` (`input.…` = alias), or JSONPath `$.…` on the context |
| `mappings[].literal` | any JSON | one of the two | constant (string, number, boolean, object, array, null). Exactly one of `sourcePath` / `literal` per entry |
| `metadata.globalOutputs[]` | array | no | omitted when empty |
| `globalOutputs[].name` | string | yes | global name to create (`global.<name>`) |
| `globalOutputs[].sourcePath` | string | yes | path **in this node's output**, e.g. `customerId` |

## Rules
* `globalOutputs` is not allowed when the node is inside a Loop body.
* Since 31 Dec 2026 every node type except Start, End and Conditional Split can have `globalOutputs` in the same shape; see [global-outputs.md](global-outputs.md).
* `globalOutputs[].name` must not be `executionId`, a field of `Start.inputSchema`, or start with `input`; unique within the node.
* A `sourcePath` that does not exist is an error, never a silent `null`/empty value (`GLOBAL_EXPORT_SOURCE_MISSING` for `globalOutputs`; the node fails for `mappings`).
* One incoming and one outgoing edge, like HTTP / Tool (no special handles).
* Unknown keys inside a mapping entry are preserved by the builder when it re-exports.

## Older shape still accepted by the builder on import
`metadata.variables[] { name, valuePath | value }` → read as `mappings[] { targetField, sourcePath | literal }`; `nodeType: "variable"` is accepted as an alias of `set_variable`.

## JSON Schema (draft 2020-12) of the node
```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "set_variable node",
  "type": "object",
  "required": ["nodeId", "nodeCode", "nodeType", "displayName", "metadata"],
  "properties": {
    "nodeId": { "type": "string", "minLength": 1 },
    "nodeCode": { "const": "workflow.set_variable" },
    "nodeType": { "const": "set_variable" },
    "displayName": { "type": "string" },
    "metadata": {
      "type": "object",
      "required": ["mappings"],
      "additionalProperties": false,
      "properties": {
        "mappings": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "object",
            "required": ["targetField"],
            "properties": {
              "targetField": { "type": "string", "pattern": "^[A-Za-z_][A-Za-z0-9_.-]*$" },
              "sourcePath": { "type": "string", "minLength": 1 },
              "literal": {}
            },
            "oneOf": [
              { "required": ["sourcePath"], "not": { "required": ["literal"] } },
              { "required": ["literal"], "not": { "required": ["sourcePath"] } }
            ]
          }
        },
        "globalOutputs": {
          "type": "array",
          "items": {
            "type": "object",
            "required": ["name", "sourcePath"],
            "additionalProperties": false,
            "properties": {
              "name": { "type": "string", "minLength": 1, "not": { "enum": ["executionId"] }, "pattern": "^(?!input)" },
              "sourcePath": { "type": "string", "minLength": 1 }
            }
          }
        }
      }
    },
    "position": {
      "type": "object",
      "properties": { "X": { "type": "number" }, "Y": { "type": "number" } }
    }
  }
}
```
Not expressible in the schema (backend must check): `targetField` / `globalOutputs.name` uniqueness, names equal to `Start.inputSchema` fields, not in a Loop body.

## Unconfirmed (please confirm or correct)
1. Key name `literal` for constants (taken from "sourcePath hoặc literal").
2. A dotted `targetField` (e.g. `customer.id`) building nested output.
3. Whether `sourcePath` is resolved against `context` first when no prefix is given.
