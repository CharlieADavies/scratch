# mcp-app-lab: what an MCP App view can and can't do on claude.ai

This lab tests five things with a small React + SQLite todo list:

1. Web workers
2. OPFS
3. Using the view's iframe as a JS sandbox
4. Code-mode tool composition inside that sandbox
5. Complex GET requests, and CORS with no OPTIONS preflight

It has three parts:

- **An MCP server** (`server/`). It keeps the todos in SQLite (`node:sqlite`) and serves the MCP App views. It also runs an HTTP API that refuses every `OPTIONS` request and logs it.
- **The view** (`app/`). It's a single-file React app. SQLite runs in it as sqlite-wasm in a blob: Web Worker, persisted in OPFS. The view also has a code-mode sandbox and 66 capability probes.
- **An emulated claude.ai host** (`host/`) and a Playwright test suite (`tests/`). The host runs the view on a separate sandbox origin, under the CSP that users have captured inside claude.ai views.

The full generated results are in [`results/RESULTS.md`](results/RESULTS.md): 31/31 end-to-end checks, plus a 66-probe × 4-host-profile matrix. Screenshots are [`results/todo-claude.png`](results/todo-claude.png) and [`results/probe-claude.png`](results/probe-claude.png).

> **Where these results come from.** Everything here was run in Chromium 158 (headless), against an emulated host. I could not run it inside real claude.ai from this environment. The `claude` profile reproduces the policy that users reported from inside claude.ai views (see [Sources](#sources)). A few claude.ai behaviours can only be confirmed by connecting the server to Claude. They are listed under [Open questions](#open-questions-only-a-real-claudeai-run-can-answer). The view's probe is built to answer them: connect the server, ask Claude to run `lab_probe`, and the tool result reports what that host allows.

## TL;DR

| Area | Works | Doesn't work |
|---|---|---|
| **Web workers** | `blob:` workers, both classic and module. Workers can start nested workers. A `blob:` SharedWorker works. WASM runs inside workers. `fetch` from a worker works. `importScripts()` works from a domain listed in `resourceDomains`. | `data:` workers (`worker-src` doesn't allow `data:`). A `new Worker(url)` pointing at your own server (browsers require same-origin worker URLs, whatever the CSP says). Service workers. `SharedArrayBuffer` (the view isn't cross-origin isolated). |
| **OPFS** | `getDirectory`, `createWritable`, and `createSyncAccessHandle` in a worker all work. **SQLite on OPFS works with the `opfs-sahpool` VFS** and survives reloads. It also survives *new conversations*, but only if you set `_meta.ui.domain`. | sqlite's `opfs` VFS (it needs SharedArrayBuffer). Durable storage: `persisted()` is false, and storage is partitioned under claude.ai. Two views opening the database at once: the SAH pool is exclusive per origin, so the lab adds a Web Locks owner hand-off. |
| **iframe as a JS sandbox** | `eval` and `new Function`, because claude.ai's CSP has `'unsafe-eval'`. WASM on the main thread. Nested `srcdoc`, `blob:` and `data:` iframes with `sandbox="allow-scripts"`, which gives an opaque origin with no access to the view's storage. A blob Worker *inside* that opaque iframe, which is isolated and can be terminated. | Nested iframes of real `https://` pages: claude.ai doesn't honour `frameDomains`. A busy nested iframe freezes the view's main thread (it ran on the same thread in Chromium here). |
| **Code mode** | Model-written JS that composes server tools (through the host), local SQLite and HTTP in one round trip, inside an opaque iframe + Worker with brokered capabilities, timeouts and a tool allowlist. The result reaches the model in one of three ways: (a) the server tool waits for the view to report (a "rendezvous"), (b) the view's own **app tools**, which the model calls directly, or (c) a fallback: a result key, plus `ui/update-model-context`. | Path (a) depends on the host rendering the view *while* the tool call is still running. That's unconfirmed on claude.ai; `lab_probe` answers it. |
| **Complex GET / no preflight** | GET with nested JSON in the query string (base64url), up to the server's URL limit (15 KB passed; Node's default 16 KiB header limit rejected 40 KB). `Accept` and `Range` headers. `POST` with `text/plain` JSON or a form-urlencoded body. `credentials: 'include'`. SSE. WebSocket. `sendBeacon`. `no-cors`. **None of these sent an OPTIONS** (the server log confirms it). The server only needs `Access-Control-Allow-Origin` on the real response. | Any custom header (`Authorization`, `X-*`), `Content-Type: application/json`, and `PUT`/`PATCH`/`DELETE` all trigger a preflight, so they fail against a server that won't answer `OPTIONS`. Undeclared origins are blocked by CSP `connect-src`. Non-https `connectDomains` are dropped on claude.ai. |

## Layout

```
server/       MCP server (Streamable HTTP, stateless) + todo SQLite + CORS test API + /results page
  mcp.ts        tools, UI resources, code-mode rendezvous
  api.ts        /api/* : refuses OPTIONS (405, no CORS headers) and logs every request
app/          the MCP App view (React, built into one HTML file)
  src/db/       sqlite-wasm worker (opfs-sahpool) + client with Web Locks owner election
  src/sandbox/  code-mode runner: worker / opaque iframe / worker-in-opaque-iframe
  src/probes/   the 66 capability probes
  src/sync.ts   local-first sync: MCP tools/call, HTTP GET (payload in the query), or text/plain POST
host/         emulated MCP Apps host (AppBridge) + sandbox proxy; profiles.ts holds the CSPs
tests/        Playwright matrix → results/RESULTS.md, results/matrix.json, screenshots
```

### Tools the server exposes

| tool | visible to | what it does |
|---|---|---|
| `todo_open` | model | renders the todo view |
| `todo_list` / `todo_add` / `todo_update` / `todo_delete` | model + view | server-side todos |
| `todo_sync` | view only | last-writer-wins sync with the view's local SQLite |
| `lab_probe` | model | renders the probe view and **waits** for its report, then returns it as the tool result |
| `lab_get_probe_results` | model | stored reports (also at `GET /results`) |
| `run_script` | model | code mode: renders the script view, which runs the code and reports back; the tool returns the result |
| `get_script_result` | model | fallback when the host renders the view only after the call returns |
| `lab_report_probe`, `lab_submit_script_result`, `lab_http_log` | view only | plumbing |

The view also offers **app tools** of its own, for the host or model to call (`onlisttools`/`oncalltool`): `view_run_script`, `view_sql`, `view_db_info`, `view_probe`.

## Findings in detail

### 1. Web workers

On claude.ai the policy includes `worker-src 'self' blob: …` and `script-src … 'unsafe-eval' blob: data:`. The view is a `srcdoc` document with no URL of its own, so **every worker has to come from a `blob:` URL**. The lab's SQLite worker (217 KB) is built as a string, inlined into the HTML, and started with `new Worker(URL.createObjectURL(blob))`.

- **`new Worker("https://your-server/worker.js")` fails** with a `SecurityError`, even when the server is in `resourceDomains`. Browsers only accept same-origin worker URLs. Workaround: start a blob worker that calls `importScripts("https://your-server/…")`. That load is governed by the CSP, and it works.
- **`data:` workers are blocked**, because `worker-src` doesn't list `data:`.
- **Service workers are impossible**: the script would have to be served from the sandbox origin, which you don't control.
- **Build the worker as a classic script, not a module.** If a host omits `allow-same-origin` (the `opaque` profile), Chromium refuses blob *module* workers but still runs classic ones. Building the SQLite worker as an IIFE is what made it work there.
- **No `SharedArrayBuffer`.** The view isn't cross-origin isolated, which also rules out WASM threads.
- **A strict host that follows the spec's default CSP** has no `worker-src` and no `blob:` in `script-src`. There, every worker is blocked, and WASM is blocked too because there's no `'unsafe-eval'`. See the `spec` column in RESULTS.md. claude.ai is far more permissive than the spec's default.

### 2. OPFS, and SQLite on it

- With `allow-same-origin`, the view has a real origin: `https://<sha256(connector URL)[:32]>.claudemcpcontent.com`. On that origin, OPFS works from the main thread (`createWritable`) and from a worker (`createSyncAccessHandle`).
- **`opfs-sahpool` is the SQLite VFS to use.** It needs no SharedArrayBuffer. The view loads `sqlite3.wasm` over **`resources/read`**, through the host, so no CSP or CORS is involved: 542 KiB of base64 gzip, about 150 ms. If that fails, it falls back to `fetch` from `connectDomains`.
- **Persistence across conversations depends on `_meta.ui.domain`.**
  - Without it, claude.ai gives each conversation a different sandbox host, so OPFS starts empty every time. The test `persistence: new conversation without a stable ui.domain` shows this.
  - With `domain = sha256(connector URL)[:32] + ".claudemcpcontent.com"`, a marker written in conversation A was still there in conversation B.
  - The server computes this value from `MCP_URL`. It must hash the *exact* URL you configure in Claude, including any trailing slash.
- **Treat OPFS as a cache, not as the source of truth.**
  - `navigator.storage.persisted()` is false, so the browser can evict it.
  - It's partitioned by top-level site. claude.ai on the web and the Desktop app (`app://localhost` appears in the CSP's `frame-ancestors`) see different storage.
  - Claude's own docs say to keep anything important on your server.
  - The todo app works local-first: it reads and writes local SQLite, and syncs to the server's SQLite with last-writer-wins.
