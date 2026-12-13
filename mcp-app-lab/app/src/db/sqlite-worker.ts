/// <reference lib="webworker" />
/**
 * Dedicated worker that owns the view's SQLite database.
 *
 * Built separately (vite.worker.config.ts) into one self-contained ES module,
 * inlined into the view's HTML as a string, and started from a blob: URL,
 * because a view served as srcdoc has no URL of its own to load worker files
 * from, and browsers refuse cross-origin worker script URLs.
 *
 * Persistence: the "opfs-sahpool" VFS (OPFS sync access handles, worker only,
 * no SharedArrayBuffer / cross-origin isolation needed). The plain "opfs" VFS
 * needs SharedArrayBuffer + Atomics, i.e. COOP/COEP, which an MCP App iframe
 * does not get. Falls back to an in-memory database.
 */
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

declare const self: DedicatedWorkerGlobalScope;

let sqlite3: any;
let db: any;
let info: Record<string, unknown> = {};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    dirty INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

self.onmessage = async (e: MessageEvent) => {
  const { id, op, ...args } = e.data ?? {};
  try {
    let result: unknown;
    switch (op) {
      case "init":
        result = await init(args.wasm, args.prefer ?? "opfs-sahpool");
        break;
      case "exec":
        result = exec(args.sql, args.params ?? []);
        break;
      case "env":
        result = await env();
        break;
      default:
        throw new Error(`unknown op ${op}`);
    }
    self.postMessage({ id, ok: true, result });
  } catch (err: any) {
    self.postMessage({ id, ok: false, error: String(err?.message ?? err) });
  }
};

async function init(wasm: ArrayBuffer, prefer: string) {
  if (db) return info;
  const t0 = performance.now();
  sqlite3 = await (sqlite3InitModule as any)({
    // Hand over the bytes we already have (from resources/read or fetch);
    // the default loader would fetch "sqlite3.wasm" relative to a blob: URL.
    instantiateWasm(imports: WebAssembly.Imports, onSuccess: (i: WebAssembly.Instance) => void) {
      WebAssembly.instantiate(wasm, imports).then((r) => onSuccess(r.instance));
      return {};
    },
  } as any);
  const initMs = Math.round(performance.now() - t0);

  let vfs = "memory";
  let opfsError: string | undefined;
  if (prefer !== "memory") {
    try {
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "lab-sahpool", directory: ".lab-sahpool", initialCapacity: 6 });
      db = new pool.OpfsSAHPoolDb("/todos.sqlite3");
      vfs = "opfs-sahpool";
    } catch (e: any) {
      opfsError = String(e?.message ?? e);
    }
  }
  if (!db) db = new sqlite3.oo1.DB(":memory:", "c");
  db.exec(SCHEMA);

  // Persistence marker: how many times has this database been opened, and when last?
  const prev = db.selectObject("SELECT value FROM meta WHERE key = 'opens'")?.value;
  const opens = (prev ? JSON.parse(prev).n : 0) + 1;
  const lastOpenedAt = prev ? JSON.parse(prev).at : null;
  db.exec({ sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('opens', ?)", bind: [JSON.stringify({ n: opens, at: Date.now() })] });

  info = {
    vfs,
    opfsError,
    persistent: vfs !== "memory",
    sqliteVersion: sqlite3.version.libVersion,
    initMs,
    opens,
    lastOpenedAt,
    location: self.location.href.slice(0, 60),
  };
  return info;
}

function exec(sql: string, params: unknown[]) {
  if (!db) throw new Error("database not initialised");
  const rows: Record<string, unknown>[] = [];
  db.exec({ sql, bind: params.length ? params : undefined, rowMode: "object", resultRows: rows });
  return { rows, changes: db.changes() };
}

async function env() {
  const out: Record<string, unknown> = {
    crossOriginIsolated: (self as any).crossOriginIsolated ?? null,
    sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
    hasStorageGetDirectory: !!(navigator as any).storage?.getDirectory,
    hasSyncAccessHandle: typeof (self as any).FileSystemSyncAccessHandle !== "undefined",
  };
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle("worker-probe.bin", { create: true });
    const h = await (fh as any).createSyncAccessHandle();
    h.truncate(0);
    h.write(new TextEncoder().encode("hello"), { at: 0 });
    const buf = new Uint8Array(5);
    h.read(buf, { at: 0 });
    h.close();
    out.syncAccessHandleRoundTrip = new TextDecoder().decode(buf);
  } catch (e: any) {
    out.syncAccessHandleError = `${e?.name}: ${e?.message}`;
  }
  return out;
}
