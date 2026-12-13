import { App, PostMessageTransport, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import type { CallToolResult, Tool } from "@modelcontextprotocol/client";

/** Wall-clock timeline of what the host told the view, for the render-timing probe. */
export const timeline: { t: number; event: string; detail?: unknown }[] = [];
const t0 = performance.now();
export const mark = (event: string, detail?: unknown) => {
  timeline.push({ t: Math.round(performance.now() - t0), event, detail });
  bus.dispatchEvent(new CustomEvent("timeline"));
};

export const bus = new EventTarget();

export const state: {
  toolInput?: Record<string, unknown>;
  toolResult?: CallToolResult;
  toolInputAt?: number;
  toolResultAt?: number;
  cancelled?: unknown;
  connected: boolean;
  connectError?: string;
  viewToolCalls: { name: string; at: number }[];
  viewToolsListed: number;
} = { connected: false, viewToolCalls: [], viewToolsListed: 0 };

export const app = new App(
  { name: "mcp-app-lab", version: "0.1.0" },
  // Declaring `tools` lets the host list and call tools the view provides ("app tools").
  { tools: { listChanged: true }, availableDisplayModes: ["inline", "fullscreen"] },
  { autoResize: true },
);

app.ontoolinput = (p) => {
  state.toolInput = p.arguments as Record<string, unknown>;
  state.toolInputAt = Date.now();
  mark("tool-input", Object.keys(p.arguments ?? {}));
  bus.dispatchEvent(new CustomEvent("toolinput", { detail: p.arguments }));
};
app.ontoolinputpartial = () => mark("tool-input-partial");
app.ontoolresult = (p) => {
  state.toolResult = p as CallToolResult;
  state.toolResultAt = Date.now();
  mark("tool-result", { isError: !!p.isError });
  bus.dispatchEvent(new CustomEvent("toolresult", { detail: p }));
};
app.ontoolcancelled = (p) => {
  state.cancelled = p;
  mark("tool-cancelled", p);
};
app.onhostcontextchanged = (ctx) => {
  mark("host-context-changed", Object.keys(ctx));
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};
app.onteardown = async () => {
  mark("teardown");
  return {};
};

// ------------------------------------------------------------------ view tools
type ViewTool = { def: Tool; run: (args: any) => Promise<CallToolResult> };
const viewTools = new Map<string, ViewTool>();

export function defineViewTool(def: Tool, run: ViewTool["run"]) {
  viewTools.set(def.name, { def, run });
}

app.onlisttools = async () => {
  state.viewToolsListed++;
  mark("host-listed-view-tools");
  return { tools: [...viewTools.values()].map((t) => t.def) };
};
app.oncalltool = async (params) => {
  const t = viewTools.get(params.name);
  state.viewToolCalls.push({ name: params.name, at: Date.now() });
  mark("host-called-view-tool", params.name);
  if (!t) return { isError: true, content: [{ type: "text", text: `unknown view tool ${params.name}` }] };
  try {
    return await t.run(params.arguments ?? {});
  } catch (e: any) {
    return { isError: true, content: [{ type: "text", text: String(e?.message ?? e) }] };
  }
};

// ------------------------------------------------------------------ helpers
export async function connect() {
  try {
    mark("connect-start");
    await app.connect(new PostMessageTransport(window.parent, window.parent));
    state.connected = true;
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    mark("connected", { host: app.getHostVersion()?.name });
  } catch (e: any) {
    state.connectError = String(e?.message ?? e);
    mark("connect-failed", state.connectError);
  }
  bus.dispatchEvent(new CustomEvent("connected"));
}

/** Resolves once ui/initialize has completed (or failed). */
export function whenConnected(): Promise<void> {
  if (state.connected || state.connectError) return Promise.resolve();
  return new Promise((resolve) => bus.addEventListener("connected", () => resolve(), { once: true }));
}

export function hostSupports(cap: string): boolean {
  return !!(app.getHostCapabilities() as any)?.[cap];
}

export const resultText = (r: CallToolResult) =>
  (r.content ?? [])
    .filter((c: any) => c.type === "text")
    .map((c: any) => c.text)
    .join("\n");

/** Call a tool on our MCP server through the host. Returns structuredContent (or text). */
export async function callTool<T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await app.callServerTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name}: ${resultText(r) || "tool error"}`);
  return (r.structuredContent ?? resultText(r)) as T;
}

export function waitForEvent(name: string, ms: number): Promise<any> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    bus.addEventListener(
      name,
      (e) => {
        clearTimeout(timer);
        resolve((e as CustomEvent).detail ?? true);
      },
      { once: true },
    );
  });
}

export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
