import { app, callTool, hostSupports, state, timeline } from "../bridge";
import { config } from "../config";
import { getDb } from "../db/client";
import { runScript, type SandboxKind } from "../sandbox/runner";
import { viewCapabilities } from "../sandbox/caps";
import { b64url } from "../sync";

export type Status = "pass" | "fail" | "warn" | "info" | "skip";
export interface ProbeResult {
  id: string;
  group: string;
  name: string;
  status: Status;
  detail: string;
  ms: number;
  data?: unknown;
}
type Outcome = { status: Status; detail: string; data?: unknown };

// --------------------------------------------------------------- CSP capture
/** Every CSP violation the view's document sees (installed at import time). */
export const violations: { directive: string; blocked: string; policy: string; at: number }[] = [];
document.addEventListener("securitypolicyviolation", (e) => {
  violations.push({ directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI, policy: e.originalPolicy, at: performance.now() });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errStr = (e: any) => `${e?.name ?? "Error"}: ${e?.message ?? e}`;

function withTimeout<T>(p: Promise<T>, ms: number, what = "timed out"): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what} after ${ms}ms`)), ms))]);
}

/** Wait briefly for a CSP violation matching `pred` that happened after `since`. */
async function violationSince(since: number, pred: (v: (typeof violations)[number]) => boolean, ms = 600) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    const v = violations.find((x) => x.at >= since && pred(x));
    if (v) return v;
    await sleep(25);
  }
  return undefined;
}

// A 41-byte wasm module exporting add(i32, i32) -> i32.
const ADD_WASM = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x07, 0x01, 0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f, 0x03, 0x02, 0x01, 0x00, 0x07, 0x07, 0x01, 0x03,
  0x61, 0x64, 0x64, 0x00, 0x00, 0x0a, 0x09, 0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b,
]);

/** Start a worker from source and wait for its first message. */
function workerRoundTrip(make: () => Worker, ms = 4000): Promise<any> {
  return new Promise((resolve, reject) => {
    let w: Worker;
    try {
      w = make();
    } catch (e) {
      return reject(e);
    }
    const t = setTimeout(() => {
      w.terminate();
      reject(new Error(`no message within ${ms}ms`));
    }, ms);
    w.onmessage = (e) => {
      clearTimeout(t);
      w.terminate();
      resolve(e.data);
    };
    w.onerror = (e) => {
      e.preventDefault();
      clearTimeout(t);
      w.terminate();
      reject(new Error(e.message || "worker failed to load (blocked by CSP worker-src/script-src?)"));
    };
  });
}
const blobUrl = (src: string, type = "text/javascript") => URL.createObjectURL(new Blob([src], { type }));

/** Create a nested iframe that posts {type:"lab-frame", ...} back. */
function frameRoundTrip(setup: (f: HTMLIFrameElement) => void, ms = 3000): Promise<any> {
  return new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;border:0";
    const onMsg = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || e.data?.type !== "lab-frame") return;
      cleanup();
      resolve(e.data);
    };
    const t = setTimeout(() => {
      cleanup();
      reject(new Error(`no message from frame within ${ms}ms`));
    }, ms);
    const cleanup = () => {
      clearTimeout(t);
      removeEventListener("message", onMsg);
      f.remove();
    };
    addEventListener("message", onMsg);
    setup(f);
    document.body.appendChild(f);
  });
}

const FRAME_REPORT = `<script>
  let ls; try { localStorage.setItem("lab", "1"); ls = "readable"; } catch (e) { ls = e.name; }
  let parentDom; try { parentDom = parent.document.title !== undefined ? "accessible" : "?"; } catch (e) { parentDom = e.name; }
  parent.postMessage({ type: "lab-frame", origin: self.origin, ls, parentDom, secure: isSecureContext }, "*");
</script>`;

// --------------------------------------------------------------- the probes
interface ProbeDef {
  id: string;
  group: string;
  name: string;
  run: (ctx: Ctx) => Promise<Outcome>;
  timeoutMs?: number;
}
interface Ctx {
  rid: string;
  toolResultBeforeStart: boolean;
}

const P: ProbeDef[] = [];
const def = (group: string, id: string, name: string, run: ProbeDef["run"], timeoutMs?: number) => P.push({ id: `${group}.${id}`, group, name, run, timeoutMs });

// ---- env
def("env", "origin", "View origin & context", async () => {
  const d = {
    origin: self.origin, // not location.origin: a srcdoc document's URL is about:srcdoc, whose URL-origin is always "null"
    href: location.href.slice(0, 80),
    referrer: document.referrer || null,
    ancestorOrigins: (location as any).ancestorOrigins ? [...(location as any).ancestorOrigins] : null,
    isSecureContext,
    crossOriginIsolated: (self as any).crossOriginIsolated,
    declaredDomain: config.declared.domain ?? null,
  };
  const opaque = self.origin === "null";
  return {
    status: "info",
    detail: `origin=${d.origin}${opaque ? " (opaque: sandbox lacks allow-same-origin)" : ""}; ancestors=${JSON.stringify(d.ancestorOrigins)}; secure=${d.isSecureContext}; crossOriginIsolated=${d.crossOriginIsolated}`,
    data: d,
  };
});

def("env", "csp", "Effective CSP (captured from a deliberate violation)", async () => {
  const since = performance.now();
  const img = new Image();
  img.src = "https://csp-probe.invalid/pixel.png";
  const v = await violationSince(since, (x) => x.blocked.includes("csp-probe.invalid"), 1200);
  const policy = v?.policy ?? violations.find((x) => x.policy)?.policy;
  if (!policy) return { status: "info", detail: "no CSP violation observed: the view appears to run without a Content-Security-Policy" };
  return { status: "info", detail: policy, data: { policy } };
});

def("env", "sandbox", "Sandbox restrictions", async () => {
  const d: Record<string, string> = {};
  try {
    d.topLocation = String(window.top!.location.href);
  } catch (e) {
    d.topLocation = (e as Error).name;
  }
  try {
    d.cookie = (document.cookie, "readable");
  } catch (e) {
    d.cookie = (e as Error).name;
  }
  try {
    const w = window.open("about:blank", "_blank");
    d.popup = w ? "opened" : "blocked (null)";
    w?.close();
  } catch (e) {
    d.popup = (e as Error).name;
  }
  d.allowSameOrigin = self.origin === "null" ? "no (opaque origin)" : "yes";
  return { status: "info", detail: Object.entries(d).map(([k, v]) => `${k}: ${v}`).join("; "), data: d };
});

def("env", "forms", "Form submission (sandbox allow-forms)", async () => {
  const f = document.createElement("form");
  let fired = false;
  f.addEventListener("submit", (e) => {
    fired = true;
    e.preventDefault();
  });
  document.body.appendChild(f);
  try {
    f.requestSubmit();
  } catch (e) {
    f.remove();
    return { status: "fail", detail: errStr(e) };
  }
  f.remove();
  return fired
    ? { status: "pass", detail: "submit event fired (preventDefault works)" }
    : { status: "fail", detail: "submit event never fired: the sandbox lacks allow-forms, so <form onSubmit> handlers are dead. Handle Enter/clicks directly." };
});

// ---- storage
def("storage", "localStorage", "localStorage", async () => {
  try {
    const prev = localStorage.getItem("lab-visits");
    localStorage.setItem("lab-visits", String(Number(prev ?? 0) + 1));
    return { status: "pass", detail: `read/write OK; previous loads seen: ${prev ?? 0}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "indexedDB", "IndexedDB", async () => {
  try {
    const db: IDBDatabase = await withTimeout(
      new Promise((res, rej) => {
        const r = indexedDB.open("lab", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      }),
      3000,
    );
    const prev = await new Promise<any>((res, rej) => {
      const tx = db.transaction("kv", "readwrite");
      const s = tx.objectStore("kv");
      const g = s.get("visits");
      g.onsuccess = () => {
        s.put((g.result ?? 0) + 1, "visits");
        res(g.result ?? 0);
      };
      g.onerror = () => rej(g.error);
    });
    db.close();
    return { status: "pass", detail: `read/write OK; previous loads seen: ${prev}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "cacheApi", "Cache API", async () => {
  try {
    const c = await caches.open("lab");
    await c.put("/lab-probe", new Response("ok"));
    return { status: "pass", detail: `put/match OK: ${await (await c.match("/lab-probe"))?.text()}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "cookie", "document.cookie (SameSite=None; Secure; Partitioned)", async () => {
  try {
    document.cookie = "lab_probe=1; SameSite=None; Secure; Partitioned; Path=/";
    const ok = document.cookie.includes("lab_probe=1");
    return { status: ok ? "pass" : "fail", detail: ok ? "cookie set and read back (partitioned)" : `cookie not stored; document.cookie=${JSON.stringify(document.cookie)}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "quota", "navigator.storage estimate / persist", async () => {
  try {
    const est = await navigator.storage.estimate();
    const persisted = await navigator.storage.persisted?.();
    let hasAccess: unknown = "n/a";
    try {
      hasAccess = await (document as any).hasStorageAccess?.();
    } catch (e) {
      hasAccess = errStr(e);
    }
    return {
      status: "info",
      detail: `quota=${Math.round((est.quota ?? 0) / 2 ** 20)} MiB usage=${Math.round((est.usage ?? 0) / 1024)} KiB persisted=${persisted} hasStorageAccess=${hasAccess}`,
      data: { est, persisted, hasAccess },
    };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "opfsMain", "OPFS from the main thread (getDirectory + createWritable)", async () => {
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle("lab-visits.json", { create: true });
    const f = await fh.getFile();
    const prev = f.size ? JSON.parse(await f.text()) : { count: 0 };
    const next = { count: prev.count + 1, firstAt: prev.firstAt ?? Date.now(), lastAt: Date.now() };
    const w = await (fh as any).createWritable();
    await w.write(JSON.stringify(next));
    await w.close();
    return {
      status: "pass",
      detail: `read/write OK; this origin's OPFS has seen ${prev.count} previous load(s)${prev.lastAt ? `, last ${Math.round((Date.now() - prev.lastAt) / 1000)}s ago` : ""}`,
      data: next,
    };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("storage", "opfsWorker", "OPFS sync access handle inside a worker", async () => {
  const db = await getDb().catch(() => undefined);
  if (!db) return { status: "fail", detail: "SQLite worker unavailable" };
  const env = await db.call("env");
  if (env.syncAccessHandleRoundTrip === "hello") return { status: "pass", detail: "createSyncAccessHandle read/write OK in a blob: worker", data: env };
  return { status: "fail", detail: env.syncAccessHandleError ?? "unknown", data: env };
});

// ---- workers
def("workers", "blobClassic", "Worker from blob: URL (classic)", async () => {
  try {
    const d = await workerRoundTrip(() => new Worker(blobUrl("postMessage({ href: location.href.slice(0, 40), importScripts: typeof importScripts })")));
    return { status: "pass", detail: `ran at ${d.href}…`, data: d };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "blobModule", "Worker from blob: URL (type: module)", async () => {
  try {
    await workerRoundTrip(() => new Worker(blobUrl("postMessage(import.meta.url.slice(0, 5))"), { type: "module" }));
    return { status: "pass", detail: "module worker ran" };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "dataUrl", "Worker from data: URL", async () => {
  try {
    const d = await workerRoundTrip(() => new Worker("data:text/javascript,postMessage(self.origin)"));
    return { status: "pass", detail: `ran with origin ${d}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "crossOriginUrl", "Worker from the server's URL (resourceDomains)", async () => {
  try {
    await workerRoundTrip(() => new Worker(`${config.apiBase}/assets/hello-worker.js`));
    return { status: "pass", detail: "cross-origin worker script loaded" };
  } catch (e) {
    return { status: "fail", detail: `${errStr(e)} (browsers require worker URLs to be same-origin; use blob: + importScripts or fetch)` };
  }
});

def("workers", "importScripts", "blob: worker that importScripts() from the server", async () => {
  try {
    const d = await workerRoundTrip(
      () =>
        new Worker(
          blobUrl(`try { importScripts(${JSON.stringify(`${config.apiBase}/assets/hello-worker.js`)}); } catch (e) { postMessage("ERR " + e.name + ": " + e.message); }`),
        ),
    );
    return { status: String(d).startsWith("ERR") ? "fail" : "pass", detail: String(d) };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "fetchInWorker", "fetch() from a worker (connect-src inherited)", async () => {
  try {
    const d = await workerRoundTrip(
      () =>
        new Worker(
          blobUrl(
            `fetch(${JSON.stringify(`${config.apiBase}/api/echo?probe=worker`)}).then(r => r.json()).then(j => postMessage("ok origin=" + j.seen.origin), e => postMessage("ERR " + e))`,
          ),
        ),
    );
    return { status: String(d).startsWith("ok") ? "pass" : "fail", detail: String(d) };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "wasmInWorker", "WebAssembly inside a worker", async () => {
  try {
    const d = await workerRoundTrip(
      () =>
        new Worker(
          blobUrl(
            `WebAssembly.instantiate(new Uint8Array(${JSON.stringify([...ADD_WASM])})).then(r => postMessage("2+3=" + r.instance.exports.add(2, 3)), e => postMessage("ERR " + e))`,
          ),
        ),
    );
    return { status: String(d).startsWith("2+3=5") ? "pass" : "fail", detail: String(d) };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "nested", "Worker started from inside a worker", async () => {
  try {
    const d = await workerRoundTrip(
      () =>
        new Worker(
          blobUrl(
            `try { const w = new Worker(URL.createObjectURL(new Blob(["postMessage('inner ok')"], { type: "text/javascript" }))); w.onmessage = e => postMessage(e.data); w.onerror = e => postMessage("ERR " + e.message); } catch (e) { postMessage("ERR " + e); }`,
          ),
        ),
    );
    return { status: String(d).startsWith("inner ok") ? "pass" : "fail", detail: String(d) };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "shared", "SharedWorker from blob: URL", async () => {
  try {
    const d = await new Promise<any>((resolve, reject) => {
      const sw = new SharedWorker(blobUrl("onconnect = e => e.ports[0].postMessage('shared ok')"));
      const t = setTimeout(() => reject(new Error("no message")), 3000);
      sw.port.onmessage = (e) => {
        clearTimeout(t);
        resolve(e.data);
      };
      sw.onerror = () => {
        clearTimeout(t);
        reject(new Error("SharedWorker failed"));
      };
    });
    return { status: "pass", detail: d };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("workers", "serviceWorker", "Service worker registration", async () => {
  try {
    if (!("serviceWorker" in navigator)) return { status: "fail", detail: "navigator.serviceWorker missing" };
    await navigator.serviceWorker.register(blobUrl("self.addEventListener('fetch', () => {})"));
    return { status: "pass", detail: "registered" };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

// ---- wasm & eval on the main thread
def("js", "wasmMain", "WebAssembly on the main thread", async () => {
  try {
    const r = await WebAssembly.instantiate(ADD_WASM);
    return { status: "pass", detail: `2+3=${(r.instance.exports as any).add(2, 3)}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("js", "eval", "eval() / new Function()", async () => {
  try {
    const a = (0, eval)("1 + 1");
    const b = new Function("x", "return x * 2")(21);
    return { status: "pass", detail: `eval=${a}, new Function=${b}` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("js", "sharedArrayBuffer", "SharedArrayBuffer / Atomics", async () => {
  const ok = typeof SharedArrayBuffer !== "undefined";
  return {
    status: ok ? "pass" : "fail",
    detail: ok ? "available" : `unavailable (crossOriginIsolated=${(self as any).crossOriginIsolated}); rules out sqlite's "opfs" VFS, threads, wasm threads`,
  };
});

// ---- sqlite
def(
  "sqlite",
  "open",
  "sqlite-wasm in a worker",
  async () => {
    try {
      const db = await getDb();
      const i = db.info!;
      return {
        status: i.vfs === "memory" ? "warn" : "pass",
        detail:
          `SQLite ${i.sqliteVersion}, vfs=${i.vfs}${i.opfsError ? ` (OPFS failed: ${i.opfsError})` : ""}; ` +
          `${i.role === "owner" ? "this view owns it" : `shared from owner view ${i.ownerView} over BroadcastChannel`}; wasm via ${i.wasmSource} in ${i.wasmLoadMs}ms; init ${i.initMs}ms`,
        data: i,
      };
    } catch (e) {
      return { status: "fail", detail: errStr(e) };
    }
  },
  20_000,
);

def("sqlite", "persistence", "SQLite database survives reloads", async () => {
  const db = await getDb().catch(() => undefined);
  const i = db?.info;
  if (!i) return { status: "fail", detail: "no database" };
  if (!i.persistent) return { status: "fail", detail: "in-memory only" };
  return {
    status: i.opens > 1 ? "pass" : "info",
    detail:
      i.opens > 1
        ? `opened ${i.opens} times; last open ${Math.round((Date.now() - (i.lastOpenedAt ?? 0)) / 1000)}s ago`
        : "first open of this database in this origin/partition (reload the view to confirm persistence)",
  };
});

def("sqlite", "query", "SQL round trip", async () => {
  const db = await getDb();
  await db.run("CREATE TABLE IF NOT EXISTS probe_scratch (k TEXT PRIMARY KEY, v TEXT)");
  await db.run("INSERT OR REPLACE INTO probe_scratch VALUES ('t', ?)", new Date().toISOString());
  const rows = await db.query("SELECT count(*) AS n FROM todos");
  return { status: "pass", detail: `ok; local todos: ${(rows[0] as any).n}` };
});

// ---- nested iframes as sandboxes
def("sandbox", "srcdocOpaque", "Nested srcdoc iframe, sandbox=allow-scripts (opaque origin)", async () => {
  try {
    const d = await frameRoundTrip((f) => {
      f.setAttribute("sandbox", "allow-scripts");
      f.srcdoc = FRAME_REPORT;
    });
    return { status: "pass", detail: `origin=${d.origin}; its localStorage: ${d.ls}; parent DOM: ${d.parentDom}`, data: d };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("sandbox", "blobFrame", "Nested iframe from blob: URL (sandboxed)", async () => {
  const since = performance.now();
  try {
    const d = await frameRoundTrip((f) => {
      f.setAttribute("sandbox", "allow-scripts");
      f.src = blobUrl(FRAME_REPORT, "text/html");
    });
    return { status: "pass", detail: `origin=${d.origin}`, data: d };
  } catch (e) {
    const v = await violationSince(since, (x) => x.directive.startsWith("frame-src"), 100);
    return { status: "fail", detail: v ? `blocked by CSP ${v.directive}` : errStr(e) };
  }
});

def("sandbox", "dataFrame", "Nested iframe from data: URL", async () => {
  const since = performance.now();
  try {
    const d = await frameRoundTrip((f) => {
      f.src = "data:text/html," + encodeURIComponent(FRAME_REPORT);
    });
    return { status: "pass", detail: `origin=${d.origin}`, data: d };
  } catch (e) {
    const v = await violationSince(since, (x) => x.directive.startsWith("frame-src"), 100);
    return { status: "fail", detail: v ? `blocked by CSP ${v.directive}` : errStr(e) };
  }
});

def("sandbox", "remoteFrame", "Nested iframe of an https/http page (frameDomains)", async () => {
  const since = performance.now();
  const f = document.createElement("iframe");
  f.style.cssText = "position:absolute;width:1px;height:1px;opacity:0;border:0";
  f.src = `${config.apiBase}/healthz`;
  document.body.appendChild(f);
  const v = await violationSince(since, (x) => x.directive.startsWith("frame-src"), 1500);
  f.remove();
  return v ? { status: "fail", detail: `blocked by CSP ${v.directive} (frameDomains not granted)` } : { status: "pass", detail: "no frame-src violation; frame navigated" };
});

def("sandbox", "workerInOpaqueFrame", "blob: Worker inside an opaque-origin iframe", async () => {
  try {
    const d = await frameRoundTrip((f) => {
      f.setAttribute("sandbox", "allow-scripts");
      f.srcdoc = `<script>
        try { const w = new Worker(URL.createObjectURL(new Blob(["postMessage(self.origin)"], { type: "text/javascript" })));
          w.onmessage = (e) => parent.postMessage({ type: "lab-frame", ok: true, origin: e.data }, "*");
          w.onerror = (e) => parent.postMessage({ type: "lab-frame", ok: false, err: e.message || "worker error" }, "*");
        } catch (e) { parent.postMessage({ type: "lab-frame", ok: false, err: String(e) }, "*"); }
      </script>`;
    });
    return d.ok ? { status: "pass", detail: `worker origin=${d.origin}` } : { status: "fail", detail: d.err };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("sandbox", "threadIsolation", "Does a busy opaque iframe block the view's main thread?", async () => {
  let maxGap = 0;
  let last = performance.now();
  const iv = setInterval(() => {
    const n = performance.now();
    maxGap = Math.max(maxGap, n - last);
    last = n;
  }, 10);
  try {
    await frameRoundTrip((f) => {
      f.setAttribute("sandbox", "allow-scripts");
      f.srcdoc = `<script>setTimeout(() => { const end = Date.now() + 700; while (Date.now() < end) {} parent.postMessage({ type: "lab-frame" }, "*"); }, 50)</script>`;
    });
    await sleep(50);
  } finally {
    clearInterval(iv);
  }
  const blocked = maxGap > 400;
  return {
    status: "info",
    detail: blocked
      ? `yes: view main thread stalled ${Math.round(maxGap)}ms (same thread). Use a Worker for untrusted/long-running code.`
      : `no: max main-thread gap ${Math.round(maxGap)}ms (iframe ran in another process/thread)`,
  };
});

// ---- code mode
const CODE_MODE_SAMPLE = `
const before = await tools.todo_list({});
let scratchRows;
try {
  await sql("CREATE TABLE IF NOT EXISTS cm_scratch (n INTEGER)");
  await sql("INSERT INTO cm_scratch VALUES (?)", before.todos.length);
  scratchRows = (await sql("SELECT count(*) AS n FROM cm_scratch"))[0].n;
} catch (e) { scratchRows = "sql unavailable: " + e.message.slice(0, 60); }
const echo = await http(${JSON.stringify(`${config.apiBase}/api/echo?probe=codemode&x=1`)});
console.log("server todos", before.todos.length);
return { serverTodos: before.todos.length, scratchRows, echoStatus: echo.status, seenOrigin: echo.body.seen.origin };
`;

for (const kind of ["iframe-worker", "worker", "iframe"] as SandboxKind[]) {
  def("codemode", kind, `Code mode: compose tools + sql + http in a "${kind}" sandbox`, async () => {
    const r = await runScript(CODE_MODE_SAMPLE, viewCapabilities(), { sandbox: kind, timeoutMs: 8000 });
    if (!r.ok) return { status: "fail", detail: r.error ?? "failed", data: r };
    return { status: "pass", detail: `${r.calls.length} brokered calls in ${r.ms}ms → ${JSON.stringify(r.value)}`, data: r };
  });
}

def("codemode", "timeout", "Code mode: runaway script is terminated", async () => {
  const t0 = performance.now();
  const r = await runScript("while (true) {}", viewCapabilities(), { sandbox: "iframe-worker", timeoutMs: 500 });
  const tick = await new Promise<number>((res) => {
    const s = performance.now();
    setTimeout(() => res(performance.now() - s), 0);
  });
  return r.timedOut && tick < 200
    ? { status: "pass", detail: `terminated after ${Math.round(performance.now() - t0)}ms; view stayed responsive` }
    : { status: "fail", detail: JSON.stringify({ timedOut: r.timedOut, error: r.error }) };
});

def("codemode", "isolation", "Code mode: what sandboxed code can reach directly", async () => {
  const code = `
    const out = {};
    out.fetch = typeof fetch; out.indexedDB = typeof indexedDB; out.storage = typeof navigator.storage;
    out.origin = self.origin;
    try { out.opfs = (await navigator.storage.getDirectory()) ? "reachable" : "no"; } catch (e) { out.opfs = e.name || String(e); }
    return out;`;
  const r = await runScript(code, viewCapabilities(), { sandbox: "iframe-worker", timeoutMs: 4000 });
  if (!r.ok) return { status: "fail", detail: r.error ?? "" };
  const v: any = r.value;
  const isolated = v.origin === "null" && v.fetch === "undefined" && v.opfs !== "reachable";
  return { status: isolated ? "pass" : "warn", detail: JSON.stringify(v) };
});

// ---- network / CORS
const complexQuery = (pad: number) => ({
  filter: {
    and: [
      { field: "title", op: "contains", value: 'naïve café ✓ "quotes" & ampersands = ? # /' },
      { or: [{ field: "done", op: "eq", value: false }, { field: "updated_at", op: "gt", value: 1_700_000_000_000 }] },
    ],
  },
  sort: [{ field: "created_at", dir: "desc" }],
  page: { size: 50, cursor: null },
  pad: "x".repeat(pad),
});

type NetCase = { id: string; name: string; expectPreflight: boolean; run: (url: string) => Promise<Response | string> };
const netCases: NetCase[] = [
  { id: "get-complex", name: "GET, nested JSON in ?q= (base64url), no custom headers", expectPreflight: false, run: (u) => fetch(`${u}&q=${b64url(complexQuery(0))}`) },
  { id: "get-accept", name: "GET + Accept: application/json", expectPreflight: false, run: (u) => fetch(u, { headers: { Accept: "application/json" } }) },
  { id: "get-range", name: "GET + Range: bytes=0-99", expectPreflight: false, run: (u) => fetch(u, { headers: { Range: "bytes=0-99" } }) },
  { id: "get-custom", name: "GET + X-Lab-Custom header", expectPreflight: true, run: (u) => fetch(u, { headers: { "X-Lab-Custom": "1" } }) },
  { id: "get-auth", name: "GET + Authorization: Bearer", expectPreflight: true, run: (u) => fetch(u, { headers: { Authorization: "Bearer test" } }) },
  { id: "get-ctype-json", name: "GET + Content-Type: application/json", expectPreflight: true, run: (u) => fetch(u, { headers: { "Content-Type": "application/json" } }) },
  {
    id: "post-textplain",
    name: "POST JSON body as text/plain",
    expectPreflight: false,
    run: (u) => fetch(u, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(complexQuery(0)) }),
  },
  { id: "post-form", name: "POST application/x-www-form-urlencoded", expectPreflight: false, run: (u) => fetch(u, { method: "POST", body: new URLSearchParams({ a: "1", b: "two" }) }) },
  {
    id: "post-json",
    name: "POST application/json",
    expectPreflight: true,
    run: (u) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
  },
  { id: "put", name: "PUT", expectPreflight: true, run: (u) => fetch(u, { method: "PUT", body: "x" }) },
  { id: "get-8k", name: "GET with ~8 KiB query", expectPreflight: false, run: (u) => fetch(`${u}&q=${b64url(complexQuery(6000))}`) },
  { id: "get-15k", name: "GET with ~15 KiB query", expectPreflight: false, run: (u) => fetch(`${u}&q=${b64url(complexQuery(11000))}`) },
  { id: "get-40k", name: "GET with ~40 KiB query", expectPreflight: false, run: (u) => fetch(`${u}&q=${b64url(complexQuery(30000))}`) },
  { id: "get-cred", name: "GET credentials: 'include' (server echoes Origin + ACAC)", expectPreflight: false, run: (u) => fetch(`${u}&cred=1`, { credentials: "include" }) },
  { id: "no-cors-post", name: "POST mode: 'no-cors' (opaque response)", expectPreflight: false, run: (u) => fetch(u, { method: "POST", mode: "no-cors", body: "fire and forget" }) },
  {
    id: "beacon",
    name: "navigator.sendBeacon",
    expectPreflight: false,
    run: async (u) => (navigator.sendBeacon(u, "beacon body") ? "queued" : "refused"),
  },
];

for (const c of netCases) {
  def("network", c.id, c.name, async (ctx) => {
    const url = `${config.apiBase}/api/echo?probe=p-${ctx.rid}-${c.id}`;
    const since = performance.now();
    try {
      const r = await withTimeout(c.run(url), 5000);
      if (typeof r === "string") return { status: r === "queued" ? "pass" : "fail", detail: `beacon ${r} (response unreadable by design)` };
      if (r.type === "opaque") return { status: "pass", detail: "request sent; response opaque (unreadable) by design" };
      const body = await r.json().catch(() => undefined);
      return {
        status: r.ok ? "pass" : "fail",
        detail: `HTTP ${r.status}; server saw Origin=${body?.seen?.origin ?? "?"}, urlLength=${body?.seen?.urlLength ?? "?"}${body?.q ? ", q decoded OK" : ""}`,
        data: body?.seen,
      };
    } catch (e) {
      const v = await violationSince(since, (x) => x.directive.startsWith("connect-src"), 50);
      const hint = c.expectPreflight
        ? " (preflight refused: server answers OPTIONS with 405)"
        : c.id.startsWith("get-") && c.id.endsWith("k")
          ? " (no preflight; the server rejected the URL: Node's default 16 KiB header limit answers 431 without CORS headers)"
          : "";
      return { status: "fail", detail: v ? `blocked by CSP ${v.directive}` : `${errStr(e)}${hint}` };
    }
  });
}

def("network", "eventsource", "EventSource (SSE) GET", async (ctx) => {
  try {
    const got = await withTimeout(
      new Promise<number>((resolve, reject) => {
        const es = new EventSource(`${config.apiBase}/api/sse?probe=p-${ctx.rid}-sse`);
        let n = 0;
        es.onmessage = () => {
          if (++n === 3) {
            es.close();
            resolve(n);
          }
        };
        es.onerror = () => {
          es.close();
          n ? resolve(n) : reject(new Error("EventSource error"));
        };
      }),
      4000,
    );
    return { status: "pass", detail: `${got} events received` };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("network", "websocket", "WebSocket (connect-src ws/wss)", async (ctx) => {
  const since = performance.now();
  try {
    const hello = await withTimeout(
      new Promise<any>((resolve, reject) => {
        const ws = new WebSocket(`${config.wsBase}/ws?probe=p-${ctx.rid}-ws`);
        ws.onmessage = (e) => {
          ws.close();
          resolve(JSON.parse(e.data));
        };
        ws.onerror = () => reject(new Error("WebSocket error"));
      }),
      4000,
    );
    return { status: "pass", detail: `connected; server saw Origin=${hello.origin}` };
  } catch (e) {
    const v = await violationSince(since, (x) => x.directive.startsWith("connect-src"), 50);
    return { status: "fail", detail: v ? `blocked by CSP ${v.directive}` : errStr(e) };
  }
});

def("network", "undeclared", "fetch() to an origin not in connectDomains", async () => {
  const since = performance.now();
  try {
    await withTimeout(fetch("https://undeclared-origin.invalid/x"), 4000);
    return { status: "pass", detail: "allowed" };
  } catch (e) {
    const v = await violationSince(since, (x) => x.directive.startsWith("connect-src"), 200);
    return { status: v ? "fail" : "info", detail: v ? `blocked by CSP ${v.directive} (as declared)` : `${errStr(e)} (no CSP violation: network error only)` };
  }
});

def("network", "preflightAudit", "Server-side audit: which requests triggered an OPTIONS preflight", async (ctx) => {
  await sleep(300); // let beacons / no-cors land
  let entries: any[];
  try {
    entries = (await callTool<{ entries: any[] }>("lab_http_log", { probe: `p-${ctx.rid}` })).entries;
  } catch (e) {
    return { status: "fail", detail: `could not read server log over MCP: ${errStr(e)}` };
  }
  const rows = netCases.map((c) => {
    const mine = entries.filter((x) => x.probe === `p-${ctx.rid}-${c.id}`);
    const options = mine.some((x) => x.method === "OPTIONS");
    const reached = mine.filter((x) => x.method !== "OPTIONS").map((x) => x.method);
    return { case: c.id, expectPreflight: c.expectPreflight, sawOptions: options, reachedServer: reached.join(",") || "no" };
  });
  const surprises = rows.filter((r) => r.expectPreflight !== r.sawOptions);
  const simpleOk = rows.filter((r) => !r.expectPreflight && !r.sawOptions).length;
  const origins = [...new Set(entries.map((e) => e.origin ?? "(none)"))];
  return {
    status: surprises.length ? "warn" : "pass",
    detail:
      `${simpleOk} simple request shapes reached the server with no OPTIONS; ${rows.filter((r) => r.sawOptions).length} shapes were preflighted (and so failed). ` +
      `Origins seen: ${origins.join(", ")}.` +
      (surprises.length ? ` Unexpected: ${JSON.stringify(surprises)}` : ""),
    data: rows,
  };
});

// ---- host bridge
def("host", "capabilities", "Host capabilities (ui/initialize)", async () => ({
  status: "info",
  detail: JSON.stringify(app.getHostCapabilities() ?? null),
  data: { caps: app.getHostCapabilities(), host: app.getHostVersion() },
}));

def("host", "context", "Host context", async () => {
  const c: any = app.getHostContext() ?? {};
  const { styles, ...rest } = c;
  return { status: "info", detail: JSON.stringify({ ...rest, styles: styles ? Object.keys(styles) : undefined }).slice(0, 600), data: rest };
});

def("host", "renderTiming", "View is live while the tool call is still running", async (ctx) => {
  if (config.mode !== "probe" && config.mode !== "script") return { status: "skip", detail: "only meaningful in probe/script mode" };
  if (!state.toolInputAt) return { status: "warn", detail: "no ui/notifications/tool-input received" };
  return ctx.toolResultBeforeStart
    ? { status: "fail", detail: "tool-result arrived before the view started: the host rendered after the call finished, so a waiting tool cannot get a result back from the view" }
    : { status: "pass", detail: "tool-input arrived and no tool-result yet: the server can wait for the view (rendezvous) and return its output as the tool result" };
});

def("host", "callServerTool", "tools/call to own server (no CORS involved)", async () => {
  const t = performance.now();
  const r = await callTool("todo_list", {});
  return { status: "pass", detail: `todo_list OK in ${Math.round(performance.now() - t)}ms (${r.todos.length} todos)` };
});

def("host", "listResources", "resources/list via host", async () => {
  if (!hostSupports("serverResources")) return { status: "fail", detail: "serverResources not advertised" };
  const r = await app.listServerResources({});
  return { status: "pass", detail: `${r.resources.length} resources` };
});

def("host", "updateModelContext", "ui/update-model-context", async () => {
  if (!hostSupports("updateModelContext")) return { status: "fail", detail: "host does not advertise updateModelContext" };
  try {
    await app.updateModelContext({ content: [{ type: "text", text: `mcp-app-lab probe ran in this view at ${new Date().toISOString()}.` }] });
    return { status: "pass", detail: "accepted" };
  } catch (e) {
    return { status: "fail", detail: errStr(e) };
  }
});

def("host", "otherMethods", "Other view→host methods advertised", async () => {
  const caps = ["message", "openLinks", "downloadFile", "logging", "sampling", "serverTools"].map((k) => `${k}=${hostSupports(k) ? "yes" : "no"}`);
  return { status: "info", detail: `${caps.join(", ")} (ui/message not auto-sent: in claude.ai it posts into the chat)` };
});

def("host", "viewTools", "Host listed the view's own tools (app tools)", async () => ({
  status: state.viewToolsListed ? "pass" : "info",
  detail: state.viewToolsListed ? `tools/list on the view called ${state.viewToolsListed}x; calls: ${state.viewToolCalls.map((c) => c.name).join(", ") || "none yet"}` : "not (yet) listed by the host",
}));

// --------------------------------------------------------------- runner
export const PROBES = P;

export async function runProbes(onResult?: (r: ProbeResult) => void, filter?: (p: ProbeDef) => boolean): Promise<ProbeResult[]> {
  const ctx: Ctx = { rid: Math.random().toString(36).slice(2, 8), toolResultBeforeStart: !!state.toolResultAt };
  const out: ProbeResult[] = [];
  for (const p of P.filter(filter ?? (() => true))) {
    const t = performance.now();
    let o: Outcome;
    try {
      o = await withTimeout(p.run(ctx), p.timeoutMs ?? 10_000);
    } catch (e) {
      o = { status: "fail", detail: errStr(e) };
    }
    const r: ProbeResult = { id: p.id, group: p.group, name: p.name, ms: Math.round(performance.now() - t), ...o };
    out.push(r);
    onResult?.(r);
  }
  return out;
}

export function buildReport(results: ProbeResult[], label?: string) {
  return {
    label,
    env: { origin: self.origin, userAgent: navigator.userAgent, at: new Date().toISOString(), mode: config.mode },
    declared: config.declared,
    host: app.getHostVersion() ?? null,
    hostCapabilities: app.getHostCapabilities() ?? null,
    timeline: timeline.slice(0, 50),
    results: results.map(({ data, ...r }) => ({ ...r, data: data === undefined ? undefined : JSON.parse(JSON.stringify(data)) })),
  };
}
