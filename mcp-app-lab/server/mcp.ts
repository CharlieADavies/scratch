import { readFileSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import * as store from "./db.js";
import * as rv from "./rendezvous.js";
import { CONNECT_DOMAINS, PUBLIC_BASE_URL, RESOURCE_DOMAINS, ROOT, UI_DOMAIN, MCP_URL } from "./config.js";

const APP_HTML_PATH = path.join(ROOT, "dist", "app", "index.html");
const WASM_PATH = path.join(ROOT, "node_modules", "@sqlite.org", "sqlite-wasm", "dist", "sqlite3.wasm");

export type ViewMode = "todo" | "probe" | "script";

let htmlCache: { mtime: number; html: string } | undefined;
function appHtml(mode: ViewMode): string {
  if (!existsSync(APP_HTML_PATH)) {
    return `<!doctype html><p>App not built. Run <code>npm run build</code>.</p>`;
  }
  const mtime = statSync(APP_HTML_PATH).mtimeMs;
  if (!htmlCache || htmlCache.mtime !== mtime) {
    htmlCache = { mtime, html: readFileSync(APP_HTML_PATH, "utf8") };
  }
  const config = {
    mode,
    apiBase: PUBLIC_BASE_URL,
    wsBase: PUBLIC_BASE_URL.replace(/^http/, "ws"),
    wasmUrl: `${PUBLIC_BASE_URL}/assets/sqlite3.wasm`,
    wasmResourceUri: "ui://lab/sqlite3.wasm.gz",
    declared: { connectDomains: CONNECT_DOMAINS, resourceDomains: RESOURCE_DOMAINS, domain: UI_DOMAIN },
    servedAt: Date.now(),
  };
  // Inline <script> (allowed by 'unsafe-inline', which every MCP Apps CSP has).
  const tag = `<script>window.__LAB_CONFIG__=${JSON.stringify(config).replace(/</g, "\\u003c")}</script>`;
  return htmlCache.html.replace("<!--LAB_CONFIG-->", tag);
}

let wasmGzB64: string | undefined;
function wasmResource() {
  wasmGzB64 ??= gzipSync(readFileSync(WASM_PATH), { level: 9 }).toString("base64");
  return wasmGzB64;
}

const uiMeta = () => ({
  ui: {
    csp: { connectDomains: CONNECT_DOMAINS, resourceDomains: RESOURCE_DOMAINS },
    ...(UI_DOMAIN ? { domain: UI_DOMAIN } : {}),
    permissions: { clipboardWrite: {} },
    prefersBorder: true,
  },
});

const json = (value: unknown) => JSON.stringify(value, null, 2);
const text = (t: string) => ({ type: "text" as const, text: t });

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** Server tools that code running in the view's sandbox may call. */
export const SANDBOX_ALLOWED_SERVER_TOOLS = ["todo_list", "todo_add", "todo_update", "todo_delete", "lab_get_probe_results"];

const RUN_SCRIPT_DESCRIPTION = `Run JavaScript inside this connector's MCP App view (the sandboxed iframe in the conversation): "code mode".
The code is the body of an async function. It can compose tools in one round trip instead of one tool call per step:
  await tools.todo_list({})              -> call a tool on this MCP server through the host (allowed: ${SANDBOX_ALLOWED_SERVER_TOOLS.join(", ")}); returns structuredContent
  await sql("SELECT * FROM todos WHERE done = ?", 0)  -> query the view's own SQLite database (sqlite-wasm in a Web Worker, persisted in OPFS); returns rows
  await http("${PUBLIC_BASE_URL}/api/echo?x=1")     -> fetch() from the view (CSP connect-src applies; only CORS "simple" requests, no preflight); returns {status, body}
  console.log(...)                       -> captured and returned
  return value                           -> JSON result
sandbox: "iframe-worker" (default: a Worker inside an opaque-origin iframe, so the code cannot touch the view's storage), "worker", or "iframe".
The call waits up to wait_seconds for the view to finish. If the host renders the view only after this call returns, you get a key instead: call get_script_result with it.`;

export function createMcpServer() {
  const server = new McpServer(
    { name: "mcp-app-lab", version: "0.1.0" },
    {
      instructions:
        "Todo list backed by SQLite, plus a lab that probes what MCP App views can do in this host (web workers, OPFS, WASM, nested sandboxes, CORS). " +
        "Use todo_open to show the list, lab_probe to run the capability probe, and run_script for code-mode composition inside the view.",
    },
  );

  // ---------------------------------------------------------------- resources
  for (const mode of ["todo", "probe", "script"] as ViewMode[]) {
    const uri = `ui://lab/${mode}.html`;
    registerAppResource(server, `Lab view (${mode})`, uri, { description: `MCP App view in ${mode} mode`, _meta: uiMeta() }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: appHtml(mode), _meta: uiMeta() }],
    }));
  }

  server.registerResource(
    "sqlite3.wasm (gzip)",
    "ui://lab/sqlite3.wasm.gz",
    { description: "sqlite-wasm binary, gzipped, for the view to load over resources/read instead of fetch()", mimeType: "application/gzip" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/gzip", blob: wasmResource() }] }),
  );

  // ---------------------------------------------------------------- todo tools
  const TodoShape = z.object({
    id: z.string(),
    title: z.string(),
    done: z.boolean(),
    created_at: z.number(),
    updated_at: z.number(),
    deleted: z.boolean(),
  });

  const todosResult = (todos: store.Todo[], prefix = "") => ({
    content: [text(`${prefix}${todos.length} todo(s):\n` + todos.map((t) => `- [${t.done ? "x" : " "}] ${t.title} (${t.id})`).join("\n"))],
    structuredContent: { todos },
  });

  registerAppTool(
    server,
    "todo_open",
    {
      title: "Open todo list",
      description: "Show the interactive todo list (React + SQLite in the browser, synced to this server's SQLite).",
      inputSchema: z.object({}),
      _meta: { ui: { resourceUri: "ui://lab/todo.html" } },
    },
    async () => todosResult(store.listTodos()),
  );

  registerAppTool(
    server,
    "todo_list",
    {
      title: "List todos",
      description: "List todos stored on the server.",
      inputSchema: z.object({ include_done: z.boolean().optional() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ include_done }) => todosResult(store.listTodos().filter((t) => include_done !== false || !t.done)),
  );

  registerAppTool(
    server,
    "todo_add",
    {
      title: "Add todo",
      description: "Add a todo.",
      inputSchema: z.object({ title: z.string().min(1).max(500) }),
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ title }) => {
      const t = store.addTodo(title);
      return { content: [text(`Added ${t.title} (${t.id})`)], structuredContent: { todo: t } };
    },
  );

  registerAppTool(
    server,
    "todo_update",
    {
      title: "Update todo",
      description: "Rename a todo or mark it done / not done.",
      inputSchema: z.object({ id: z.string(), title: z.string().min(1).max(500).optional(), done: z.boolean().optional() }),
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ id, ...patch }) => {
      const t = store.updateTodo(id, patch);
      if (!t) return { isError: true, content: [text(`No todo ${id}`)] };
      return { content: [text(`Updated ${t.title}`)], structuredContent: { todo: t } };
    },
  );

  registerAppTool(
    server,
    "todo_delete",
    {
      title: "Delete todo",
      description: "Delete a todo.",
      inputSchema: z.object({ id: z.string() }),
      annotations: { destructiveHint: true },
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ id }) => {
      const ok = store.deleteTodo(id);
      return ok ? { content: [text(`Deleted ${id}`)], structuredContent: { deleted: id } } : { isError: true, content: [text(`No todo ${id}`)] };
    },
  );

  registerAppTool(
    server,
    "todo_sync",
    {
      title: "Sync todos (view only)",
      description: "Last-writer-wins sync between the view's local SQLite and the server. Called by the view, not the model.",
      inputSchema: z.object({ since: z.number(), changes: z.array(TodoShape) }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ since, changes }) => {
      const r = store.sync(since, changes);
      return { content: [text(`applied ${r.applied}, returned ${r.rows.length}, cursor ${r.cursor}`)], structuredContent: r };
    },
  );

  // ---------------------------------------------------------------- probe
  registerAppTool(
    server,
    "lab_probe",
    {
      title: "Run MCP App capability probe",
      description:
        "Render the lab view and run its capability probe (workers, OPFS, WASM/SQLite, eval, nested iframes, code-mode sandbox, CORS simple vs preflighted requests, host bridge methods). " +
        "Waits up to wait_seconds for the view to report; returns the results if the host renders views while a tool call is still running.",
      inputSchema: z.object({
        wait_seconds: z.number().min(0).max(200).optional(),
        label: z.string().max(100).optional(),
      }),
      _meta: { ui: { resourceUri: "ui://lab/probe.html" } },
    },
    async ({ wait_seconds, label }) => {
      const t0 = Date.now();
      rv.markStarted("probe");
      const report = (await rv.waitFor("probe", (wait_seconds ?? 45) * 1000)) as any;
      if (!report) {
        return {
          content: [
            text(
              `The view did not report within ${wait_seconds ?? 45}s, so this host probably renders MCP App views only after the tool result arrives ` +
                `(or the view failed to load). The view still runs the probe once it renders; call lab_get_probe_results afterwards.`,
            ),
          ],
          structuredContent: { status: "timeout", rendered_during_call: false, waited_ms: Date.now() - t0 },
        };
      }
      return {
        content: [text(summarizeProbe(report, Date.now() - t0))],
        structuredContent: { status: "ok", rendered_during_call: true, waited_ms: Date.now() - t0, report },
      };
    },
  );

  registerAppTool(
    server,
    "lab_report_probe",
    {
      title: "Report probe results (view only)",
      description: "Called by the view with its probe results.",
      inputSchema: z.object({ label: z.string().optional(), report: z.record(z.string(), z.unknown()) }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ label, report }) => {
      const id = store.saveProbeReport(label, report);
      const startedAt = rv.startedAt("probe");
      const resolvedWaitingCall = rv.submit("probe", report);
      return {
        content: [text(`stored probe report #${id}`)],
        structuredContent: { id, resolvedWaitingCall, probeCallStartedAt: startedAt ?? null },
      };
    },
  );

  registerAppTool(
    server,
    "lab_get_probe_results",
    {
      title: "Get stored probe results",
      description: "Return the most recent capability probe reports that views sent to this server.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(20).optional() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ limit }) => {
      const reports = store.listProbeReports(limit ?? 1);
      if (!reports.length) return { content: [text("No probe reports yet. Call lab_probe first.")] };
      return {
        content: reports.map((r) => text(`#${r.id} at ${new Date(r.created_at).toISOString()}\n` + summarizeProbe(r.payload))),
        structuredContent: { reports },
      };
    },
  );

  registerAppTool(
    server,
    "lab_http_log",
    {
      title: "Read HTTP log (view only)",
      description: "Requests the lab HTTP API saw for a probe id prefix, including OPTIONS preflights the browser hides from the page.",
      inputSchema: z.object({ probe: z.string().min(3) }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ probe }) => {
      const entries = store.httpLogFor(probe);
      return { content: [text(`${entries.length} entries`)], structuredContent: { entries } };
    },
  );

  // ---------------------------------------------------------------- code mode
  registerAppTool(
    server,
    "run_script",
    {
      title: "Run script in view (code mode)",
      description: RUN_SCRIPT_DESCRIPTION,
      inputSchema: z.object({
        code: z.string().min(1).max(50_000),
        sandbox: z.enum(["iframe-worker", "worker", "iframe"]).optional(),
        timeout_ms: z.number().int().min(100).max(120_000).optional(),
        wait_seconds: z.number().min(0).max(200).optional(),
      }),
      _meta: { ui: { resourceUri: "ui://lab/script.html" } },
    },
    async ({ code, wait_seconds }) => {
      const key = sha256(code);
      const t0 = Date.now();
      store.saveScriptRun(key, code);
      rv.markStarted("script:" + key);
      const result = await rv.waitFor("script:" + key, (wait_seconds ?? 45) * 1000);
      if (result === undefined) {
        return {
          content: [
            text(
              `The view has not returned a result after ${Math.round((Date.now() - t0) / 1000)}s. ` +
                `If the host renders the view after this call returns, it runs the script then. Call get_script_result with key "${key}".`,
            ),
          ],
          structuredContent: { status: "pending", key },
        };
      }
      return {
        content: [text(json(result))],
        structuredContent: { status: "done", key, waited_ms: Date.now() - t0, result: result as Record<string, unknown> },
      };
    },
  );

  registerAppTool(
    server,
    "lab_submit_script_result",
    {
      title: "Submit script result (view only)",
      description: "Called by the view when a run_script execution finishes.",
      inputSchema: z.object({ key: z.string().length(64), result: z.record(z.string(), z.unknown()) }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ key, result }) => {
      store.finishScriptRun(key, result);
      const resolvedWaitingCall = rv.submit("script:" + key, result);
      return { content: [text(resolvedWaitingCall ? "delivered to waiting run_script call" : "stored")], structuredContent: { resolvedWaitingCall } };
    },
  );

  registerAppTool(
    server,
    "get_script_result",
    {
      title: "Get script result",
      description: "Fetch the result of an earlier run_script call by its key, waiting up to wait_seconds for it.",
      inputSchema: z.object({ key: z.string().length(64), wait_seconds: z.number().min(0).max(120).optional() }),
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ["model", "app"] } },
    },
    async ({ key, wait_seconds }) => {
      const run = store.getScriptRun(key);
      if (!run) return { isError: true, content: [text(`Unknown key ${key}`)] };
      let result = run.result;
      if (result === undefined) result = await rv.waitFor("script:" + key, (wait_seconds ?? 20) * 1000, { acceptExisting: true });
      if (result === undefined) return { content: [text("Still pending: the view has not run it yet.")], structuredContent: { status: "pending", key } };
      return { content: [text(json(result))], structuredContent: { status: "done", key, result } };
    },
  );

  return server;
}

function summarizeProbe(report: any, waitedMs?: number): string {
  const results: any[] = report?.results ?? [];
  const counts = results.reduce((a: Record<string, number>, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
  const lines = results.map((r) => `${icon(r.status)} [${r.group}] ${r.name}: ${String(r.detail ?? "").slice(0, 240)}`);
  return [
    `origin ${report?.env?.origin ?? "?"}${waitedMs !== undefined ? `, view reported after ${waitedMs}ms` : ""}`,
    `summary: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}`,
    ...lines,
  ].join("\n");
}

const icon = (s: string) => ({ pass: "PASS", fail: "FAIL", warn: "WARN", info: "INFO", skip: "SKIP" })[s] ?? s;

export const serverInfo = { MCP_URL, UI_DOMAIN, PUBLIC_BASE_URL, CONNECT_DOMAINS, RESOURCE_DOMAINS };
