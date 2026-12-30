# AI Review: the LLM checks the variables of the whole workflow

Top bar **🔍 AI Review** opens a small panel on the canvas. **Review** (or Enter in the focus box) sends the whole
workflow to the LLM, which lists the variables and references that point to nothing or do not match, with the node,
the field and how to fix it. Click a node name to select that node and bring it to the middle of the canvas.

It uses the same local LLM service and the same ✨ AI settings as AI edit (docs/ai-edit.md): service address
(default `http://localhost:47821`, the PowerTools forwarding service to Azure AI Foundry), the shared instructions,
the spec / context, and "Also send the spec of the node type". This page sends no key.

## What is sent

One `POST /api/chat` with `{messages:[system, user]}` (same contract as AI edit). The user message holds:

1. the optional focus typed in the panel (for example "check the Agent prompts");
2. the instructions and the spec / context from ✨ AI settings, when set;
3. the workflow JSON (`buildDefinition`, without viewport and edge Appearance; blocked branches left out as in Export;
   above 350,000 characters only node ids, types and names plus the edges);
4. for every node whose metadata holds a reference: the variables it can read, the same list as the autocomplete
   (`global.*`, `context.*`, `nodes.<nodeId>.*`, with the fields seen in the last run, docs/run-samples.md), at most
   150 per node;
5. the names of the picked environment's variables and whether each is switched off. **Values are never sent**
   (they may be tokens). `{{$key}}` stays as it is in the workflow JSON;
6. the problems Validate already finds (`allIssues`), so the model does not repeat or contradict them;
7. the specs from docs/ (when ticked in ✨ AI settings): data-scopes, node-references, node-merge, environments,
   run-samples, and the spec of each node type used in the workflow, at most 14,000 characters each.

When the request would go over the service's limit, the specs are left out first, then the variable lists. Backend
settings, AI edit prompts and environment values are never part of it.

## The answer

The system message asks for one JSON object (bare or in a ```` ```json ```` fence):

```json
{
  "summary": "one or two sentences",
  "issues": [
    {
      "nodeId": "http-2",
      "field": "metadata.url",
      "reference": "nodes.httpcall.data",
      "problem": "No node has nodeId httpcall",
      "suggestedFix": "Read nodes.http-1.data",
      "severity": "error",
      "fromValidate": false,
      "fix": {"find": "nodes.httpcall.data", "replace": "nodes.http-1.data"}
    }
  ]
}
```

- `severity`: `error` (fails or gives a wrong / missing value at run time), `warning`, `info`. Anything else counts as
  `warning`. The list is sorted error → warning → info.
- `fromValidate`: true when the issue is also in Validate and the model only adds a fix.
- `fix` is optional (null when the fix is not one text replacement).
- Text is in the language of the focus or instructions, else Vietnamese.

## Fixing

- An issue with `fix` shows `find → replace` and **Preview fix**: every exact `find` in the string values of that
  node's metadata is replaced; the change goes through the same checks as AI edit (`llmProposal`) and is shown as a
  diff. **Apply** goes through `applyNodeJson` (same as the Node JSON editor) and is one Undo step.
- If `find` is not in the node now, or the node was edited after the preview, the fix is refused with a message.
- An applied fix is marked ✓ fixed while the node stays as the fix left it; Undo takes the mark off.
- Issues without `fix` are a list only: change the node by hand or with AI edit.

## Panel

- The Validate problems are listed (folded) above the AI issues; their node names open the node too.
- An issue whose nodeId matches no node shows the id as plain text.
- After the workflow is edited (other than a fix applied from the panel), the panel says the review is out of date.
- The result is kept per workflow while the page is open, not in localStorage and not in the exported JSON.
- Wheel and drag inside the panel scroll it; they do not zoom or pan the canvas.

## Tested

Headless Chromium with a fake service on port 47821 (SSE stream and plain JSON answers): what is sent (workflow JSON,
variable lists, environment names without values, Validate problems, specs), the list sorted, click to select and
centre a node, Preview fix, Apply, Undo, a fix whose text is missing, an unknown nodeId, no issues, a non-JSON
answer, the out-of-date note, nothing added to the export. Not run against the real service with Azure AI Foundry,
in Firefox, Safari or on a phone.

## Recent changes

**Include recent changes** (off by default) adds the newest N entries (default 30, at most about 6000 characters) of the open workflow's activity log to the prompt, so the model can point to the edit that broke a reference. Environment values and secret-looking values are never in the log. See docs/activity-log.md.
