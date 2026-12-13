/**
 * "Code mode" inside an MCP App view.
 *
 * Model-written JavaScript runs in a sandbox nested inside the view and can
 * only reach the outside world through capabilities the view brokers:
 *   tools.<name>(args)   -> app.callServerTool (MCP tools/call via the host)
 *   sql(query, ...args)  -> the view's SQLite worker
 *   http(url, init)      -> fetch() performed by the view
 *
 * Backends:
 *   "worker"         a blob: Worker in the view's own origin. Terminable, off the main thread,
 *                    but shares the view's origin (OPFS, IndexedDB...) unless we scrub globals.
 *   "iframe"         an opaque-origin <iframe sandbox="allow-scripts" srcdoc>. No access to the
 *                    view's storage; runs on a main thread (maybe even the view's).
 *   "iframe-worker"  a blob: Worker started inside that opaque iframe: opaque origin AND terminable.
 *
 * The user's code is concatenated into the script source (not eval'd), so this
 * needs blob: workers / inline scripts, not 'unsafe-eval'.
 */

export type SandboxKind = "iframe-worker" | "worker" | "iframe";

export interface Capabilities {
  tool(name: string, args: Record<string, unknown>): Promise<unknown>;
  sql(query: string, params: unknown[]): Promise<unknown>;
  http(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<unknown>;
}

export interface RunResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  logs: string[];
  calls: { kind: string; name?: string; ms: number; ok: boolean }[];
  sandbox: SandboxKind;
  ms: number;
  timedOut?: boolean;
}

/** Globals removed before user code runs (best effort; the opaque origin is the real boundary). */
const SCRUB = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "indexedDB",
  "caches",
  "importScripts",
  "Worker",
  "SharedWorker",
  "BroadcastChannel",
  "WebTransport",
  "localStorage",
  "sessionStorage",
];

function guestPrelude(transport: "worker" | "port") {
  return `
"use strict";
const __send = ${
    transport === "worker"
      ? "(m) => self.postMessage(m);"
      : `(() => { let port, q = []; addEventListener("message", (e) => { if (e.data && e.data.type === "lab-port") { port = e.ports[0]; port.onmessage = (ev) => __recv(ev.data); q.forEach((m) => port.postMessage(m)); q = []; } }); return (m) => port ? port.postMessage(m) : q.push(m); })();`
  }
const __pending = new Map(); let __seq = 0;
function __recv(m) { const p = __pending.get(m.id); if (!p) return; __pending.delete(m.id); m.ok ? p.resolve(m.value) : p.reject(new Error(m.error)); }
${transport === "worker" ? "self.onmessage = (e) => __recv(e.data);" : ""}
const __rpc = (kind, payload) => new Promise((resolve, reject) => { const id = ++__seq; __pending.set(id, { resolve, reject }); __send({ type: "rpc", id, kind, payload }); });
const __fmt = (a) => { try { return typeof a === "string" ? a : JSON.stringify(a); } catch { return String(a); } };
const tools = new Proxy({}, { get: (_, name) => (args = {}) => __rpc("tool", { name: String(name), args }) });
const sql = (query, ...params) => __rpc("sql", { query, params });
const http = (url, init) => __rpc("http", { url, init });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const console = Object.fromEntries(["log", "info", "warn", "error", "debug"].map((l) => [l, (...a) => __send({ type: "log", text: (l === "log" ? "" : l + ": ") + a.map(__fmt).join(" ") })]));
for (const k of ${JSON.stringify(SCRUB)}) { try { delete globalThis[k]; } catch {} try { Object.defineProperty(globalThis, k, { value: undefined, configurable: false }); } catch {} }
try { Object.defineProperty(navigator, "storage", { value: undefined }); } catch {}
`;
}

function guestBody(code: string) {
  return `
(async () => {
${code}
})().then(
  (v) => { let value; try { value = JSON.parse(JSON.stringify(v === undefined ? null : v)); } catch (e) { value = String(v); } __send({ type: "done", ok: true, value }); },
  (e) => __send({ type: "done", ok: false, error: String((e && e.stack) || e) }),
);
`;
}

export function workerSource(code: string, transport: "worker" | "port" = "worker") {
  return guestPrelude(transport) + guestBody(code);
}

