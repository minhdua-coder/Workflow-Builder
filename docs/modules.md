# Source layout

The app has no build step. `index.html` holds the page markup and loads one stylesheet and a list of plain
(classic) scripts. Open `index.html` from disk or serve the folder from any static host (GitHub Pages serves
`main` as it is) and it works. Copy the whole folder: `index.html` needs `css/`, `js/` and `vendor/` next to it.

```
index.html          page markup, the <link> to the stylesheet and the <script> list
css/app.css         all styles
js/*.js             the app, one file per part (below)
vendor/elkjs/       the layout engine used by Arrange, loaded on first use (docs/arrange.md)
vendor/js-yaml/     YAML reader / writer for the Agent outputSchema text view, loaded first by index.html (window.jsyaml)
docs/               specs for the backend and notes on behaviour
```

## Files in `js/`, in load order

| File | What it holds |
|---|---|
| `config.js` | Sizes, node types (`TYPES`, `PALETTE`, icons), storage keys, helpers for Switch / Conditional Split / If/Else / Fork outputs and Merge inputs, which dots show and where (`dotSlots`, `dotTop`, docs/port-dots.md) |
| `state.js` | The `state` object, the selection, DOM handles (`$`, `canvas`, `world`, …), `svgEl` |
| `util.js` | `byId`, `toast`, screen ↔ canvas coordinates, `applyView` |
| `geometry.js` | Where ports sit and how every edge is drawn: `edgeGeom`, curves, steps, lanes, Loop return paths (`returnGeom`), which part of an edge is under the pointer |
| `port-sides.js` | Where the input / output dot of a node sits: left or top, right or bottom, Auto from where the connected nodes stand (`sideOf`), `placeDots`, `pinSides`, the panel choice and `portSides` in the JSON (docs/port-sides.md) |
| `node-size.js` | Node size: the grip at the bottom right of a node (drag, double-click = default), `setNodeSize`, `applySize`, `size` in the JSON (`sizeIn`, `sizeOut`), the Size row in the panel (docs/node-size.md). `sizeOf` in config.js reads `n.size` |
| `storage.js` | The workflow library in localStorage: `lib`, `persist`, `save`, the save status in the top bar |
| `node.js` | Add, draw, place, duplicate and remove nodes; Loop bodies; several nodes at once: delete, copy / cut / paste, duplicate (`placeClip`, docs/selection.md) |
| `edges.js` | Connect rules (`canConnect`), output and input dots, `renderEdges`, the Motion switch, the edge toolbar, dragging edges, `select` |
| `branches.js` | Blocked edges ("Block from here", debugging): which nodes and edges are off (`offParts`), greying them, `setEdgeBlocked`, `setOutputBlocked` (panel shortcut on a case / default / true / false output), `offFlagsToBlocks` (old "Disable branch" flags → blocks when a workflow is loaded), where a block ends the flow for Validate (`blockStops`), and what Export leaves out (`exportCut`, docs/disabled-branches.md) |
| `canvas.js` | Mouse and touch on the canvas: selection box on empty canvas, pan (Space / middle / right drag, one finger), zoom, drag nodes, draw a new edge, keyboard shortcuts (docs/selection.md) |
| `toolbar.js` | The component list, grouped by function (`PALETTE_GROUPS` in config.js, icons only with the name in a tooltip on hover or long-press, folded groups kept in localStorage; UI only, not in the JSON), drag or click to add, and Fit |
| `groups.js` | Groups: named frames around nodes (display only), picking several nodes (selection box, Shift+click; docs/selection.md), Group / Ungroup, collapse / expand (`setCollapsed`, `hiddenIn`, the block's stand-in node `groupProxy`, `drawnEnds` used by `renderEdges`, `layoutGraph` / `layoutUnfold` used by Arrange, `paintGroupRuns` used by the run view), the group panel (`renderGroupPanel`, called by `renderPanel` when a group is selected), `Groups` in the JSON (docs/groups.md) |
| `arrange.js` | Arrange with ELK (`planLayout`, `runElk`, `setLanes`), Arrange of a part (`arrangeScope`, `downstream`), Validate, Reset, the Export and Import dialogs |
| `align.js` | Align and distribute the selected nodes: the **Align ▾** button next to Arrange and its menu (left, center, right, top, middle, bottom, distribute horizontally / vertically), Alt+Shift+L / C / R / T / M / B / H / V, `alignUnits` (a collapsed group is one block), `alignPlan`, `alignRun` (one Undo step, activity log type `align`), `syncAlignMenu` (called by `syncLayoutBtn`), moving the selection with the arrow keys (`nudgeBy`, `nudgeFlush`: one Undo step per run of presses) (docs/align.md) |
| `node-meta.js` | Node metadata: defaults, conditions, cases, aliases, mappings, schemas, the File node's operations (docs/node-file.md), the Aggregate checks (docs/node-aggregate.md), the Join checks (docs/node-join.md), the Agent result cache settings (`cacheIn`, `cacheOut`, `cacheIssues`, docs/node-agent-cache.md), and the checks Validate runs on them |
| `node-ifelse.js` | The If/Else node (nodeType `if/else`): its one branch, the true / false outputs, export and import in the backend shape (`routeEdgeKey`, `elseRouteEdgeKey`), the panel editor, Validate checks and its output (the context passed on unchanged) (docs/node-if-else.md) |
| `node-fork.js` | The Fork node (nodeType `fork`): branches without a condition that all run, `mode` parallel / sequential, the output dots (no `default`), export and import (`mode`, `branches[{alias}]`), the panel editor, Validate checks and its output (the context passed on unchanged to every branch) (docs/node-fork.md) |
| `scopes.js` | Data scopes: what each node receives and produces (`contextAt`, `outputOf`, `varsAt`), the Data scopes panel |
| `node-refs.js` | Node references `nodes.<nodeId>.<field>`: what each node's output is for a later node (`nodeOutputFor`), Validate, suggestions, rename, the nodes section of the Data scopes panel, and the way back from the short-lived `previous` format (docs/node-references.md) |
| `ctx-follow.js` | When a node is put between two nodes (an edge end moved, or an edge deleted and connected again), the context references of the node after it (`context.x`, `$.x`, `{{context:x}}`) are rewritten to `nodes.<old source>.x` so they keep reading the same data: `ctxChain`, `followContext` (called by `save()`), `syncCtxChains` (open, undo / redo). The source is kept per node as `ctxFrom`, browser only (docs/node-references.md, "Inserting a node in between") |
| `workflow-json.js` | The exported format: `nodeToJson`, `buildDefinition`, `importWorkflow`, edge `Appearance` |
| `panel.js` | The config panel of a node, its editors (the Agent outputSchema as JSON / YAML text, the Agent Cache section) and the per-node JSON editor |
| `panel-edge.js` | The edge panel: a selected edge opens the right-hand panel like a node (Connection, Line: shape / pattern / width / colour, Label, Path, Debugging, Delete edge; calls `edgeAct` in edges.js), and the grip on the panel's left edge that changes its width (min 280 px, the canvas keeps at least 260 px, double-click or Home = 360 px, arrow keys ±16 px; kept in localStorage `wf-panel-width-v1`, not in the workflow) |
| `ai-edit.js` | AI edit: the prompt box in the node panel, sent with the node JSON, the empty template of its type, the variables it can read, its spec (docs/) and the workflow JSON to the local LLM service of PowerTools (default `http://localhost:47821`, `POST /api/chat`); the answer checked and shown as a diff, Apply through `applyNodeJson` (one Undo step). The AI settings dialog (top bar ✨ AI): service address, instructions and spec / context for every prompt, kept with the last prompt of each node in localStorage `wf-llm-v1` (docs/ai-edit.md) |
| `ai-review.js` | AI Review: top bar 🔍 AI Review opens a panel on the canvas; Review sends the workflow JSON, what each node can read, the environment variable names (no values), the Validate problems and the docs/ specs to the same LLM service as AI edit, shows the issues by node (click = select and centre), Preview fix / Apply of a text replacement through `applyNodeJson` (docs/ai-review.md) |
| `autocomplete.js` | Variable suggestions in `{{ }}` and in variable fields |
| `expr.js` | Function expressions `=last(split(context.q, '.'))` and `{{= … }}`: the functions (`EXPR_FUNCS`), lexer, parser, evaluator, the fields that can hold one (`exprSlots`), Validate checks (`exprIssues`), the paths inside for the other checks (`exprRefText`, `exprMapRefs` used by rename / alias change / ctx-follow), the suggestions inside an expression (`exprAc`, called by `acAt`) and the tip above the field with the result on the last run's data (docs/expressions.md) |
| `env-highlight.js` | `{{$key}}` in node fields: coloured marks on a layer above the field (green defined, amber switched off, red missing) and the popover that shows and changes the value in the environment (docs/environments.md) |
| `library.js` | The Workflows dialog: create, open, rename, duplicate, delete |
| `agents.js` | The Agents tab, agent JSON, and keeping Agent nodes in step with their agent; `setTab` switches between the three tabs |
| `environments.js` | The Environments tab (variables kept in localStorage), the environment picker in the top bar (`state.envId`), filling in `{{$key}}` on export (`resolveEnv`) and its Validate checks (`envIssues`) (docs/environments.md) |
| `backend.js` | The Backend dialog and the Backend section of an agent: calls to the agent and workflow API (create, save draft, review, publish, trigger, runs, run events, list), the request bodies, Bypass cache on Trigger and the count of cache hits while a run is followed, the calls log (docs/backend-api.md, docs/node-agent-cache.md) |
| `run-view.js` | The run preview: `GET /workflow-runs/{runId}` on the canvas (node status, how many times each node ran, the path taken), the small run bar (pause / run again / stop), the popup of a node or of the whole run with its timeline, events, errorJson, input / output, JSON text parsed and pretty-printed, live refresh (docs/backend-api.md) |
| `run-samples.js` | What each node put out in the last run read from the backend (shape + one sample per field, localStorage `wf-run-samples-v1`), added to the `nodes.<nodeId>.` suggestions (docs/run-samples.md). Loads after `run-view.js` and wraps `nodeVars` |
| `share.js` | Share link: 🔗 Share packs the open workflow and the agents its Agent nodes use (no environments, no Backend / AI settings) into `#wf=` + deflate-raw + base64url, the Share dialog (Copy link, Download .txt, length warning), and opening a `#wf=` link at start-up or when it is pasted (dialog, opens as a new workflow, agents added / kept / replaced, a link opened before) (docs/share-link.md) |
| `curl-import.js` | Paste curl → HTTP node and Copy curl (`nodeToCurl`, `copyCurl`) back: `parseCurl` (bash / cmd / PowerShell quoting, method, URL, headers, body with `//` comments taken out), secrets to environment variables (`curlSecrets`, `curlStoreSecrets`), the curl dialog, the top-bar curl button, Ctrl/Cmd+V of curl text on the canvas (the node paste in canvas.js waits for it, `curlPasteTaken`), and the Import JSON dialog hands curl text to it (docs/curl-import.md) |
| `activity-log.js` | The activity log: one entry per Undo step (`actStep`, called by history.js) with what changed (`actStateDiff`), the source of the next step (`actTag`), workflow / Agents / Environments / backend entries (wraps `newWorkflow`, `duplicateWorkflow`, `deleteWorkflow`, `importFromObject`, `saveAgents`, `saveEnvs`, `beCall`), secrets masked (`actMaskStr`), localStorage `wf-activity-v1`, the 📝 Log dialog, and the text AI Review can add (`actReviewText`) (docs/activity-log.md) |
| `node-note.js` | Node notes: `n.note`, the yellow 🗒 mark on a node (`applyNote`, click = `openNote`), the Note section at the top of the node panel (`noteSection`), `note` in the JSON (`noteIn`, `noteOut`), the top bar 🗒 Notes button with its count (`noteCount`) and the Notes list dialog (docs/node-note.md). `mountNode`, `updateStat` and canvas.js call it at run time |
| `history.js` | Undo and redo: the Undo / Redo buttons, snapshots taken after each save (docs/undo.md) |
| `main.js` | `boot()` and `window.__wf` (handles for debugging and tests) |

## How the files work together

- Every file runs in the same global scope, as if they were one script. A name defined at the top level of
  one file can be used in any other file.
- Order matters only for code that runs while a file loads (for example `$('#btnMotion').onclick = …` or a
  `const` that calls a function). Such code may only use what the files above it define. Code inside
  functions and event handlers runs later, when every file is loaded, so it can call anything.
- `boot()` runs last, from `main.js`.
- Two files must not define the same top-level name: the browser stops with "Identifier has already been
  declared".
- A new file goes into the `<script>` list in `index.html` and into the table above.
- Every `<script>` of `js/` and the stylesheet carry `?v=<value>` in `index.html`. Change that value (the same in every tag) whenever a file in `css/` or `js/` changes, so that browsers that kept the old files (GitHub Pages lets them keep a file for up to 10 minutes) load the new ones.

## Why no ES modules or build tool

Browsers block `<script type="module">` and `import` on pages opened from disk (`file://`), so modules would
need a local server or a build step to open the app. Plain scripts keep both ways of opening it working and
need nothing to deploy. If the app later gets a build (Vite, for example), these files map one to one onto
modules; `window.__wf` and the localStorage keys stay as they are.
