import { callTool } from "../bridge";
import { getDb } from "../db/client";
import type { Capabilities } from "./runner";

/** Server tools that sandboxed code may call. Mirrors SANDBOX_ALLOWED_SERVER_TOOLS on the server. */
export const ALLOWED_TOOLS = ["todo_list", "todo_add", "todo_update", "todo_delete", "lab_get_probe_results"];

export function viewCapabilities(): Capabilities {
  return {
    async tool(name, args) {
      if (!ALLOWED_TOOLS.includes(name)) throw new Error(`tool ${name} is not available to sandboxed code (allowed: ${ALLOWED_TOOLS.join(", ")})`);
      return callTool(name, args);
    },
    async sql(query, params) {
      return (await getDb()).query(query, ...params);
    },
    async http(url, init) {
      const r = await fetch(url, { method: init?.method ?? "GET", headers: init?.headers, body: init?.body });
      const text = await r.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* text */
      }
      return { status: r.status, body };
    },
  };
}