- **Several live views share one database.** Every tool call renders a new view on the same origin, and earlier views stay alive. The SAH pool takes exclusive OPFS access handles, so the second view would silently fall back to an in-memory database.
  - The lab elects an **owner view with the Web Locks API**; the other views send their SQL to it over a `BroadcastChannel`.
  - When the owner view is removed, its lock is released and a follower takes over the database.
  - The `multi-view` tests cover this.
  - In an opaque-origin view, `navigator.locks` rejects, and the view falls back to an in-memory database of its own.

### 3. The view as a JS sandbox

- `eval` and `new Function` work on claude.ai (`'unsafe-eval'`), and so does WASM on the main thread. Neither works under the spec's default CSP.
- **Nested `<iframe sandbox="allow-scripts" srcdoc>` gives an opaque origin.**
  - Its `localStorage`, IndexedDB and OPFS throw, and it can't reach the parent's DOM.
  - It works even under `frame-src 'none'`, because `srcdoc` isn't subject to `frame-src`.
  - On claude.ai, `frame-src 'self' blob: data:` also allows `blob:` and `data:` frames.
- **Remote `https://` iframes are blocked.** claude.ai doesn't apply `frameDomains`: Anthropic said in April 2026 that nested iframes aren't allowed "at the moment", and the emulator reproduces the block.
- **A busy nested iframe blocks the view.** A 700 ms busy loop in a nested opaque iframe froze the view's main thread for 700 ms in Chromium here. Run untrusted or long code in a **Worker**. Best of all is a Worker started *inside* the opaque iframe (`iframe-worker`), which gives an opaque origin, off-main-thread execution, and `terminate()` for timeouts.

