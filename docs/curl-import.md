# HTTP node from a curl command

A curl command (copied from Postman, API docs, browser DevTools "Copy as cURL", Notepad++…) can be turned into an
HTTP node instead of typing method, URL, headers and body by hand. Browser only: nothing changes in the exported
format, the node is an ordinary HTTP node (`js/curl-import.js`).

## Where

| How | What it does |
|---|---|
| Ctrl/Cmd+V on the canvas (no field focused) with text that starts with `curl` | Opens the curl dialog with that text; **Create HTTP node** adds a new node in the middle of the view |
| **curl** button in the top bar | Same dialog, empty: paste the command there |
| **Paste curl…** in the Request section of an HTTP node's panel | Same dialog; **Fill this node** replaces method, url, headers and body of that node (name, responsePath, queryBindings, executionPolicy, globalOutputs stay) |
| Import JSON dialog | Curl text pasted there goes to the curl dialog instead of failing as JSON |

Ctrl/Cmd+V with copied nodes still pastes the nodes when the clipboard does not hold a curl command (the node paste
waits 80 ms for the browser's paste event). A new node is named after the method and the last part of the path,
e.g. `POST query`. The dialog shows what was read, and notes on anything that was changed or left out, before the node
is made. One Undo step takes the node (or the filled fields) back; a variable added to an environment stays there.

## What is read

- Quoting and line breaks: bash (`'…'`, `"…"` with `\` escapes, `$'…'`, `\` at the end of a line), cmd.exe (`^` at the
  end of a line, `^"`), PowerShell (`` ` `` at the end of a line), `curl.exe`, one line. A `$ ` prompt in front is dropped.
- Method: `-X` / `--request`; without it POST when there is a body, GET otherwise. `-G` / `--get` puts the data in the
  URL query and stays GET. HEAD / OPTIONS (or `-I`) are not HTTP node methods: set to GET (POST with a body), with a note.
- URL: `--url` or the bare word. Query parameters stay in the URL as typed (queryBindings are bindings to data paths,
  so literal values are not moved there). `--url-query` is added to the URL.
- Headers: `-H` / `--header`, `-A` (User-Agent), `-e` (Referer), `-b name=value` (Cookie), `--oauth2-bearer`,
  `-u user:password` → `Authorization: Basic …`. `--json` adds `Content-Type` and `Accept: application/json` when missing.
- Body: `-d`, `--data`, `--data-raw`, `--data-binary`, `--data-ascii`, `--data-urlencode`, `--json` (several `-d` are
  joined with `&`, as curl does). When the body is not valid JSON, `//` and `/* */` comments outside strings and trailing
  commas are taken out and it is read again; JSON is stored pretty-printed. A body that is still not JSON is kept as
  text with a note: the HTTP node sends a JSON body, so Export stops on it until it is changed. A GET with a body
  becomes POST, because the panel shows body only for other methods.
- Left out, with a note: `@file` bodies and headers (the file is not read), `-F` form fields (multipart is not
  something the HTTP node sends), options the parser does not know. Ignored silently: output, timing, TLS, proxy and
  verbosity options (`-s -S -k -L -v -i -o -m --compressed …`).

## Secrets → environment variables

Header values that look like credentials (Authorization, Proxy-Authorization, Cookie, X-Api-Key, api-key,
Ocp-Apim-Subscription-Key, any header with token / secret / password / api key in its name) and URL query values named
key, api_key, token, access_token, sig, signature, code, secret, password, client_secret, sv are listed in the dialog
with **Move secrets into environment variables**, checked by default. Each one gets a key that can be changed:
the host plus the kind, e.g. `adb-123.azuredatabricks.net` + `Authorization: Bearer …` → `DATABRICKS_TOKEN`,
`?api_key=` on api.example.com → `EXAMPLE_API_KEY`. The scheme word stays in the header:
`Authorization: Bearer {{$DATABRICKS_TOKEN}}`.

- The value goes into the environment this workflow uses. With none, a new environment **Local** is made and picked
  for the workflow. A key that already holds another value gets `_2`, `_3`…; the same value reuses the key.
- So the value is not in the node, its JSON, the saved workflow or a Share link (environments are never in a Share
  link, docs/share-link.md). Environments stay in this browser (docs/environments.md).
- Export JSON still fills in the real value, because the backend needs it.
- The dialog never shows a secret whole (first and last four characters).
- Unchecked: the value stays in the node as it was pasted.

## Copy curl (the other way)

The Request section of an HTTP node's panel has **Copy curl**: method, url, headers and body as a bash curl
(`--request`, `--url`, `--header`, `--data`, single quotes, `\` line breaks), ready for a terminal, Postman or a chat.
Pasting it back gives the same node.

- **Copy curl** keeps `{{$KEY}}` and other placeholders (`{{input:x}}`) as they are, so the copy holds no secret from
  the environment and is safe to share. This is the default.
- **Copy curl with env values** (shown when the node uses `{{$KEY}}`) fills in the values of the environment the
  workflow uses, the same way Export does, so the command runs as it is. It holds the real tokens: the toast says so.
  Keys the environment does not have stay as `{{$KEY}}` and are named in the toast.
- The body is left out for GET, as the node does. queryBindings are not in the curl (they are data paths filled at
  run time); the toast names them.
