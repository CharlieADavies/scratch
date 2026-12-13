import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DB_PATH } from "./config.js";

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  created_at: number;
  updated_at: number;
  deleted: boolean;
}

mkdirSync(path.dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    seq INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS probe_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    label TEXT,
    origin TEXT,
    user_agent TEXT,
    payload TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS script_runs (
    key TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    finished_at INTEGER,
    code TEXT NOT NULL,
    result TEXT
  );
  CREATE TABLE IF NOT EXISTS http_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    probe TEXT,
    url_length INTEGER,
    origin TEXT,
    headers TEXT
  );
`);

let seq = (db.prepare("SELECT COALESCE(MAX(seq), 0) AS s FROM todos").get() as { s: number }).s;

const row = (r: any): Todo => ({
  id: r.id,
  title: r.title,
  done: !!r.done,
  created_at: r.created_at,
  updated_at: r.updated_at,
  deleted: !!r.deleted,
});

export function listTodos(includeDeleted = false): Todo[] {
  const sql = includeDeleted
    ? "SELECT * FROM todos ORDER BY created_at"
    : "SELECT * FROM todos WHERE deleted = 0 ORDER BY created_at";
  return (db.prepare(sql).all() as any[]).map(row);
}

export function getTodo(id: string): Todo | undefined {
  const r = db.prepare("SELECT * FROM todos WHERE id = ?").get(id);
  return r ? row(r) : undefined;
}

function write(t: Todo) {
  seq += 1;
  db.prepare(
    `INSERT INTO todos (id, title, done, created_at, updated_at, deleted, seq)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title=excluded.title, done=excluded.done,
       updated_at=excluded.updated_at, deleted=excluded.deleted, seq=excluded.seq`,
  ).run(t.id, t.title, t.done ? 1 : 0, t.created_at, t.updated_at, t.deleted ? 1 : 0, seq);
}

export function addTodo(title: string): Todo {
  const now = Date.now();
  const t: Todo = { id: randomUUID(), title, done: false, created_at: now, updated_at: now, deleted: false };
  write(t);
  return t;
}

export function updateTodo(id: string, patch: { title?: string; done?: boolean }): Todo | undefined {
  const t = getTodo(id);
  if (!t || t.deleted) return undefined;
  const next = { ...t, ...patch, updated_at: Math.max(Date.now(), t.updated_at + 1) };
  write(next);
  return next;
}

export function deleteTodo(id: string): boolean {
  const t = getTodo(id);
  if (!t || t.deleted) return false;
  write({ ...t, deleted: true, updated_at: Math.max(Date.now(), t.updated_at + 1) });
  return true;
}

/**
 * Last-writer-wins sync. The client sends rows it changed locally; the server
 * keeps whichever copy has the larger updated_at, then returns every row whose
 * server sequence number is past the client's cursor.
 */
export function sync(since: number, changes: Todo[]): { rows: Todo[]; cursor: number; applied: number } {
  let applied = 0;
  for (const c of changes) {
    const existing = getTodo(c.id);
    if (!existing || c.updated_at > existing.updated_at) {
      write({ ...c, title: String(c.title).slice(0, 500) });
      applied++;
    }
  }
  const rows = (db.prepare("SELECT * FROM todos WHERE seq > ? ORDER BY seq").all(since) as any[]).map(row);
  return { rows, cursor: seq, applied };
}

export function saveProbeReport(label: string | undefined, payload: any) {
  const info = db
    .prepare("INSERT INTO probe_reports (created_at, label, origin, user_agent, payload) VALUES (?, ?, ?, ?, ?)")
    .run(Date.now(), label ?? null, payload?.env?.origin ?? null, payload?.env?.userAgent ?? null, JSON.stringify(payload));
  return Number(info.lastInsertRowid);
}

export function listProbeReports(limit = 5) {
  return (db.prepare("SELECT * FROM probe_reports ORDER BY id DESC LIMIT ?").all(limit) as any[]).map((r) => ({
    ...r,
    payload: JSON.parse(r.payload),
  }));
}

export function logHttp(entry: {
  method: string;
  path: string;
  probe?: string;
  url_length: number;
  origin?: string;
  headers: Record<string, unknown>;
}) {
  db.prepare(
    "INSERT INTO http_log (at, method, path, probe, url_length, origin, headers) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(Date.now(), entry.method, entry.path, entry.probe ?? null, entry.url_length, entry.origin ?? null, JSON.stringify(entry.headers));
}

export function httpLogFor(probePrefix: string) {
  return (db.prepare("SELECT * FROM http_log WHERE probe LIKE ? ORDER BY id").all(probePrefix + "%") as any[]).map((r) => ({
    ...r,
    headers: JSON.parse(r.headers),
  }));
}

export function saveScriptRun(key: string, code: string) {
  db.prepare("INSERT OR IGNORE INTO script_runs (key, created_at, code) VALUES (?, ?, ?)").run(key, Date.now(), code);
}

export function finishScriptRun(key: string, result: unknown) {
  db.prepare("UPDATE script_runs SET finished_at = ?, result = ? WHERE key = ?").run(Date.now(), JSON.stringify(result), key);
}

export function getScriptRun(key: string) {
  const r = db.prepare("SELECT * FROM script_runs WHERE key = ?").get(key) as any;
  if (!r) return undefined;
  return { ...r, result: r.result ? JSON.parse(r.result) : undefined };
}
