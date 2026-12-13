/**
 * Runs the lab against the emulated host in Chromium and writes
 * results/matrix.json + results/RESULTS.md.
 *
 *   npm test            (builds first)
 *   npx tsx tests/run-matrix.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";
import { ROOT, startServers, launch, newContext, openHost, viewFrame, callTool } from "./env.js";

type Check = { scenario: string; name: string; ok: boolean; evidence: string };
const checks: Check[] = [];
const OUT = path.join(ROOT, "results");
mkdirSync(OUT, { recursive: true });

function check(scenario: string, name: string, ok: boolean, evidence: unknown) {
  const ev = typeof evidence === "string" ? evidence : JSON.stringify(evidence);
  checks.push({ scenario, name, ok, evidence: ev.slice(0, 400) });
  console.log(`${ok ? "  ok  " : "  FAIL"} [${scenario}] ${name} — ${ev.slice(0, 160)}`);
}

async function step(scenario: string, name: string, fn: () => Promise<{ ok: boolean; evidence: unknown }>) {
  try {
    const r = await fn();
    check(scenario, name, r.ok, r.evidence);
  } catch (e: any) {
    check(scenario, name, false, `threw: ${e?.message ?? e}`);
  }
}

const raw = (page: Page, name: string, args: Record<string, unknown> = {}) =>
  page.evaluate(([n, a]) => (window as any).lab.rawCallTool(n, a), [name, args] as const) as Promise<any>;
const viewTool = (page: Page, view: string, name: string, args: Record<string, unknown>) =>
  page.evaluate(([v, n, a]) => (window as any).lab.callViewTool(v, n, a), [view, name, args] as const) as Promise<any>;

// ------------------------------------------------------------------ scenarios
const PROFILES = ["claude", "spec", "opaque", "open"] as const;
const probeResults: Record<string, any[]> = {};

async function probeMatrix(ctx: BrowserContext) {
  for (const profile of PROFILES) {
    const page = await openHost(ctx, { profile, conv: `probe-${profile}` });
    const r = await callTool(page, "lab_probe", { wait_seconds: 90, label: `matrix-${profile}` });
    const sc = r.result.structuredContent;
    probeResults[profile] = sc?.report?.results ?? [];
    check("probe", `${profile}: lab_probe returned the view's report as its tool result`, sc?.status === "ok", { status: sc?.status, ms: r.ms, n: probeResults[profile].length });
    if (profile === "claude") {
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, "probe-claude.png"), fullPage: true });
    }
    await page.close();
  }
}

async function renderAfterResult(ctx: BrowserContext) {
  const S = "render-after-result";
  const page = await openHost(ctx, { profile: "claude", timing: "after", conv: "after" });
  await step(S, "lab_probe times out when the host renders the view only after the call returns", async () => {
    const r = await callTool(page, "lab_probe", { wait_seconds: 3, label: "after" });
    return { ok: r.result.structuredContent?.status === "timeout", evidence: r.result.structuredContent };
  });
  await step(S, "...the view still runs and stores its report; lab_get_probe_results returns it", async () => {
    await page.waitForFunction(() => (window as any).lab.log.some((l: any) => l.kind === "view tools/call" && l.data === "lab_report_probe"), null, { timeout: 60_000 });
    const r = await raw(page, "lab_get_probe_results", { limit: 1 });
    const label = r.structuredContent?.reports?.[0]?.label;
    return { ok: label === "after", evidence: { label, results: r.structuredContent?.reports?.[0]?.payload?.results?.length } };
  });
  const code = "const { todos } = await tools.todo_list({}); return { n: todos.length, at: 'after' };";
  let key = "";
  await step(S, "run_script returns pending + key", async () => {
    const r = await callTool(page, "run_script", { code, wait_seconds: 2 });
    key = r.result.structuredContent?.key;
    return { ok: r.result.structuredContent?.status === "pending" && key?.length === 64, evidence: r.result.structuredContent };
  });
  await step(S, "with no call waiting, the view pushes its result with ui/update-model-context", async () => {
    const has = () =>
      page.evaluate(() => (window as any).lab.views().some((v: any) => JSON.stringify(v.modelContext ?? "").includes("run_script result")));
    for (let i = 0; i < 25 && !(await has()); i++) await page.waitForTimeout(200);
    const views = await page.evaluate(() => (window as any).lab.views());
    const mc = views.map((v: any) => v.modelContext).find((m: any) => JSON.stringify(m ?? "").includes("run_script result"));
    return { ok: !!mc, evidence: mc ?? views.map((v: any) => v.modelContext) };
  });
  await step(S, "get_script_result(key) returns the view's result", async () => {
    const r = await raw(page, "get_script_result", { key, wait_seconds: 30 });
    return { ok: r.structuredContent?.status === "done" && r.structuredContent?.result?.value?.at === "after", evidence: r.structuredContent };
  });
  await page.close();
}

async function todoFlow(ctx: BrowserContext) {
  const S = "todo";
  const page = await openHost(ctx, { profile: "claude", conv: "todo-A" });
  const r = await callTool(page, "todo_open", {});
  const v = viewFrame(page, r.view!);
  const add = async (title: string) => {
    await v.getByTestId("new-todo").fill(title);
    await v.getByTestId("new-todo").press("Enter");
    await v.getByText(title).waitFor();
  };
  const serverTitles = async () => ((await raw(page, "todo_list", { include_done: true })).structuredContent.todos as any[]).map((t) => `${t.title}${t.done ? " ✓" : ""}`);

  await step(S, "SQLite opens in the view's worker on OPFS (opfs-sahpool)", async () => {
    const info = await v.getByTestId("db-info").textContent({ timeout: 20_000 });
    return { ok: /vfs opfs-sahpool/.test(info ?? ""), evidence: info };
  });
  await step(S, "add via UI → synced over MCP tools/call (todo_sync)", async () => {
    await add("Buy milk");
    await v.getByTestId("sync").click();
    await page.waitForTimeout(500);
    const titles = await serverTitles();
    return { ok: titles.includes("Buy milk"), evidence: { server: titles, status: await v.getByTestId("sync-status").textContent() } };
  });
  await step(S, "add via UI → synced with HTTP GET (whole payload in the query string, no preflight)", async () => {
    await v.getByTestId("transport").selectOption("http-get");
    await add("Walk the dog");
    await v.getByTestId("sync").click();
    await page.waitForTimeout(500);
    return { ok: (await serverTitles()).includes("Walk the dog"), evidence: { status: await v.getByTestId("sync-status").textContent() } };
  });
  await step(S, "toggle done → synced with HTTP POST text/plain", async () => {
    await v.getByTestId("transport").selectOption("http-post");
    // Controlled checkbox: React re-renders it after the async SQLite write, so click and wait.
    await v.locator("li", { hasText: "Buy milk" }).locator("input[type=checkbox]").click();
    await v.locator("li.done", { hasText: "Buy milk" }).waitFor();
    await v.getByTestId("sync").click();
    await page.waitForTimeout(500);
    const titles = await serverTitles();
    return { ok: titles.includes("Buy milk ✓"), evidence: { server: titles, status: await v.getByTestId("sync-status").textContent() } };
  });
  await step(S, "the HTTP sync traffic never triggered an OPTIONS preflight", async () => {
    const log = (await raw(page, "lab_http_log", { probe: "sync" })).structuredContent.entries as any[];
    const methods = log.map((e) => e.method);
    return { ok: methods.length > 0 && !methods.includes("OPTIONS"), evidence: methods };
  });
  await step(S, "model adds a todo (todo_add) → appears in the view after sync", async () => {
    await callTool(page, "todo_add", { title: "Added by the model" });
    await v.getByTestId("transport").selectOption("mcp");
    await v.getByTestId("sync").click();
    await v.getByText("Added by the model").waitFor({ timeout: 5000 });
    return { ok: true, evidence: "visible in view" };
  });
  await step(S, "complex GET sync splits large batches to stay under URL limits", async () => {
    // 60 offline edits ≈ 16 KB as base64url JSON → several GETs of ≤ 6 KB each, none preflighted.
    await v.getByTestId("transport").selectOption("http-get");
    await page.waitForTimeout(300);
    const syncLog = async () => (await raw(page, "lab_http_log", { probe: "sync" })).structuredContent.entries as any[];
    const before = (await syncLog()).length;
    await viewTool(page, r.view!, "view_sql", {
      sql: `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60)
            INSERT INTO todos (id, title, done, created_at, updated_at, deleted, dirty)
            SELECT 'bulk-' || i, 'Bulk item ' || i || ' with a longish title to make the payload bigger', 0, ${Date.now()}, ${Date.now()}, 0, 1 FROM n`,
    });
    await v.getByTestId("sync").click();
    let n = 0;
    for (let i = 0; i < 20 && n < 60; i++) {
      await page.waitForTimeout(250);
      n = (await serverTitles()).filter((t) => t.startsWith("Bulk item")).length;
    }
    const fresh = (await syncLog()).slice(before);
    const gets = fresh.filter((e) => e.method === "GET");
    return {
      ok: n === 60 && gets.length >= 2 && !fresh.some((e) => e.method === "OPTIONS") && Math.max(...gets.map((e) => e.url_length)) < 6200,
      evidence: { serverBulk: n, requests: fresh.map((e) => `${e.method} ${e.url_length}B`) },
    };
  });
  await step(S, "view tools (app tools): host lists the view's tools", async () => {
    const t = await page.evaluate((id) => (window as any).lab.listViewTools(id), r.view!);
    const names = t.tools.map((x: any) => x.name);
    return { ok: names.includes("view_run_script") && names.includes("view_sql"), evidence: names };
  });
  await step(S, "view tools: view_run_script returns code-mode output directly to the caller", async () => {
    const out = await viewTool(page, r.view!, "view_run_script", { code: "const r = await sql('SELECT count(*) AS n FROM todos'); return { local: r[0].n, answer: 6 * 7 };" });
    return { ok: out.structuredContent?.value?.answer === 42, evidence: out.structuredContent?.value };
  });
  await step(S, "write a local-only marker into the view's SQLite (OPFS)", async () => {
    await viewTool(page, r.view!, "view_sql", { sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('marker', 'written in conversation A')" });
    return { ok: true, evidence: "ok" };
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "todo-claude.png"), fullPage: true });
  await page.close();

  // A new conversation with the same connector: ui.domain pins the sandbox origin.
  const pageB = await openHost(ctx, { profile: "claude", conv: "todo-B" });
  const rb = await callTool(pageB, "todo_open", {});
  await step("persistence", "new conversation, ui.domain honoured → same origin → OPFS SQLite still has the marker", async () => {
    const out = await viewTool(pageB, rb.view!, "view_sql", { sql: "SELECT value FROM meta WHERE key IN ('marker', 'opens') ORDER BY key" });
    const rows = out.structuredContent?.rows ?? [];
    return { ok: rows.some((x: any) => x.value === "written in conversation A"), evidence: { origin: rb.origin, rows } };
  });
  await pageB.close();

  const pageC = await openHost(ctx, { profile: "claude", conv: "todo-C", domain: "ignore" });
  const rc = await callTool(pageC, "todo_open", {});
  await step("persistence", "new conversation without a stable ui.domain → different origin → OPFS starts empty (server sync refills todos)", async () => {
    const out = await viewTool(pageC, rc.view!, "view_sql", { sql: "SELECT value FROM meta WHERE key = 'marker'" });
    const rows = out.structuredContent?.rows ?? [];
    await viewFrame(pageC, rc.view!).getByText("Walk the dog").waitFor({ timeout: 10_000 });
    return { ok: rows.length === 0, evidence: { origin: rc.origin, markerRows: rows, todosBackFromServer: true } };
  });
  await pageC.close();
}

async function multiView(ctx: BrowserContext) {
  const S = "multi-view";
  const page = await openHost(ctx, { profile: "claude", conv: "multi" });
  const a = await callTool(page, "todo_open", {});
  await viewFrame(page, a.view!).getByTestId("db-info").waitFor({ timeout: 20_000 });
  const b = await callTool(page, "todo_open", {});
  const info = async (view: string) => (await viewTool(page, view, "view_db_info", {})).structuredContent;
  await step(S, "two live views of one origin: first owns the OPFS database, second is a follower", async () => {
    const [ia, ib] = [await info(a.view!), await info(b.view!)];
    return { ok: ia.role === "owner" && ib.role === "follower" && ib.vfs === "opfs-sahpool", evidence: { a: [ia.role, ia.vfs], b: [ib.role, ib.vfs, ib.ownerView] } };
  });
  await step(S, "a write through the follower view lands in the owner's database", async () => {
    await viewTool(page, b.view!, "view_sql", { sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('from-b', 'hello from view B')" });
    const rows = (await viewTool(page, a.view!, "view_sql", { sql: "SELECT value FROM meta WHERE key = 'from-b'" })).structuredContent.rows;
    return { ok: rows[0]?.value === "hello from view B", evidence: rows };
  });
  await step(S, "remove the owner view → the follower takes over the OPFS database (Web Locks hand-off)", async () => {
    await page.evaluate((id) => (window as any).lab.removeView(id), a.view!);
    await page.waitForTimeout(1500);
    const rows = (await viewTool(page, b.view!, "view_sql", { sql: "SELECT value FROM meta WHERE key = 'from-b'" })).structuredContent.rows;
    const ib = await info(b.view!);
    return { ok: ib.role === "owner" && ib.vfs === "opfs-sahpool" && rows[0]?.value === "hello from view B", evidence: { role: ib.role, vfs: ib.vfs, attempts: ib.attempts, rows } };
  });
  await page.close();
}

async function codeMode(ctx: BrowserContext) {
  const S = "code-mode";
  const page = await openHost(ctx, { profile: "claude", conv: "code" });
  const code = `
const { todos } = await tools.todo_list({});
const { todo } = await tools.todo_add({ title: "Created by code mode" });
await tools.todo_update({ id: todo.id, done: true });
const after = await tools.todo_list({ include_done: true });
const local = await sql("SELECT count(*) AS n FROM todos");
const echo = await http(${JSON.stringify("https://api.lab.test:3443/api/echo?probe=code-mode")});
console.log("composed", 5, "calls");
return { before: todos.length, after: after.todos.length, localRows: local[0].n, seenOrigin: echo.body.seen.origin };`;
  for (const sandbox of ["iframe-worker", "worker", "iframe"]) {
    await step(S, `run_script (${sandbox}) returns the composed result as the tool result`, async () => {
      const r = await callTool(page, "run_script", { code: code + `\n// ${sandbox}`, sandbox, wait_seconds: 60 });
      const sc = r.result.structuredContent;
      return { ok: sc?.status === "done" && sc.result?.ok && sc.result.value.after === sc.result.value.before + 1, evidence: { ms: r.ms, value: sc?.result?.value, calls: sc?.result?.calls?.length } };
    });
  }
  await step(S, "a runaway script is cut off and reported, the call still returns", async () => {
    const r = await callTool(page, "run_script", { code: "while (true) {}", timeout_ms: 1000, wait_seconds: 30 });
    const sc = r.result.structuredContent;
    return { ok: sc?.status === "done" && sc.result?.timedOut === true, evidence: { ms: r.ms, error: sc?.result?.error } };
  });
  await step(S, "sandboxed code cannot call app-only tools", async () => {
    const r = await callTool(page, "run_script", { code: "return await tools.lab_report_probe({ report: {} });", wait_seconds: 30 });
    const sc = r.result.structuredContent;
    return { ok: sc?.status === "done" && sc.result?.ok === false && /not available/.test(sc.result.error), evidence: sc?.result?.error };
  });
  await page.close();

  const strict = await openHost(ctx, { profile: "spec", conv: "code-strict" });
  await step(S, "strict spec CSP: default iframe-worker sandbox fails (blob: workers blocked)", async () => {
    const r = await callTool(strict, "run_script", { code: "return 1 // strict-default", wait_seconds: 30 });
    const sc = r.result.structuredContent;
    return { ok: sc?.status === "done" && sc.result?.ok === false, evidence: sc?.result?.error };
  });
  await step(S, "strict spec CSP: the opaque-iframe sandbox still works (inline script, no eval, no worker)", async () => {
    const r = await callTool(strict, "run_script", { code: "const { todos } = await tools.todo_list({}); return { n: todos.length } // strict-iframe", sandbox: "iframe", wait_seconds: 30 });
    const sc = r.result.structuredContent;
    return { ok: sc?.status === "done" && sc.result?.ok === true, evidence: sc?.result?.value ?? sc?.result?.error };
  });
  await strict.close();
}

// ------------------------------------------------------------------ report
function writeReport(chromiumVersion: string) {
  const ids = [...new Set(PROFILES.flatMap((p) => (probeResults[p] ?? []).map((r) => r.id)))];
  const byId = (p: string, id: string) => (probeResults[p] ?? []).find((r) => r.id === id);
  const cell = (r: any) => (r ? { pass: "✅ pass", fail: "❌ fail", warn: "⚠️ warn", info: "ℹ️ info", skip: "– skip" }[r.status as string] ?? r.status : "—");
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

  const lines: string[] = [];
  lines.push("# mcp-app-lab results (emulated host)");
  lines.push("");
  lines.push(`Generated ${new Date().toISOString()} by \`npm test\` in Chromium ${chromiumVersion} (headless).`);
  lines.push("");
  lines.push("This is the lab's emulated host, not claude.ai itself. The `claude` profile reproduces the CSP and sandbox that users have captured inside claude.ai views; see README.md for what that rests on and what only a real claude.ai run can confirm.");
  lines.push("");
  lines.push("## End-to-end scenarios (claude profile unless stated)");
  lines.push("");
  lines.push("| | scenario | check | evidence |");
  lines.push("|---|---|---|---|");
  for (const c of checks) lines.push(`| ${c.ok ? "✅" : "❌"} | ${c.scenario} | ${esc(c.name)} | ${esc(c.evidence).slice(0, 220)} |`);
  lines.push("");
  lines.push("## Capability probe by host profile");
  lines.push("");
  lines.push("Profiles: **claude** = claude.ai's observed CSP + `allow-scripts allow-same-origin`; **spec** = the MCP Apps spec's default CSP plus declared domains; **opaque** = claude's CSP but no `allow-same-origin`; **open** = no CSP (the browser's own limits).");
  lines.push("");
  lines.push(`| probe | ${PROFILES.join(" | ")} |`);
  lines.push(`|---|${PROFILES.map(() => "---").join("|")}|`);
  for (const id of ids) {
    const name = (byId("claude", id) ?? byId("open", id))?.name ?? id;
    lines.push(`| ${esc(name)} | ${PROFILES.map((p) => cell(byId(p, id))).join(" | ")} |`);
  }
  for (const p of ["claude", "spec"] as const) {
    lines.push("");
    lines.push(`## Probe details: ${p} profile`);
    lines.push("");
    lines.push("| status | probe | detail |");
    lines.push("|---|---|---|");
    for (const r of probeResults[p] ?? []) lines.push(`| ${cell(r)} | ${esc(r.name)} | ${esc(String(r.detail)).slice(0, 400)} |`);
  }
  writeFileSync(path.join(OUT, "RESULTS.md"), lines.join("\n") + "\n");
  writeFileSync(path.join(OUT, "matrix.json"), JSON.stringify({ chromiumVersion, generatedAt: new Date().toISOString(), checks, probeResults }, null, 2));
}

// ------------------------------------------------------------------ main
const srv = await startServers();
const browser = await launch();
let failed = 0;
try {
  const ctx = await newContext(browser);
  console.log("probe matrix");
  await probeMatrix(ctx);
  console.log("render after result");
  await renderAfterResult(ctx);
  console.log("todo flow");
  await todoFlow(ctx);
  console.log("multi view");
  await multiView(ctx);
  console.log("code mode");
  await codeMode(ctx);
  writeReport(browser.version());
  failed = checks.filter((c) => !c.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} checks passed; wrote results/RESULTS.md`);
} finally {
  await browser.close();
  srv.stop();
}
process.exit(failed ? 1 : 0);
