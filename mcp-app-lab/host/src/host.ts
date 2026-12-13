/**
 * The emulated host page: an MCP client (through the host server's /mcp proxy,
 * the way claude.ai's backend talks to connectors) plus an AppBridge per view.
 *
 * Query params:
 *   profile = claude | spec | opaque | open   (CSP + sandbox flags, see host/profiles.ts)
 *   timing  = during | after   render the view while the tool call runs, or only after it returns
 *   domain  = honor | ignore   use _meta.ui.domain for the sandbox origin, or a per-conversation one
 *   conv    = <id>             conversation id (per-conversation sandbox origins derive from it)
 *
 * window.lab exposes callTool / callViewTool / listViewTools / log for tests.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { AppBridge, PostMessageTransport, buildAllowAttribute, getToolUiResourceUri, isToolVisibilityAppOnly } from "@modelcontextprotocol/ext-apps/app-bridge";

const params = new URLSearchParams(location.search);
const profileName = params.get("profile") ?? "claude";
const timing = (params.get("timing") ?? "during") as "during" | "after";
const domainMode = (params.get("domain") ?? "honor") as "honor" | "ignore";
const conv = params.get("conv") ?? Math.random().toString(36).slice(2, 10);

const $ = (id: string) => document.getElementById(id)!;
const log: { t: number; kind: string; view?: string; data?: unknown }[] = [];
function record(kind: string, data?: unknown, view?: string) {
  log.push({ t: Date.now(), kind, view, data });
  $("log").textContent = log
    .slice(-200)
    .map((l) => `${new Date(l.t).toISOString().slice(11, 23)} ${l.view ? `[${l.view}] ` : ""}${l.kind} ${l.data === undefined ? "" : JSON.stringify(l.data).slice(0, 300)}`)
    .join("\n");
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface View {
  id: string;
  bridge: AppBridge;
  iframe: HTMLIFrameElement;
  origin: string;
  initialized: Promise<void>;
  modelContext?: unknown;
  messages: unknown[];
}

const views = new Map<string, View>();
let viewSeq = 0;

const cfg = await (await fetch("/config.json")).json();
const profile = cfg.profiles[profileName] ?? cfg.profiles.claude;
$("meta").textContent = `profile=${profile.name} (${profile.description}) · timing=${timing} · domain=${domainMode} · conv=${conv}`;

const client = new Client(
  { name: "lab-emulated-host", version: "0.1.0" },
  { capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } } as any },
);
await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", location.href)));
const { tools } = await client.listTools();
const modelTools = tools.filter((t) => !isToolVisibilityAppOnly(t));
record("connected", { tools: tools.map((t) => t.name) });

for (const t of modelTools) {
  const b = document.createElement("button");
  b.textContent = t.name;
  b.onclick = () => {
    const raw = prompt(`arguments for ${t.name} (JSON)`, "{}");
    if (raw != null) void callTool(t.name, JSON.parse(raw));
  };
  $("tools").appendChild(b);
}

async function createView(tool: (typeof tools)[number], container: HTMLElement): Promise<View> {
  const id = `v${++viewSeq}`;
  const uri = getToolUiResourceUri(tool)!;
  const res = await client.readResource({ uri });
  const content: any = res.contents[0];
  const ui = content._meta?.ui ?? (res as any)._meta?.ui ?? {};

  // Sandbox origin: claude.ai pins it to ui.domain when ui.domain == sha256(connector URL)[:32] + ".claudemcpcontent.com".
  let sub: string;
  if (domainMode === "honor" && ui.domain) {
    const expected = (await sha256(cfg.connectorUrl)).slice(0, 32) + ".claudemcpcontent.com";
    if (ui.domain !== expected) throw new Error(`ui.domain mismatch: got ${ui.domain}, expected ${expected}`);
    sub = ui.domain.split(".")[0];
  } else {
    sub = "c" + (await sha256(conv + cfg.connectorUrl)).slice(0, 31);
  }
  const origin = `${cfg.scheme}://${sub}.${cfg.sandboxSuffix}:${cfg.sandboxPort}`;
  const csp = ui.csp ?? {};
  const q = new URLSearchParams({ profile: profile.name, "connect-src": (csp.connectDomains ?? []).join(","), "resource-src": (csp.resourceDomains ?? []).join(",") });

  const iframe = document.createElement("iframe");
  iframe.className = "view";
  iframe.dataset.view = id;
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  const allow = buildAllowAttribute(ui.permissions);
  if (allow) iframe.setAttribute("allow", allow);
  container.appendChild(iframe);

  const httpsOnly = (xs: string[] = []) => xs.filter((x) => /^(https|wss):/.test(x));
  const granted =
    profile.name === "claude" || profile.name === "opaque"
      ? { connectDomains: httpsOnly(csp.connectDomains), resourceDomains: httpsOnly(csp.resourceDomains) } // frameDomains dropped, as on claude.ai
      : csp;

  const bridge = new AppBridge(
    client,
    { name: "lab-emulated-host", version: "0.1.0" },
    {
      openLinks: {},
      serverTools: {},
      serverResources: {},
      logging: {},
      updateModelContext: { text: {} },
      message: { text: {} },
      downloadFile: {},
      sandbox: { csp: granted, permissions: ui.permissions },
    },
    {
      hostContext: {
        theme: "light",
        platform: "web",
        displayMode: "inline",
        availableDisplayModes: ["inline", "fullscreen"],
        locale: "en-US",
        toolInfo: { tool },
      },
    },
  );
  const view: View = { id, bridge, iframe, origin, initialized: undefined as any, messages: [] };
  view.initialized = new Promise<void>((resolve) => {
    bridge.oninitialized = () => {
      record("view-initialized", { app: bridge.getAppVersion()?.name, caps: bridge.getAppCapabilities() }, id);
      resolve();
    };
  });
  bridge.onsandboxready = () => {
    record("sandbox-ready", { origin }, id);
    void bridge.sendSandboxResourceReady({ html: content.text, csp, permissions: ui.permissions, sandbox: profile.innerSandbox, allow } as any);
  };
  bridge.onsizechange = ({ height }) => {
    if (height) iframe.style.height = `${Math.min(Math.max(height, 80), 1400)}px`;
  };
  bridge.onmessage = async (p) => {
    view.messages.push(p);
    record("ui/message", p, id);
    return {};
  };
  bridge.onupdatemodelcontext = async (p) => {
    view.modelContext = p;
    record("ui/update-model-context", p, id);
    return {};
  };
  bridge.onopenlink = async (p) => {
    record("ui/open-link", p, id);
    return {};
  };
  bridge.ondownloadfile = async (p) => {
    record("ui/download-file", { count: (p as any).contents?.length }, id);
    return {};
  };
  bridge.onrequestdisplaymode = async (p) => {
    record("ui/request-display-mode", p, id);
    return { mode: p.mode === "fullscreen" ? "fullscreen" : "inline" };
  };
  bridge.onloggingmessage = (p) => record("log", p, id);

  await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
  // Spec: hosts MUST reject view tools/call for tools whose visibility lacks "app".
  bridge.oncalltool = async (p) => {
    const def = tools.find((t) => t.name === p.name);
    const vis: string[] | undefined = (def?._meta as any)?.ui?.visibility;
    if (!def || (vis && !vis.includes("app"))) {
      record("view tools/call REJECTED", p.name, id);
      return { isError: true, content: [{ type: "text", text: `tool ${p.name} is not callable by apps` }] };
    }
    record("view tools/call", p.name, id);
    return (await client.callTool(p)) as any;
  };
  iframe.src = `${origin}/sandbox?${q}`;
  views.set(id, view);
  return view;
}

/** Simulates the model calling a tool, rendering its view if it has one. */
async function callTool(name: string, args: Record<string, unknown> = {}) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  const turn = document.createElement("div");
  turn.className = "turn";
  turn.innerHTML = `<h3></h3><pre class="meta"></pre>`;
  turn.querySelector("h3")!.textContent = `model → ${name}(${JSON.stringify(args).slice(0, 200)})`;
  $("conversation").appendChild(turn);
  record("tools/call", { name, timing }, undefined);

  const hasUi = !!getToolUiResourceUri(tool);
  const t0 = Date.now();
  let view: View | undefined;
  const callPromise = client.callTool({ name, arguments: args }, { timeout: 240_000 } as any);

  if (hasUi && timing === "during") {
    view = await createView(tool, turn);
    await view.initialized;
    await view.bridge.sendToolInput({ arguments: args });
  }
  const result: any = await callPromise;
  const ms = Date.now() - t0;
  turn.querySelector("pre")!.textContent = `result (${ms}ms): ${JSON.stringify(result.structuredContent ?? result.content).slice(0, 800)}`;
  record("tool-result", { name, ms, isError: result.isError ?? false });

  if (hasUi && timing === "after") {
    view = await createView(tool, turn);
    await view.initialized;
    await view.bridge.sendToolInput({ arguments: args });
  }
  if (view) await view.bridge.sendToolResult(result);
  return { result, ms, view: view?.id, origin: view?.origin };
}

async function listViewTools(viewId: string) {
  const v = views.get(viewId)!;
  return v.bridge.listTools({});
}

/** Tear a view down and remove its iframe (like scrolling a view out of a virtualised transcript). */
async function removeView(viewId: string) {
  const v = views.get(viewId);
  if (!v) return;
  await Promise.race([v.bridge.teardownResource({}).catch(() => undefined), new Promise((r) => setTimeout(r, 1000))]);
  v.iframe.remove();
  views.delete(viewId);
  record("view removed", undefined, viewId);
}

async function callViewTool(viewId: string, name: string, args: Record<string, unknown> = {}) {
  const v = views.get(viewId)!;
  record("host → view tools/call", name, viewId);
  return v.bridge.callTool({ name, arguments: args });
}

(window as any).lab = {
  ready: true,
  profile: profile.name,
  timing,
  callTool,
  /** Direct MCP call with no view (for test assertions). */
  rawCallTool: (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }),
  listViewTools,
  callViewTool,
  removeView,
  log,
  views: () => [...views.values()].map((v) => ({ id: v.id, origin: v.origin, modelContext: v.modelContext, messages: v.messages })),
  modelTools: modelTools.map((t) => t.name),
};
record("ready");
