# mcp-app-lab results (emulated host)

Generated 2026-12-13T13:15:15.998Z by `npm test` in Chromium 158.0.8127.88 (headless).

This is the lab's emulated host, not claude.ai itself. The `claude` profile reproduces the CSP and sandbox that users have captured inside claude.ai views; see README.md for what that rests on and what only a real claude.ai run can confirm.

## End-to-end scenarios (claude profile unless stated)

| | scenario | check | evidence |
|---|---|---|---|
| ✅ | probe | claude: lab_probe returned the view's report as its tool result | {"status":"ok","ms":3562,"n":66} |
| ✅ | probe | spec: lab_probe returned the view's report as its tool result | {"status":"ok","ms":8437,"n":66} |
| ✅ | probe | opaque: lab_probe returned the view's report as its tool result | {"status":"ok","ms":3451,"n":66} |
| ✅ | probe | open: lab_probe returned the view's report as its tool result | {"status":"ok","ms":6590,"n":66} |
| ✅ | render-after-result | lab_probe times out when the host renders the view only after the call returns | {"status":"timeout","rendered_during_call":false,"waited_ms":3001} |
| ✅ | render-after-result | ...the view still runs and stores its report; lab_get_probe_results returns it | {"label":"after","results":66} |
| ✅ | render-after-result | run_script returns pending + key | {"status":"pending","key":"d0967dc6df6dc9e40289a0facb41947a2f687ae54dfbc6e6b7d3de1eb19d736a"} |
| ✅ | render-after-result | with no call waiting, the view pushes its result with ui/update-model-context | {"content":[{"type":"text","text":"run_script result: {\"ok\":true,\"value\":{\"n\":0,\"at\":\"after\"},\"logs\":[],\"calls\":[{\"kind\":\"tool\",\"name\":\"todo_list\",\"ms\":23,\"ok\":true}],\"sandbox\":\"iframe-worker |
| ✅ | render-after-result | get_script_result(key) returns the view's result | {"status":"done","key":"d0967dc6df6dc9e40289a0facb41947a2f687ae54dfbc6e6b7d3de1eb19d736a","result":{"ok":true,"value":{"n":0,"at":"after"},"logs":[],"calls":[{"kind":"tool","name":"todo_list","ms":23,"ok":true}],"sandbox |
| ✅ | todo | SQLite opens in the view's worker on OPFS (opfs-sahpool) | SQLite 3.55.0 · vfs opfs-sahpool (OPFS, persistent) · opened 4× · this view owns the database · wasm via resources/read (542 KiB base64 gzip) |
| ✅ | todo | add via UI → synced over MCP tools/call (todo_sync) | {"server":["Buy milk"],"status":"sent 0, got 0 in 1 request(s), 57ms"} |
| ✅ | todo | add via UI → synced with HTTP GET (whole payload in the query string, no preflight) | {"status":"sent 0, got 0 in 1 request(s), 39ms"} |
| ✅ | todo | toggle done → synced with HTTP POST text/plain | {"server":["Buy milk ✓","Walk the dog"],"status":"sent 0, got 0 in 1 request(s), 32ms"} |
| ✅ | todo | the HTTP sync traffic never triggered an OPTIONS preflight | ["GET","GET","GET","POST","POST","POST"] |
| ✅ | todo | model adds a todo (todo_add) → appears in the view after sync | visible in view |
| ✅ | todo | complex GET sync splits large batches to stay under URL limits | {"serverBulk":60,"requests":["GET 5964B","GET 5988B","GET 1884B"]} |
| ✅ | todo | view tools (app tools): host lists the view's tools | ["view_run_script","view_sql","view_db_info","view_probe"] |
| ✅ | todo | view tools: view_run_script returns code-mode output directly to the caller | {"local":63,"answer":42} |
| ✅ | todo | write a local-only marker into the view's SQLite (OPFS) | ok |
| ✅ | persistence | new conversation, ui.domain honoured → same origin → OPFS SQLite still has the marker | {"origin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101","rows":[{"value":"written in conversation A"},{"value":"{\"n\":5,\"at\":1797167707007}"}]} |
| ✅ | persistence | new conversation without a stable ui.domain → different origin → OPFS starts empty (server sync refills todos) | {"origin":"https://ce56a9e43242a26d0a96dc71a201581f.claudemcpcontent.test:4101","markerRows":[],"todosBackFromServer":true} |
| ✅ | multi-view | two live views of one origin: first owns the OPFS database, second is a follower | {"a":["owner","opfs-sahpool"],"b":["follower","opfs-sahpool","73a8a553"]} |
| ✅ | multi-view | a write through the follower view lands in the owner's database | [{"value":"hello from view B"}] |
| ✅ | multi-view | remove the owner view → the follower takes over the OPFS database (Web Locks hand-off) | {"role":"owner","vfs":"opfs-sahpool","attempts":1,"rows":[{"value":"hello from view B"}]} |
| ✅ | code-mode | run_script (iframe-worker) returns the composed result as the tool result | {"ms":635,"value":{"before":63,"after":64,"localRows":63,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"},"calls":6} |
| ✅ | code-mode | run_script (worker) returns the composed result as the tool result | {"ms":296,"value":{"before":64,"after":65,"localRows":63,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"},"calls":6} |
| ✅ | code-mode | run_script (iframe) returns the composed result as the tool result | {"ms":279,"value":{"before":65,"after":66,"localRows":63,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"},"calls":6} |
| ✅ | code-mode | a runaway script is cut off and reported, the call still returns | {"ms":1203,"error":"timed out after 1000ms (sandbox terminated)"} |
| ✅ | code-mode | sandboxed code cannot call app-only tools | Error: tool lab_report_probe is not available to sandboxed code (allowed: todo_list, todo_add, todo_update, todo_delete, lab_get_probe_results)     at __recv (blob:null/884d7475-2379-46fb-91a4-fee56f16a1f8:5:130)     at  |
| ✅ | code-mode | strict spec CSP: default iframe-worker sandbox fails (blob: workers blocked) | worker error: could not start inside the opaque iframe (blocked by CSP worker-src/script-src?) |
| ✅ | code-mode | strict spec CSP: the opaque-iframe sandbox still works (inline script, no eval, no worker) | {"n":66} |

## Capability probe by host profile

Profiles: **claude** = claude.ai's observed CSP + `allow-scripts allow-same-origin`; **spec** = the MCP Apps spec's default CSP plus declared domains; **opaque** = claude's CSP but no `allow-same-origin`; **open** = no CSP (the browser's own limits).

| probe | claude | spec | opaque | open |
|---|---|---|---|---|
| View origin & context | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Effective CSP (captured from a deliberate violation) | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Sandbox restrictions | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Form submission (sandbox allow-forms) | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| localStorage | ✅ pass | ✅ pass | ❌ fail | ✅ pass |
| IndexedDB | ✅ pass | ✅ pass | ❌ fail | ✅ pass |
| Cache API | ✅ pass | ✅ pass | ❌ fail | ✅ pass |
| document.cookie (SameSite=None; Secure; Partitioned) | ✅ pass | ✅ pass | ❌ fail | ✅ pass |
| navigator.storage estimate / persist | ℹ️ info | ℹ️ info | ❌ fail | ℹ️ info |
| OPFS from the main thread (getDirectory + createWritable) | ✅ pass | ✅ pass | ❌ fail | ✅ pass |
| OPFS sync access handle inside a worker | ✅ pass | ❌ fail | ❌ fail | ✅ pass |
| Worker from blob: URL (classic) | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Worker from blob: URL (type: module) | ✅ pass | ❌ fail | ❌ fail | ✅ pass |
| Worker from data: URL | ❌ fail | ❌ fail | ❌ fail | ✅ pass |
| Worker from the server's URL (resourceDomains) | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| blob: worker that importScripts() from the server | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| fetch() from a worker (connect-src inherited) | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| WebAssembly inside a worker | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Worker started from inside a worker | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| SharedWorker from blob: URL | ✅ pass | ❌ fail | ❌ fail | ✅ pass |
| Service worker registration | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| WebAssembly on the main thread | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| eval() / new Function() | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| SharedArrayBuffer / Atomics | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| sqlite-wasm in a worker | ✅ pass | ❌ fail | ⚠️ warn | ✅ pass |
| SQLite database survives reloads | ℹ️ info | ❌ fail | ❌ fail | ✅ pass |
| SQL round trip | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Nested srcdoc iframe, sandbox=allow-scripts (opaque origin) | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| Nested iframe from blob: URL (sandboxed) | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Nested iframe from data: URL | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Nested iframe of an https/http page (frameDomains) | ❌ fail | ❌ fail | ❌ fail | ✅ pass |
| blob: Worker inside an opaque-origin iframe | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Does a busy opaque iframe block the view's main thread? | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Code mode: compose tools + sql + http in a "iframe-worker" sandbox | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Code mode: compose tools + sql + http in a "worker" sandbox | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Code mode: compose tools + sql + http in a "iframe" sandbox | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| Code mode: runaway script is terminated | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| Code mode: what sandboxed code can reach directly | ✅ pass | ❌ fail | ✅ pass | ✅ pass |
| GET, nested JSON in ?q= (base64url), no custom headers | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| GET + Accept: application/json | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| GET + Range: bytes=0-99 | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| GET + X-Lab-Custom header | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| GET + Authorization: Bearer | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| GET + Content-Type: application/json | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| POST JSON body as text/plain | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| POST application/x-www-form-urlencoded | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| POST application/json | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| PUT | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| GET with ~8 KiB query | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| GET with ~15 KiB query | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| GET with ~40 KiB query | ❌ fail | ❌ fail | ❌ fail | ❌ fail |
| GET credentials: 'include' (server echoes Origin + ACAC) | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| POST mode: 'no-cors' (opaque response) | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| navigator.sendBeacon | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| EventSource (SSE) GET | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| WebSocket (connect-src ws/wss) | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| fetch() to an origin not in connectDomains | ❌ fail | ❌ fail | ❌ fail | ℹ️ info |
| Server-side audit: which requests triggered an OPTIONS preflight | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| Host capabilities (ui/initialize) | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Host context | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| View is live while the tool call is still running | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| tools/call to own server (no CORS involved) | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| resources/list via host | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| ui/update-model-context | ✅ pass | ✅ pass | ✅ pass | ✅ pass |
| Other view→host methods advertised | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |
| Host listed the view's own tools (app tools) | ℹ️ info | ℹ️ info | ℹ️ info | ℹ️ info |

## Probe details: claude profile

| status | probe | detail |
|---|---|---|
| ℹ️ info | View origin & context | origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101; ancestors=["https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101","https://claude.test:4100"]; secure=true; crossOriginIsolated=false |
| ℹ️ info | Effective CSP (captured from a deliberate violation) | default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data: https://assets.claude.ai https://api.lab.test:3443; style-src 'self' 'unsafe-inline' https://assets.claude.ai https://api.lab.test:3443; img-src 'self' data: blob: https://assets.claude.ai https://api.lab.test:3443; connect-src 'self' https://api.lab.test:3443 wss://api.lab.test:3443; font-src 'self' https://assets.cla |
| ℹ️ info | Sandbox restrictions | topLocation: SecurityError; cookie: readable; popup: blocked (null); allowSameOrigin: yes |
| ❌ fail | Form submission (sandbox allow-forms) | submit event never fired: the sandbox lacks allow-forms, so <form onSubmit> handlers are dead. Handle Enter/clicks directly. |
| ✅ pass | localStorage | read/write OK; previous loads seen: 0 |
| ✅ pass | IndexedDB | read/write OK; previous loads seen: 0 |
| ✅ pass | Cache API | put/match OK: ok |
| ✅ pass | document.cookie (SameSite=None; Secure; Partitioned) | cookie set and read back (partitioned) |
| ℹ️ info | navigator.storage estimate / persist | quota=10240 MiB usage=72 KiB persisted=false hasStorageAccess=true |
| ✅ pass | OPFS from the main thread (getDirectory + createWritable) | read/write OK; this origin's OPFS has seen 0 previous load(s) |
| ✅ pass | OPFS sync access handle inside a worker | createSyncAccessHandle read/write OK in a blob: worker |
| ✅ pass | Worker from blob: URL (classic) | ran at blob:https://c131526e464ddb63572646a0b27… |
| ✅ pass | Worker from blob: URL (type: module) | module worker ran |
| ❌ fail | Worker from data: URL | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | Worker from the server's URL (resourceDomains) | SecurityError: Failed to construct 'Worker': Script at 'https://api.lab.test:3443/assets/hello-worker.js' cannot be accessed from origin 'https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101'. (browsers require worker URLs to be same-origin; use blob: + importScripts or fetch) |
| ✅ pass | blob: worker that importScripts() from the server | hello from cross-origin worker script |
| ✅ pass | fetch() from a worker (connect-src inherited) | ok origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101 |
| ✅ pass | WebAssembly inside a worker | 2+3=5 |
| ✅ pass | Worker started from inside a worker | inner ok |
| ✅ pass | SharedWorker from blob: URL | shared ok |
| ❌ fail | Service worker registration | TypeError: Failed to register a ServiceWorker: The URL protocol of the script ('blob:https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101/47637f82-9eab-4833-a32b-b62233fb08b0') is not supported. |
| ✅ pass | WebAssembly on the main thread | 2+3=5 |
| ✅ pass | eval() / new Function() | eval=2, new Function=42 |
| ❌ fail | SharedArrayBuffer / Atomics | unavailable (crossOriginIsolated=false); rules out sqlite's "opfs" VFS, threads, wasm threads |
| ✅ pass | sqlite-wasm in a worker | SQLite 3.55.0, vfs=opfs-sahpool; this view owns it; wasm via resources/read (542 KiB base64 gzip) in 140ms; init 27ms |
| ℹ️ info | SQLite database survives reloads | first open of this database in this origin/partition (reload the view to confirm persistence) |
| ✅ pass | SQL round trip | ok; local todos: 0 |
| ✅ pass | Nested srcdoc iframe, sandbox=allow-scripts (opaque origin) | origin=null; its localStorage: SecurityError; parent DOM: SecurityError |
| ✅ pass | Nested iframe from blob: URL (sandboxed) | origin=null |
| ✅ pass | Nested iframe from data: URL | origin=null |
| ❌ fail | Nested iframe of an https/http page (frameDomains) | blocked by CSP frame-src (frameDomains not granted) |
| ✅ pass | blob: Worker inside an opaque-origin iframe | worker origin=null |
| ℹ️ info | Does a busy opaque iframe block the view's main thread? | yes: view main thread stalled 702ms (same thread). Use a Worker for untrusted/long-running code. |
| ✅ pass | Code mode: compose tools + sql + http in a "iframe-worker" sandbox | 5 brokered calls in 98ms → {"serverTodos":0,"scratchRows":1,"echoStatus":200,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"} |
| ✅ pass | Code mode: compose tools + sql + http in a "worker" sandbox | 5 brokered calls in 65ms → {"serverTodos":0,"scratchRows":2,"echoStatus":200,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"} |
| ✅ pass | Code mode: compose tools + sql + http in a "iframe" sandbox | 5 brokered calls in 60ms → {"serverTodos":0,"scratchRows":3,"echoStatus":200,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"} |
| ✅ pass | Code mode: runaway script is terminated | terminated after 505ms; view stayed responsive |
| ✅ pass | Code mode: what sandboxed code can reach directly | {"fetch":"undefined","indexedDB":"undefined","storage":"undefined","origin":"null","opfs":"TypeError"} |
| ✅ pass | GET, nested JSON in ?q= (base64url), no custom headers | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=446, q decoded OK |
| ✅ pass | GET + Accept: application/json | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=35 |
| ✅ pass | GET + Range: bytes=0-99 | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=34 |
| ❌ fail | GET + X-Lab-Custom header | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | GET + Authorization: Bearer | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | GET + Content-Type: application/json | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ✅ pass | POST JSON body as text/plain | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=39 |
| ✅ pass | POST application/x-www-form-urlencoded | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=34 |
| ❌ fail | POST application/json | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | PUT | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ✅ pass | GET with ~8 KiB query | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=8441, q decoded OK |
| ✅ pass | GET with ~15 KiB query | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=15109, q decoded OK |
| ❌ fail | GET with ~40 KiB query | TypeError: Failed to fetch (no preflight; the server rejected the URL: Node's default 16 KiB header limit answers 431 without CORS headers) |
| ✅ pass | GET credentials: 'include' (server echoes Origin + ACAC) | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=40 |
| ✅ pass | POST mode: 'no-cors' (opaque response) | request sent; response opaque (unreadable) by design |
| ✅ pass | navigator.sendBeacon | beacon queued (response unreadable by design) |
| ✅ pass | EventSource (SSE) GET | 3 events received |
| ✅ pass | WebSocket (connect-src ws/wss) | connected; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101 |
| ❌ fail | fetch() to an origin not in connectDomains | blocked by CSP connect-src (as declared) |
| ✅ pass | Server-side audit: which requests triggered an OPTIONS preflight | 11 simple request shapes reached the server with no OPTIONS; 5 shapes were preflighted (and so failed). Origins seen: https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101. |
| ℹ️ info | Host capabilities (ui/initialize) | {"openLinks":{},"downloadFile":{},"serverTools":{},"serverResources":{},"logging":{},"sandbox":{"permissions":{"clipboardWrite":{}},"csp":{"connectDomains":["https://api.lab.test:3443","wss://api.lab.test:3443"],"resourceDomains":["https://api.lab.test:3443"]}},"updateModelContext":{"text":{}},"message":{"text":{}}} |
| ℹ️ info | Host context | {"toolInfo":{"tool":{"name":"lab_probe","title":"Run MCP App capability probe","description":"Render the lab view and run its capability probe (workers, OPFS, WASM/SQLite, eval, nested iframes, code-mode sandbox, CORS simple vs preflighted requests, host bridge methods). Waits up to wait_seconds for the view to report; returns the results if the host renders views while a tool call is still runnin |
| ✅ pass | View is live while the tool call is still running | tool-input arrived and no tool-result yet: the server can wait for the view (rendezvous) and return its output as the tool result |
| ✅ pass | tools/call to own server (no CORS involved) | todo_list OK in 24ms (0 todos) |
| ✅ pass | resources/list via host | 4 resources |
| ✅ pass | ui/update-model-context | accepted |
| ℹ️ info | Other view→host methods advertised | message=yes, openLinks=yes, downloadFile=yes, logging=yes, sampling=no, serverTools=yes (ui/message not auto-sent: in claude.ai it posts into the chat) |
| ℹ️ info | Host listed the view's own tools (app tools) | not (yet) listed by the host |

## Probe details: spec profile

| status | probe | detail |
|---|---|---|
| ℹ️ info | View origin & context | origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101; ancestors=["https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101","https://claude.test:4100"]; secure=true; crossOriginIsolated=false |
| ℹ️ info | Effective CSP (captured from a deliberate violation) | default-src 'none'; script-src 'self' 'unsafe-inline' https://api.lab.test:3443; style-src 'self' 'unsafe-inline' https://api.lab.test:3443; img-src 'self' data: https://api.lab.test:3443; font-src 'self' https://api.lab.test:3443; media-src 'self' data: https://api.lab.test:3443; connect-src 'self' https://api.lab.test:3443 wss://api.lab.test:3443; frame-src 'none'; base-uri 'self'; object-src 'n |
| ℹ️ info | Sandbox restrictions | topLocation: SecurityError; cookie: readable; popup: blocked (null); allowSameOrigin: yes |
| ❌ fail | Form submission (sandbox allow-forms) | submit event never fired: the sandbox lacks allow-forms, so <form onSubmit> handlers are dead. Handle Enter/clicks directly. |
| ✅ pass | localStorage | read/write OK; previous loads seen: 1 |
| ✅ pass | IndexedDB | read/write OK; previous loads seen: 1 |
| ✅ pass | Cache API | put/match OK: ok |
| ✅ pass | document.cookie (SameSite=None; Secure; Partitioned) | cookie set and read back (partitioned) |
| ℹ️ info | navigator.storage estimate / persist | quota=10240 MiB usage=162 KiB persisted=false hasStorageAccess=true |
| ✅ pass | OPFS from the main thread (getDirectory + createWritable) | read/write OK; this origin's OPFS has seen 1 previous load(s), last 4s ago |
| ❌ fail | OPFS sync access handle inside a worker | SQLite worker unavailable |
| ❌ fail | Worker from blob: URL (classic) | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | Worker from blob: URL (type: module) | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | Worker from data: URL | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | Worker from the server's URL (resourceDomains) | SecurityError: Failed to construct 'Worker': Script at 'https://api.lab.test:3443/assets/hello-worker.js' cannot be accessed from origin 'https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101'. (browsers require worker URLs to be same-origin; use blob: + importScripts or fetch) |
| ❌ fail | blob: worker that importScripts() from the server | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | fetch() from a worker (connect-src inherited) | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | WebAssembly inside a worker | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | Worker started from inside a worker | Error: worker failed to load (blocked by CSP worker-src/script-src?) |
| ❌ fail | SharedWorker from blob: URL | Error: SharedWorker failed |
| ❌ fail | Service worker registration | TypeError: Failed to register a ServiceWorker: The URL protocol of the script ('blob:https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101/1914fb85-fb1b-4c0b-aa03-985541c4deda') is not supported. |
| ❌ fail | WebAssembly on the main thread | CompileError: WebAssembly.instantiate(): Compiling or instantiating WebAssembly module violates the following Content Security policy directive because 'unsafe-eval' is not an allowed source of script in the following Content Security Policy directive: "script-src 'self' 'unsafe-inline' https://api.lab.test:3443". |
| ❌ fail | eval() / new Function() | EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: script-src 'self' 'unsafe-inline' https://api.lab.test:3443".  |
| ❌ fail | SharedArrayBuffer / Atomics | unavailable (crossOriginIsolated=false); rules out sqlite's "opfs" VFS, threads, wasm threads |
| ❌ fail | sqlite-wasm in a worker | Error: SQLite worker failed: could not start (blocked by CSP worker-src/script-src?) |
| ❌ fail | SQLite database survives reloads | no database |
| ❌ fail | SQL round trip | Error: SQLite worker failed: could not start (blocked by CSP worker-src/script-src?) |
| ✅ pass | Nested srcdoc iframe, sandbox=allow-scripts (opaque origin) | origin=null; its localStorage: SecurityError; parent DOM: SecurityError |
| ❌ fail | Nested iframe from blob: URL (sandboxed) | blocked by CSP frame-src |
| ❌ fail | Nested iframe from data: URL | blocked by CSP frame-src |
| ❌ fail | Nested iframe of an https/http page (frameDomains) | blocked by CSP frame-src (frameDomains not granted) |
| ❌ fail | blob: Worker inside an opaque-origin iframe | worker error |
| ℹ️ info | Does a busy opaque iframe block the view's main thread? | yes: view main thread stalled 704ms (same thread). Use a Worker for untrusted/long-running code. |
| ❌ fail | Code mode: compose tools + sql + http in a "iframe-worker" sandbox | worker error: could not start inside the opaque iframe (blocked by CSP worker-src/script-src?) |
| ❌ fail | Code mode: compose tools + sql + http in a "worker" sandbox | worker error: failed to start |
| ✅ pass | Code mode: compose tools + sql + http in a "iframe" sandbox | 3 brokered calls in 61ms → {"serverTodos":0,"scratchRows":"sql unavailable: SQLite worker failed: could not start (blocked by CSP worker","echoStatus":200,"seenOrigin":"https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101"} |
| ❌ fail | Code mode: runaway script is terminated | {"error":"worker error: could not start inside the opaque iframe (blocked by CSP worker-src/script-src?)"} |
| ❌ fail | Code mode: what sandboxed code can reach directly | worker error: could not start inside the opaque iframe (blocked by CSP worker-src/script-src?) |
| ✅ pass | GET, nested JSON in ?q= (base64url), no custom headers | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=446, q decoded OK |
| ✅ pass | GET + Accept: application/json | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=35 |
| ✅ pass | GET + Range: bytes=0-99 | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=34 |
| ❌ fail | GET + X-Lab-Custom header | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | GET + Authorization: Bearer | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | GET + Content-Type: application/json | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ✅ pass | POST JSON body as text/plain | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=39 |
| ✅ pass | POST application/x-www-form-urlencoded | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=34 |
| ❌ fail | POST application/json | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ❌ fail | PUT | TypeError: Failed to fetch (preflight refused: server answers OPTIONS with 405) |
| ✅ pass | GET with ~8 KiB query | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=8441, q decoded OK |
| ✅ pass | GET with ~15 KiB query | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=15109, q decoded OK |
| ❌ fail | GET with ~40 KiB query | TypeError: Failed to fetch (no preflight; the server rejected the URL: Node's default 16 KiB header limit answers 431 without CORS headers) |
| ✅ pass | GET credentials: 'include' (server echoes Origin + ACAC) | HTTP 200; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101, urlLength=40 |
| ✅ pass | POST mode: 'no-cors' (opaque response) | request sent; response opaque (unreadable) by design |
| ✅ pass | navigator.sendBeacon | beacon queued (response unreadable by design) |
| ✅ pass | EventSource (SSE) GET | 3 events received |
| ✅ pass | WebSocket (connect-src ws/wss) | connected; server saw Origin=https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101 |
| ❌ fail | fetch() to an origin not in connectDomains | blocked by CSP connect-src (as declared) |
| ✅ pass | Server-side audit: which requests triggered an OPTIONS preflight | 11 simple request shapes reached the server with no OPTIONS; 5 shapes were preflighted (and so failed). Origins seen: https://c131526e464ddb63572646a0b270f835.claudemcpcontent.test:4101. |
| ℹ️ info | Host capabilities (ui/initialize) | {"openLinks":{},"downloadFile":{},"serverTools":{},"serverResources":{},"logging":{},"sandbox":{"permissions":{"clipboardWrite":{}},"csp":{"connectDomains":["https://api.lab.test:3443","wss://api.lab.test:3443"],"resourceDomains":["https://api.lab.test:3443"]}},"updateModelContext":{"text":{}},"message":{"text":{}}} |
| ℹ️ info | Host context | {"toolInfo":{"tool":{"name":"lab_probe","title":"Run MCP App capability probe","description":"Render the lab view and run its capability probe (workers, OPFS, WASM/SQLite, eval, nested iframes, code-mode sandbox, CORS simple vs preflighted requests, host bridge methods). Waits up to wait_seconds for the view to report; returns the results if the host renders views while a tool call is still runnin |
| ✅ pass | View is live while the tool call is still running | tool-input arrived and no tool-result yet: the server can wait for the view (rendezvous) and return its output as the tool result |
| ✅ pass | tools/call to own server (no CORS involved) | todo_list OK in 20ms (0 todos) |
| ✅ pass | resources/list via host | 4 resources |
| ✅ pass | ui/update-model-context | accepted |
| ℹ️ info | Other view→host methods advertised | message=yes, openLinks=yes, downloadFile=yes, logging=yes, sampling=no, serverTools=yes (ui/message not auto-sent: in claude.ai it posts into the chat) |
| ℹ️ info | Host listed the view's own tools (app tools) | not (yet) listed by the host |