### 4. Code mode inside the view

`run_script({code})` and the view tool `view_run_script` run the code as the body of an async function. The code can use these functions:

```js
const { todos } = await tools.todo_list({});          // MCP tools/call through the host (allowlisted tools only)
const { todo } = await tools.todo_add({ title: "x" });
await tools.todo_update({ id: todo.id, done: true });
const rows = await sql("SELECT count(*) AS n FROM todos");  // the view's own SQLite (OPFS)
const echo = await http("https://api…/api/echo?x=1");       // fetch, performed by the view
console.log("captured");
return { before: todos.length, local: rows[0].n };
```

- **The sandbox can't reach anything directly.**
  - The code runs in a Worker inside an opaque-origin iframe.
  - `fetch`, `indexedDB`, `navigator.storage` and similar globals are removed.
  - Everything goes through capabilities that the view brokers over a `MessageChannel`.
  - Calls to app-only tools are refused, and a runaway `while(true){}` is terminated at `timeout_ms`.
- **The code is concatenated into the worker's source, not `eval`'d.** So under a CSP without `'unsafe-eval'` it still runs wherever blob workers or inline scripts are allowed. Under the strict spec profile only the `iframe` mode works; the test `strict spec CSP: the opaque-iframe sandbox still works` covers it.
- **How the result gets back to the model.** A tool's result normally comes from the server *before* the view exists, so the lab uses three paths:
  1. **Rendezvous.**
     - `run_script` doesn't return straight away.
     - The view receives the same arguments in `ui/notifications/tool-input`, runs the code, and calls the view-only tool `lab_submit_script_result`.
     - That resolves the pending `run_script` call, whose result the model then gets.
     - The waiting is keyed by sha256 of the code, and state is process-global, so it works across MCP sessions.
     - It needs the host to render the view **while the tool call is running**. The spec allows that, but whether claude.ai does it is unconfirmed. `lab_probe` uses the same mechanism, so running it once tells you.
     - claude.ai's tool-call timeout is 240 s; `wait_seconds` defaults to 45.
  2. **App tools.**
     - The view declares `tools` capability, and the model calls `view_run_script` directly.
     - Claude documents app tools (ext-apps ≥ 1.7, remote connectors only, in some organisations, with a user approval prompt and a 45 s timeout).
     - The emulator lists and calls them, and the results come straight back.
  3. **Fallback.**
     - If the view only renders after the call returns, `run_script` returns `{status: "pending", key}`. The model calls `get_script_result(key)`.
     - If nothing is waiting by then, the view pushes the result with `ui/update-model-context`, so it's in context on the next turn.

