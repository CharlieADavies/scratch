export interface LabConfig {
  mode: "todo" | "probe" | "script";
  apiBase: string;
  wsBase: string;
  wasmUrl: string;
  wasmResourceUri: string;
  declared: { connectDomains: string[]; resourceDomains: string[]; domain?: string };
  servedAt: number;
}

declare global {
  interface Window {
    __LAB_CONFIG__?: LabConfig;
  }
}

export const config: LabConfig = window.__LAB_CONFIG__ ?? {
  mode: (new URLSearchParams(location.search).get("mode") as LabConfig["mode"]) ?? "todo",
  apiBase: "http://localhost:3001",
  wsBase: "ws://localhost:3001",
  wasmUrl: "http://localhost:3001/assets/sqlite3.wasm",
  wasmResourceUri: "ui://lab/sqlite3.wasm.gz",
  declared: { connectDomains: [], resourceDomains: [] },
  servedAt: 0,
};
