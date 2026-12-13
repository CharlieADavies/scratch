import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page, FrameLocator } from "playwright";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CERTS = path.join(ROOT, ".certs");
export const API_ORIGIN = "https://api.lab.test:3443";
export const CONNECTOR_URL = `${API_ORIGIN}/mcp`;
export const HOST_ORIGIN = "https://claude.test:4100";

// playwright is pinned in devDependencies; install its browser with `npx playwright install chromium`.
const require = createRequire(import.meta.url);
export const { chromium } = require("playwright") as typeof import("playwright");

function waitForLine(p: ChildProcess, re: RegExp, name: string) {
  return new Promise<void>((resolve, reject) => {
    let buf = "";
    const onData = (d: Buffer) => {
      buf += d.toString();
      if (re.test(buf)) resolve();
    };
    p.stdout!.on("data", onData);
    p.stderr!.on("data", (d) => (buf += d.toString()));
    p.on("exit", (code) => reject(new Error(`${name} exited ${code}:\n${buf}`)));
    setTimeout(() => reject(new Error(`${name} did not start:\n${buf}`)), 20_000);
  });
}

export async function startServers() {
  execFileSync("bash", [path.join(ROOT, "scripts", "make-certs.sh"), CERTS]);
  const dataDir = mkdtempSync(path.join(tmpdir(), "mcp-app-lab-"));
  const tls = { TLS_CERT: path.join(CERTS, "leaf.pem"), TLS_KEY: path.join(CERTS, "leaf-key.pem") };
  const tsx = path.join(ROOT, "node_modules", ".bin", "tsx");
  const server = spawn(tsx, ["server/index.ts"], {
    cwd: ROOT,
    env: { ...process.env, ...tls, PORT: "3443", PUBLIC_BASE_URL: API_ORIGIN, DB_PATH: path.join(dataDir, "lab.sqlite"), NODE_NO_WARNINGS: "1" },
  });
  const host = spawn(tsx, ["host/server.ts"], {
    cwd: ROOT,
    env: {
      ...process.env,
      ...tls,
      HOST_PORT: "4100",
      SANDBOX_PORT: "4101",
      HOST_ORIGIN,
      MCP_UPSTREAM: "https://127.0.0.1:3443/mcp",
      CONNECTOR_URL,
      NODE_EXTRA_CA_CERTS: path.join(CERTS, "ca.pem"),
    },
  });
  await Promise.all([waitForLine(server, /server on :3443/, "server"), waitForLine(host, /emulated host/, "host")]);
  return {
    dataDir,
    stop() {
      server.kill();
      host.kill();
    },
  };
}

export async function launch(): Promise<Browser> {
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  return chromium.launch({
    args: ["--host-resolver-rules=MAP *.test 127.0.0.1", "--ignore-certificate-errors"],
    // Keep any configured outbound proxy, but talk to the local *.test hosts directly.
    ...(proxy ? { proxy: { server: proxy, bypass: "*.test,localhost,127.0.0.1" } } : {}),
  });
}

export async function newContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
}

export async function openHost(ctx: BrowserContext, q: Record<string, string>): Promise<Page> {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("[host pageerror]", e.message));
  await page.goto(`${HOST_ORIGIN}/?${new URLSearchParams(q)}`);
  await page.waitForFunction(() => (window as any).lab?.ready === true, null, { timeout: 20_000 });
  return page;
}

/** The view iframe inside the sandbox proxy iframe of a given host view id. */
export function viewFrame(page: Page, viewId: string): FrameLocator {
  return page.frameLocator(`iframe[data-view="${viewId}"]`).frameLocator("iframe");
}

export const callTool = (page: Page, name: string, args: Record<string, unknown> = {}) =>
  page.evaluate(([n, a]) => (window as any).lab.callTool(n, a), [name, args] as const) as Promise<{
    result: any;
    ms: number;
    view?: string;
    origin?: string;
  }>;