### 5. Complex GETs, and CORS with no preflight

The lab's API answers every `OPTIONS` with `405` and no CORS headers, and logs it. The `preflightAudit` probe and the `todo` tests read that log through MCP, since the page can't see preflights itself.

- **No preflight (works):**
  - GET with a big nested JSON filter in `?q=<base64url(JSON)>`.
  - `Accept: application/json`.
  - `Range: bytes=0-99`.
  - `POST` of JSON as `Content-Type: text/plain`.
  - `POST` with a form-urlencoded body.
  - `credentials: 'include'`, when the server echoes `Origin` with `Access-Control-Allow-Credentials: true`.
  - EventSource, WebSocket, `sendBeacon`, and `mode: 'no-cors'` (the last two are write-only).
- **Preflighted, so it fails against a server that won't answer `OPTIONS`:**
  - `Authorization: Bearer …` and any `X-*` header.
  - `Content-Type: application/json`, even on a GET.
  - `PUT`.
  - The practical consequence: auth has to travel in the query string, in a `text/plain` body, or in a partitioned cookie, never in a header.
- **URL length is the real limit for complex GETs.**
  - Node's default 16 KiB header limit answered a 40 KB URL with `431`, which has no CORS headers, so the browser only reports `TypeError: Failed to fetch`.
  - CDNs and proxies often cap URLs lower.
  - The todo sync's `http-get` mode splits batches so each URL stays at or under 6 KB. In the test, 60 offline edits went out as 3 GETs and no OPTIONS.
- **`Origin` header.** The server sees `https://<hash>.claudemcpcontent.com`. With `ui.domain` that origin is stable, so you can allowlist it. Opaque-origin views send `Origin: null`. Either way, `Access-Control-Allow-Origin: *` is enough for uncredentialed requests.
- **CSP.**
  - The origin has to be in `connectDomains`, and on claude.ai it has to be `https://` or `wss://` (other entries are dropped).
  - claude.ai's policy also has `upgrade-insecure-requests` and `block-all-mixed-content`.
  - Undeclared origins fail with a `connect-src` violation.
- **You can skip CORS entirely by going through MCP**: `app.callServerTool` via the host. The todo view can sync over MCP or over either HTTP mode. MCP needs no CSP and no CORS, but every call goes through Anthropic's backend.

### Other gotchas found along the way

- **`<form onSubmit>` is dead without `allow-forms`.** Browsers drop form submission *before* the `submit` event fires, so `preventDefault` never gets a chance. The first todo UI couldn't add items. The fix is to handle Enter and clicks directly. The spec only requires `allow-scripts allow-same-origin`, and whether claude.ai adds `allow-forms` is unknown. The `env.forms` probe reports it.
- **`location.origin` is `"null"` in a srcdoc view**, even with `allow-same-origin`, because the document's URL is `about:srcdoc`. Use `self.origin`.
- **Host capabilities are only known after `ui/initialize`.** Code that checks `getHostCapabilities()` too early, as the first version of the wasm loader did, quietly takes the fallback path.
- **Popups are blocked** (`window.open` returns `null`), and `top.location` throws.

