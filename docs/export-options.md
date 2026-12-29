# Export options (Export JSON dialog)

The Export JSON dialog has two options. Copy JSON and Download .json both use what the dialog shows.
The choice is remembered in this browser (localStorage key `wf-export-opts`).

| Option | Default | Effect |
|---|---|---|
| Wrap in workflowDefinition | off | off: `{ "version", "viewport", "nodes", "edges", "Groups"? }` · on: the same object inside `{ "workflowDefinition": … }` |
| Minify JSON | on | on: one line, no spaces · off: indented with 2 spaces |
| Fill {{$…}} from "<environment>" | on | on: every `{{$key}}` is replaced by its value from the workflow's environment · off: kept as text (docs/environments.md) |

Blocked edges and what comes after them are left out either way (docs/disabled-branches.md).

Import JSON accepts both shapes: `{ "workflowDefinition": { … } }` and the bare `{ nodes, edges, … }` object.
