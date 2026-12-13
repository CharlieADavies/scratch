import workerSource from "../../../build/sqlite-worker.js?raw";
import { app, hostSupports, whenConnected } from "../bridge";
import { config } from "../config";

export interface SqliteInfo {
  vfs: string;
  opfsError?: string;
  persistent: boolean;
  sqliteVersion: string;
  initMs: number;
  opens: number;
  lastOpenedAt: number | null;
  wasmSource: string;
  wasmLoadMs: number;
  /** owner: this view's worker holds the OPFS database. follower: queries go to the owner view over BroadcastChannel. */
  role: "owner" | "follower";
  ownerView: string;
  attempts?: number;
}

export interface Db {
  info: SqliteInfo;
  call<T = any>(op: string, args?: Record<string, unknown>): Promise<T>;
  query<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<number>;
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const VIEW_ID = crypto.randomUUID().slice(0, 8);

/** RPC client for one SQLite worker. */
class WorkerDb {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();
  /** Set once the worker has failed (e.g. CSP refused to start it); every later call rejects with it. */
  private failed?: Error;

  constructor() {
    const url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    // Classic worker: blob: *module* workers are refused in opaque-origin views.
    this.worker = new Worker(url, { name: "sqlite" });
    this.worker.onmessage = (e) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      e.data.ok ? p.resolve(e.data.result) : p.reject(new Error(e.data.error));
    };
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.failed = new Error(`SQLite worker failed: ${e.message || "could not start (blocked by CSP worker-src/script-src?)"}`);
      for (const p of this.pending.values()) p.reject(this.failed);
      this.pending.clear();
    };
  }

  call<T = any>(op: string, args: Record<string, unknown> = {}, transfer: Transferable[] = []): Promise<T> {
    if (this.failed) return Promise.reject(this.failed);
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, op, ...args }, transfer);
    });
  }

  terminate() {
    this.worker.terminate();
  }
}

let wasmCache: Promise<{ bytes: ArrayBuffer; source: string; ms: number }> | undefined;
/**
 * Get the sqlite3.wasm bytes. First over the MCP channel (resources/read via
 * the host: no CSP involved), then with fetch() from the server's origin
 * (needs it in connectDomains, and CORS).
 */