## Open questions only a real claude.ai run can answer

| Question | How the lab answers it |
|---|---|
| Does claude.ai render the view while the tool call is still running? (It decides whether the rendezvous works.) | Run `lab_probe`. A result with `status: "ok"` means yes; `"timeout"` means no. |
| The exact CSP, and the iframe `sandbox` flags (`allow-forms`?) | The `env.csp` probe captures `originalPolicy` from a deliberate violation; `env.forms` and `env.sandbox` report the flags |
| Does claude.ai advertise `updateModelContext`, `message`, `serverResources`? Does it list the view's app tools? | the `host.*` probes |
| Can the view read a non-UI resource (the wasm blob) with `resources/read`? | `sqlite.open` shows which path the wasm took |
| Do earlier views stay alive, or are they torn down? | `view_db_info` (owner vs follower) |
| Safari/iOS (WKWebView), Firefox, Claude Desktop | Not tested here; only Chromium was available. Run the probe in each. |

## Try it on claude.ai

The server has **no authentication**, and a tunnel exposes it publicly. Stop it when you're done.

```bash
cd mcp-app-lab
npm install && npm run build
cloudflared tunnel --url http://localhost:3001     # or ngrok; note the https URL it prints
PUBLIC_BASE_URL=https://<your-tunnel-host> npm run server
curl https://<your-tunnel-host>/healthz           # shows MCP_URL, ui.domain, connectDomains
```

Add `https://<your-tunnel-host>/mcp` as a custom connector in Claude (Customize → Connectors), using exactly the URL that `/healthz` shows as `MCP_URL`, because `ui.domain` is a hash of that string. Then, in a chat:

- "Run lab_probe". The tool result is the full report. It's also stored at `https://<your-tunnel-host>/results`.
- "Open my todo list", then add items in the view and ask Claude to list them.
- "Use run_script to add three todos and mark the first one done".
- Start a new conversation and open the todos again. The view's `opened N×` counter shows that OPFS persisted.

## Run it locally

```bash
npm install
npm test          # build, then the Playwright matrix → results/RESULTS.md (about 2 minutes)
npm run emulator  # keep the HTTPS server + emulated host running; prints a Chrome command line to open it
```

`npm test` and `npm run emulator` generate a local CA in `.certs/` and start these:

- the MCP server on `https://api.lab.test:3443`
- the emulated host on `https://claude.test:4100`
- the sandbox origins on `https://<hash>.claudemcpcontent.test:4101`

Chromium reaches them with `--host-resolver-rules="MAP *.test 127.0.0.1"`. HTTPS matters, because claude.ai's policy upgrades insecure requests and drops non-https domains.

Host query params: `profile=claude|spec|opaque|open`, `timing=during|after` (render the view during the tool call or after it), `domain=honor|ignore` (use `ui.domain` or a per-conversation origin), `conv=<id>`.

Playwright is pinned to the pre-installed browser's version (1.63.0). Elsewhere, run `npx playwright install chromium` first.

## Sources

- MCP Apps spec, 2026-01-26: https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx. It defines the default CSP, the sandbox proxy, `tool-input` arriving before the result, and `visibility`.
- Claude's MCP Apps docs:
  - https://claude.com/docs/connectors/building/mcp-apps/getting-started (the `ui.domain` hash)
  - https://claude.com/docs/connectors/building/mcp-apps/troubleshooting (the `Origin` header and CORS)
  - https://claude.com/docs/connectors/building/mcp-apps/app-tools
  - https://claude.com/docs/connectors/building/mcp-apps/embedded-sites
  - https://claude.com/docs/connectors/building/mcp-apps/design-guidelines
- CSP captured inside claude.ai views, and Anthropic's comments on `connectDomains`/`resourceDomains` and on nested iframes: https://github.com/anthropics/claude-ai-mcp/issues/40
- `frameDomains` dropped on claude.ai: https://github.com/anthropics/claude-code/issues/59351
- `wasm-unsafe-eval` for strict hosts: https://github.com/modelcontextprotocol/ext-apps/issues/605
