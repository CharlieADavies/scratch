import { callTool } from "./bridge";
import { getDb } from "./db/client";
import { config } from "./config";

export type SyncTransport = "mcp" | "http-get" | "http-post";

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  created_at: number;
  updated_at: number;
  deleted: boolean;
}

export interface SyncResult {
  transport: SyncTransport;
  sent: number;
  received: number;
  requests: number;
  cursor: number;
  ms: number;
}

export async function listLocal(): Promise<(Todo & { dirty: boolean })[]> {
  const db = await getDb();
  const rows = await db.query<any>("SELECT * FROM todos WHERE deleted = 0 ORDER BY created_at");
  return rows.map((r) => ({ ...r, done: !!r.done, deleted: !!r.deleted, dirty: !!r.dirty }));
}

export async function addLocal(title: string) {
  const db = await getDb();
  const now = Date.now();
  await db.run("INSERT INTO todos (id, title, done, created_at, updated_at, deleted, dirty) VALUES (?, ?, 0, ?, ?, 0, 1)", crypto.randomUUID(), title, now, now);
}

export async function updateLocal(id: string, patch: { done?: boolean; title?: string; deleted?: boolean }) {
  const db = await getDb();
  const sets: string[] = [];
  const args: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    sets.push(`${k} = ?`);
    args.push(typeof v === "boolean" ? (v ? 1 : 0) : v);
  }
  await db.run(`UPDATE todos SET ${sets.join(", ")}, updated_at = MAX(?, updated_at + 1), dirty = 1 WHERE id = ?`, ...args, Date.now(), id);
}

/** base64url(JSON) of a value, UTF-8 safe. */
export function b64url(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Keep query strings well under common server limits (Node: 16 KiB of headers incl. the request line). */
const MAX_GET_URL = 6000;

async function httpGet(since: number, changes: Todo[]): Promise<{ res: { rows: Todo[]; cursor: number }; requests: number }> {
  // Split changes so every URL stays under MAX_GET_URL: a "complex GET" that never needs a preflight.
  const batches: Todo[][] = [];
  let cur: Todo[] = [];
  for (const c of changes) {
    const next = [...cur, c];
    if (cur.length && b64url({ since, changes: next }).length > MAX_GET_URL) {
      batches.push(cur);
      cur = [c];
    } else cur = next;
  }
  batches.push(cur);
  let res: any;
  for (const b of batches) {
    const r = await fetch(`${config.apiBase}/api/todos/sync?probe=sync&q=${b64url({ since, changes: b })}`);
    if (!r.ok) throw new Error(`sync GET ${r.status}`);
    res = await r.json();
  }
  return { res, requests: batches.length };
}

async function httpPost(since: number, changes: Todo[]) {
  // text/plain keeps a POST "simple" (no preflight) even though the body is JSON.
  const r = await fetch(`${config.apiBase}/api/todos/sync?probe=sync`, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify({ since, changes }),
  });
  if (!r.ok) throw new Error(`sync POST ${r.status}`);
  return { res: await r.json(), requests: 1 };
}

let running: Promise<SyncResult> | undefined;
let queued: Promise<SyncResult> | undefined;

/** Sync now; if a sync is already running, run exactly one more after it (concurrent callers share it). */
export function syncNow(transport: SyncTransport): Promise<SyncResult> {
  if (!running) {
    running = doSync(transport).finally(() => (running = undefined));
    return running;
  }
  queued ??= running
    .catch(() => undefined)
    .then(() => {
      queued = undefined;
      return syncNow(transport);
    });
  return queued;
}

async function doSync(transport: SyncTransport): Promise<SyncResult> {
  const t0 = performance.now();
  const db = await getDb();
  const since = Number((await db.query<any>("SELECT value FROM meta WHERE key = 'cursor'"))[0]?.value ?? 0);
  const dirty = await db.query<any>("SELECT id, title, done, created_at, updated_at, deleted FROM todos WHERE dirty = 1");
  const changes: Todo[] = dirty.map((r) => ({ ...r, done: !!r.done, deleted: !!r.deleted }));

  let res: { rows: Todo[]; cursor: number };
  let requests = 1;
  if (transport === "mcp") res = await callTool("todo_sync", { since, changes });
  else if (transport === "http-get") ({ res, requests } = await httpGet(since, changes));
  else ({ res, requests } = await httpPost(since, changes));

  for (const r of res.rows) {
    await db.run(
      `INSERT INTO todos (id, title, done, created_at, updated_at, deleted, dirty) VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, done = excluded.done, updated_at = excluded.updated_at,
         deleted = excluded.deleted, dirty = 0
       WHERE excluded.updated_at >= todos.updated_at`,
      r.id,
      r.title,
      r.done ? 1 : 0,
      r.created_at,
      r.updated_at,
      r.deleted ? 1 : 0,
    );
  }
  for (const c of changes) await db.run("UPDATE todos SET dirty = 0 WHERE id = ? AND updated_at = ?", c.id, c.updated_at);
  await db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('cursor', ?)", String(res.cursor));
  return { transport, sent: changes.length, received: res.rows.length, requests, cursor: res.cursor, ms: Math.round(performance.now() - t0) };
}