export function loadWasm() {
  wasmCache ??= (async () => {
    const t0 = performance.now();
    await whenConnected(); // host capabilities are only known after ui/initialize
    const errors: string[] = [];
    if (hostSupports("serverResources")) {
      try {
        const r = await app.readServerResource({ uri: config.wasmResourceUri });
        const c: any = r.contents[0];
        if (!c?.blob) throw new Error("no blob in resource");
        const gz = Uint8Array.from(atob(c.blob), (ch) => ch.charCodeAt(0));
        const bytes = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
        return { bytes, source: `resources/read (${Math.round(c.blob.length / 1024)} KiB base64 gzip)`, ms: Math.round(performance.now() - t0) };
      } catch (e: any) {
        errors.push(`resources/read: ${e?.message ?? e}`);
      }
    } else errors.push("resources/read: host does not advertise serverResources");
    try {
      const res = await fetch(config.wasmUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { bytes: await res.arrayBuffer(), source: `fetch ${config.wasmUrl}`, ms: Math.round(performance.now() - t0) };
    } catch (e: any) {
      errors.push(`fetch: ${e?.message ?? e}`);
    }
    throw new Error(`could not load sqlite3.wasm: ${errors.join("; ")}`);
  })();
  return wasmCache;
}

// ------------------------------------------------------------------ one owner per origin
/**
 * The opfs-sahpool VFS keeps exclusive OPFS sync access handles, so only one
 * worker per origin (per storage partition) can have the database open. On
 * claude.ai every tool call renders a new view, and earlier views stay alive,
 * so several views of one origin coexist. They elect an owner with the Web
 * Locks API; the others send their SQL to it over a BroadcastChannel, and take
 * over when the owner's view goes away (its lock is released with it).
 */
const LOCK = "mcp-app-lab:sqlite-owner";
const CHANNEL = "mcp-app-lab:sqlite";

class SharedDb implements Db {
  info!: SqliteInfo;
  private local?: WorkerDb;
  private bc?: BroadcastChannel;
  private seq = 0;
  private pending = new Map<string, Pending>();
  private ready?: Promise<void>;

  async init() {
    const locks = (navigator as any).locks;
    if (!locks || typeof BroadcastChannel === "undefined") return this.becomeOwner("no Web Locks/BroadcastChannel");
    this.bc = new BroadcastChannel(CHANNEL);
    this.bc.onmessage = (e) => this.onChannel(e.data);
    const acquired = await new Promise<boolean | "unavailable">((resolve) => {
      locks
        .request(LOCK, { ifAvailable: true }, (lock: unknown) => {
          if (!lock) return resolve(false);
          resolve(true);
          return new Promise(() => {}); // held until this view's document goes away
        })
        .catch(() => resolve("unavailable")); // e.g. SecurityError in an opaque-origin view
    });
    if (acquired === "unavailable") return this.becomeOwner("Web Locks unavailable here");
    if (acquired) return this.becomeOwner();
    // Follower: use the current owner, and queue for the lock to take over later.
    locks.request(LOCK, () => {
      this.ready = this.becomeOwner("previous owner went away");
      return new Promise(() => {});
    });
    const ownerInfo = await this.remote<SqliteInfo>("info");
    this.info = { ...ownerInfo, role: "follower" };
  }

  private async becomeOwner(reason?: string) {
    const { bytes, source, ms } = await loadWasm();
    let info: any;
    let attempts = 0;
    // A previous owner's worker may still be releasing its access handles.
    for (; attempts < 6; attempts++) {
      const w = new WorkerDb();
      info = await w.call("init", { wasm: bytes.slice(0), prefer: "opfs-sahpool" });
      if (info.vfs !== "memory" || attempts === 5 || !/access|lock|modif/i.test(info.opfsError ?? "")) {
        this.local = w;
        break;
      }
      w.terminate();
      await sleep(250 * (attempts + 1));
    }
    this.info = { ...info, wasmSource: source, wasmLoadMs: ms, role: "owner", ownerView: VIEW_ID, attempts: attempts + 1, ...(reason ? { promotedBecause: reason } : {}) };
  }

  private onChannel(m: any) {
    if (m?.type === "req" && this.local) {
      const reply = (r: object) => this.bc!.postMessage({ type: "res", id: m.id, to: m.from, ...r });
      const p = m.op === "info" ? Promise.resolve(this.info) : this.local.call(m.op, m.args);
      p.then((result) => reply({ ok: true, result }), (e) => reply({ ok: false, error: String(e?.message ?? e) }));
    } else if (m?.type === "res" && m.to === VIEW_ID) {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
    }
  }

  private remote<T>(op: string, args: Record<string, unknown> = {}, timeoutMs = 8000): Promise<T> {
    const id = `${VIEW_ID}-${++this.seq}`;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.bc!.postMessage({ type: "req", id, from: VIEW_ID, op, args });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`no SQLite owner view answered ${op} within ${timeoutMs}ms`));
      }, timeoutMs);
    });
  }

  async call<T = any>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    if (this.ready) await this.ready;
    if (this.local) return this.local.call<T>(op, args);
    return this.remote<T>(op, args);
  }

  async query<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
    return (await this.call("exec", { sql, params })).rows;
  }

  async run(sql: string, ...params: unknown[]): Promise<number> {
    return (await this.call("exec", { sql, params })).changes;
  }
}

let shared: Promise<Db> | undefined;
/** The view's database (its own, or the owner view's), opened on first use. */
export function getDb(): Promise<Db> {
  shared ??= (async () => {
    const db = new SharedDb();
    await db.init();
    return db;
  })();
  return shared;
}
