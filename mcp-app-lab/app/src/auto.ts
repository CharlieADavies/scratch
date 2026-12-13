/**
 * What the view does on its own, depending on which tool rendered it:
 *   probe  -> run every probe, report to the server (lab_report_probe)
 *   script -> run the code from tool-input, submit it (lab_submit_script_result)
 * Also registers the tools the view itself offers to the host/model ("app tools").
 */
import { app, callTool, defineViewTool, hostSupports, sha256Hex, state, waitForEvent, mark } from "./bridge";
import { config } from "./config";
import { buildReport, runProbes, type ProbeResult } from "./probes";
import { runScript, type RunResult, type SandboxKind } from "./sandbox/runner";
import { viewCapabilities } from "./sandbox/caps";
import { getDb } from "./db/client";
import { createStore } from "./store";

export const probeStore = createStore<{
  running: boolean;
  results: ProbeResult[];
  reported?: { id: number; resolvedWaitingCall: boolean } | { error: string };
}>({ running: false, results: [] });

export const scriptStore = createStore<{
  code: string;
  sandbox: SandboxKind;
  running: boolean;
  result?: RunResult;
  submitted?: { resolvedWaitingCall: boolean } | { error: string };
  source?: "tool-input" | "manual" | "view-tool";
}>({
  code: `// Code mode: compose tools in one round trip.
const { todos } = await tools.todo_list({});
const open = todos.filter((t) => !t.done);
console.log("open todos:", open.length);
const local = await sql("SELECT count(*) AS n FROM todos");
return { server: todos.length, open: open.length, local: local[0].n };`,
  sandbox: "iframe-worker",
  running: false,
});

export async function runAllProbes(label?: string, report = true) {
  if (probeStore.get().running) return;
  probeStore.set({ running: true, results: [] });
  const results = await runProbes((r) => probeStore.set((s) => ({ ...s, results: [...s.results, r] })));
  probeStore.set((s) => ({ ...s, running: false }));
  if (!report) return results;
  try {
    const r = await callTool("lab_report_probe", { label, report: buildReport(results, label) });
    probeStore.set((s) => ({ ...s, reported: r }));
    mark("probe-reported", r);
  } catch (e: any) {
    probeStore.set((s) => ({ ...s, reported: { error: String(e?.message ?? e) } }));
  }
  return results;
}

export async function runCode(code: string, sandbox: SandboxKind, timeoutMs?: number, source: "tool-input" | "manual" | "view-tool" = "manual") {
  scriptStore.set((s) => ({ ...s, code, sandbox, running: true, result: undefined, submitted: undefined, source }));
  const result = await runScript(code, viewCapabilities(), { sandbox, timeoutMs });
  scriptStore.set((s) => ({ ...s, running: false, result }));
  return result;
}

async function autoRun() {
  if (!state.connected && !state.connectError) await waitForEvent("connected", 10_000);
  if (!state.connected) return;
  if (config.mode === "probe") {
    if (!state.toolInput) await waitForEvent("toolinput", 1500);
    await runAllProbes(String(state.toolInput?.label ?? "") || undefined);
  } else if (config.mode === "script") {
    if (!state.toolInput) await waitForEvent("toolinput", 60_000);
    const input = state.toolInput as { code?: string; sandbox?: SandboxKind; timeout_ms?: number } | undefined;
    if (!input?.code) return;
    const result = await runCode(input.code, input.sandbox ?? "iframe-worker", input.timeout_ms, "tool-input");
    try {
      const key = await sha256Hex(input.code);
      const r = await callTool("lab_submit_script_result", { key, result: result as unknown as Record<string, unknown> });
      scriptStore.set((s) => ({ ...s, submitted: r }));
      mark("script-submitted", r);
    } catch (e: any) {
      scriptStore.set((s) => ({ ...s, submitted: { error: String(e?.message ?? e) } }));
    }
    // If the host rendered us only after the tool returned, the model got "pending". Let it see the result next turn.
    if (!(scriptStore.get().submitted as any)?.resolvedWaitingCall && hostSupports("updateModelContext")) {
      await app
        .updateModelContext({ content: [{ type: "text", text: `run_script result: ${JSON.stringify(result).slice(0, 4000)}` }] })
        .catch(() => undefined);
    }
  }
}

// ------------------------------------------------------------------ app tools
defineViewTool(
  {
    name: "view_run_script",
    title: "Run JavaScript in the open view",
    description:
      "Run JavaScript in the already-open lab view's sandbox (code mode) and return its result directly. Same API as run_script: tools.<name>(args), sql(query, ...params), http(url, init), console.log, return value.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Body of an async function" },
        sandbox: { type: "string", enum: ["iframe-worker", "worker", "iframe"] },
        timeout_ms: { type: "number" },
      },
      required: ["code"],
    },
  },
  async (args) => {
    const r = await runCode(String(args.code), args.sandbox ?? "iframe-worker", args.timeout_ms, "view-tool");
    return { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: r as any, isError: !r.ok };
  },
);

defineViewTool(
  {
    name: "view_sql",
    title: "Query the view's local SQLite",
    description: "Run SQL against the view's own SQLite database (sqlite-wasm, persisted in the view origin's OPFS).",
    inputSchema: { type: "object", properties: { sql: { type: "string" }, params: { type: "array" } }, required: ["sql"] },
  },
  async (args) => {
    const rows = await (await getDb()).query(String(args.sql), ...((args.params as unknown[]) ?? []));
    return { content: [{ type: "text", text: JSON.stringify(rows).slice(0, 90_000) }], structuredContent: { rows } };
  },
);

defineViewTool(
  {
    name: "view_db_info",
    title: "Describe the view's SQLite database",
    description: "Which VFS the view's SQLite uses, whether it is persistent, and whether this view owns it or shares another view's.",
    inputSchema: { type: "object", properties: {} },
  },
  async () => {
    const info = (await getDb()).info;
    return { content: [{ type: "text", text: JSON.stringify(info) }], structuredContent: info as any };
  },
);

defineViewTool(
  {
    name: "view_probe",
    title: "Run the capability probe in the open view",
    description: "Run the lab's capability probes in this view and return the results.",
    inputSchema: { type: "object", properties: { groups: { type: "array", items: { type: "string" } } } },
  },
  async (args) => {
    const groups = args.groups as string[] | undefined;
    const results = (await runProbes(undefined, groups?.length ? (p) => groups.includes(p.group) : undefined)) ?? [];
    const text = results.map((r) => `${r.status.toUpperCase()} [${r.group}] ${r.name}: ${r.detail}`).join("\n");
    return { content: [{ type: "text", text }], structuredContent: { results: results.map(({ data, ...r }) => r) } };
  },
);

void autoRun();