/** srcdoc for the opaque iframe. In iframe-worker mode it only relays to a worker it creates. */
function iframeSrcdoc(kind: "iframe" | "iframe-worker", code: string) {
  if (kind === "iframe") {
    // Report syntax errors (the inline script below fails to parse as a whole).
    return `<!doctype html><meta charset="utf-8"><script>
addEventListener("error", (e) => { const m = { type: "done", ok: false, error: "uncaught: " + e.message }; addEventListener("message", (ev) => { if (ev.data && ev.data.type === "lab-port") ev.ports[0].postMessage(m); }); });
</script><script>${workerSource(code, "port").replace(/<\/script/gi, "<\\/script")}</script>`;
  }
  const src = JSON.stringify(workerSource(code, "worker")).replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><meta charset="utf-8"><script>
addEventListener("message", (e) => {
  if (!e.data || e.data.type !== "lab-port") return;
  const port = e.ports[0];
  let w;
  try { w = new Worker(URL.createObjectURL(new Blob([${src}], { type: "text/javascript" }))); }
  catch (err) { port.postMessage({ type: "done", ok: false, error: "could not start a worker inside the opaque iframe: " + err }); return; }
  w.onmessage = (ev) => port.postMessage(ev.data);
  w.onerror = (ev) => { ev.preventDefault(); port.postMessage({ type: "done", ok: false, error: "worker error: " + (ev.message || "could not start inside the opaque iframe (blocked by CSP worker-src/script-src?)") }); };
  port.onmessage = (ev) => w.postMessage(ev.data);
});
</script>`;
}

export async function runScript(
  code: string,
  caps: Capabilities,
  opts: { sandbox?: SandboxKind; timeoutMs?: number; container?: HTMLElement } = {},
): Promise<RunResult> {
  const sandbox = opts.sandbox ?? "iframe-worker";
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const started = performance.now();
  const logs: string[] = [];
  const calls: RunResult["calls"] = [];

  let post: (m: unknown) => void = () => {};
  let cleanup: () => void = () => {};
  let onMessage!: (m: any) => void;
  let fail!: (msg: string) => void;

  const done = new Promise<RunResult>((resolve) => {
    const finish = (r: Omit<RunResult, "logs" | "calls" | "sandbox" | "ms">) => {
      clearTimeout(timer);
      cleanup();
      resolve({ ...r, logs, calls, sandbox, ms: Math.round(performance.now() - started) });
    };
    const timer = setTimeout(() => finish({ ok: false, error: `timed out after ${timeoutMs}ms (sandbox terminated)`, timedOut: true }), timeoutMs);
    fail = (msg) => finish({ ok: false, error: msg });
    onMessage = async (m: any) => {
      if (!m || typeof m !== "object") return;
      if (m.type === "log") logs.push(String(m.text).slice(0, 2000));
      else if (m.type === "done") finish(m.ok ? { ok: true, value: m.value } : { ok: false, error: m.error });
      else if (m.type === "rpc") {
        const t = performance.now();
        const entry = { kind: m.kind as string, name: m.payload?.name as string | undefined, ms: 0, ok: false };
        calls.push(entry);
        try {
          let value: unknown;
          if (m.kind === "tool") value = await caps.tool(String(m.payload.name), m.payload.args ?? {});
          else if (m.kind === "sql") value = await caps.sql(String(m.payload.query), m.payload.params ?? []);
          else if (m.kind === "http") value = await caps.http(String(m.payload.url), m.payload.init);
          else throw new Error(`unknown capability ${m.kind}`);
          entry.ok = true;
          entry.ms = Math.round(performance.now() - t);
          post({ id: m.id, ok: true, value });
        } catch (e: any) {
          entry.ms = Math.round(performance.now() - t);
          post({ id: m.id, ok: false, error: String(e?.message ?? e) });
        }
      }
    };
  });

  try {
    if (sandbox === "worker") {
      const url = URL.createObjectURL(new Blob([workerSource(code, "worker")], { type: "text/javascript" }));
      const w = new Worker(url, { name: "code-mode" });
      w.onmessage = (e) => onMessage(e.data);
      w.onerror = (e) => {
        e.preventDefault();
        fail(`worker error: ${e.message || "failed to start"}`);
      };
      post = (m) => w.postMessage(m);
      cleanup = () => {
        w.terminate();
        URL.revokeObjectURL(url);
      };
    } else {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts"); // no allow-same-origin => opaque origin
      frame.style.display = "none";
      frame.srcdoc = iframeSrcdoc(sandbox, code);
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => onMessage(e.data);
      post = (m) => ch.port1.postMessage(m);
      cleanup = () => {
        ch.port1.close();
        frame.remove();
      };
      frame.addEventListener("load", () => frame.contentWindow?.postMessage({ type: "lab-port" }, "*", [ch.port2]), { once: true });
      (opts.container ?? document.body).appendChild(frame);
    }
  } catch (e: any) {
    fail(`could not create ${sandbox} sandbox: ${e?.message ?? e}`);
  }
  return done;
}
