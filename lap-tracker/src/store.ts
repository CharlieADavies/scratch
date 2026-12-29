import { Database } from "bun:sqlite";
import { type Chime, Clock, isReminder, reminder, Timekeeper, Timepiece } from "./clock";
import type { TimeSource } from "./time";

export type Store = ReturnType<typeof openStore>;

/** Which timepieces a timekeeper shows. `active` is every one that is not closed: scheduled or running. */
export const SCOPES = ["active", "scheduled", "running", "closed", "all"] as const;
export type Scope = (typeof SCOPES)[number];

/** A change to what is stored: a timepiece the timekeeper has just started, or a chime for one already kept. */
export type Write =
  | { readonly op: "start"; readonly timepiece: Timepiece }
  | { readonly op: "chime"; readonly timepiece: Timepiece; readonly chime: Chime };

const TIMEKEEPER_ID = "timekeeper";
const TIMEKEEPER_NAME = "Timekeeper";

/** Bumped whenever SCHEMA changes shape; stored in the file as `user_version`. */
const SCHEMA_VERSION = 3;

// No nullable columns: a timepiece is closed when one of its chimes is an 'end',
// and only reminders have a row in reminder_texts.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS timepieces (
    id   TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS chimes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    timepiece_id TEXT    NOT NULL REFERENCES timepieces (id),
    kind         TEXT    NOT NULL CHECK (kind IN ('marker', 'end', 'alarm', 'reminder')),
    at           INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS chimes_in_time_order ON chimes (timepiece_id, at, id);
  CREATE UNIQUE INDEX IF NOT EXISTS one_end_per_timepiece ON chimes (timepiece_id) WHERE kind = 'end';

  CREATE TABLE IF NOT EXISTS reminder_texts (
    chime_id INTEGER PRIMARY KEY REFERENCES chimes (id),
    text     TEXT    NOT NULL
  ) STRICT;
`;

type TimepieceRow = { id: string; name: string };
type ChimeRow = { kind: Chime["kind"]; at: number; text: string };

export function openStore(path: string, time: TimeSource) {
  const db = new Database(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  // Tables are created once and never altered, so a file from another version cannot be used as is.
  const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
  const versions = db.query<{ user_version: number }, []>("PRAGMA user_version").all();
  if (tables.length > 0 && !versions.some((row) => row.user_version === SCHEMA_VERSION)) {
    throw new Error(`${path} was created by a different version of lap-tracker; delete it or set DB_PATH to a new file`);
  }
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);

  const ended = "(SELECT timepiece_id FROM chimes WHERE kind = 'end')";

  const selectAll = db.query<TimepieceRow, []>("SELECT id, name FROM timepieces");
  const selectActive = db.query<TimepieceRow, []>(`SELECT id, name FROM timepieces WHERE id NOT IN ${ended}`);
  const selectClosed = db.query<TimepieceRow, []>(`SELECT id, name FROM timepieces WHERE id IN ${ended}`);
  const selectById = db.query<TimepieceRow, [string]>("SELECT id, name FROM timepieces WHERE id = ?");
  const selectChimes = db.query<ChimeRow, [string]>(`
    SELECT chimes.kind, chimes.at, coalesce(reminder_texts.text, '') AS text
    FROM chimes LEFT JOIN reminder_texts ON reminder_texts.chime_id = chimes.id
    WHERE chimes.timepiece_id = ?
    ORDER BY chimes.at, chimes.id
  `);
  const insertTimepiece = db.query<never, [string, string]>("INSERT INTO timepieces (id, name) VALUES (?, ?)");
  const insertChime = db.query<never, [string, Chime["kind"], number]>(
    "INSERT INTO chimes (timepiece_id, kind, at) VALUES (?, ?, ?)",
  );
  const insertText = db.query<never, [number, string]>("INSERT INTO reminder_texts (chime_id, text) VALUES (?, ?)");

  const toChime = ({ kind, at, text }: ChimeRow): Chime => (kind === "reminder" ? reminder(at, text) : { kind, at });
  const load = (rows: TimepieceRow[], now: number) =>
    rows.map(({ id, name }) => new Timepiece(id, name, now, selectChimes.all(id).map(toChime)));

  const inScope = (scope: Scope, now: number): Timepiece[] => {
    if (scope === "all") return load(selectAll.all(), now);
    if (scope === "closed") return load(selectClosed.all(), now);
    const active = load(selectActive.all(), now);
    return scope === "active" ? active : active.filter((timepiece) => timepiece.status() === scope);
  };

  const record = (timepieceId: string, chime: Chime) => {
    const { lastInsertRowid } = insertChime.run(timepieceId, chime.kind, chime.at);
    if (isReminder(chime)) insertText.run(Number(lastInsertRowid), chime.text);
  };

  return {
    /** The timekeeper, seen as nothing more than a clock. */
    clock: (): Clock => new Clock(TIMEKEEPER_ID, TIMEKEEPER_NAME, time()),

    /** The timekeeper, holding the timepieces in `scope`, latest beginning first. */
    timekeeper: (scope: Scope): Timekeeper => {
      const now = time();
      const latestFirst = (a: Timepiece, b: Timepiece) => b.beginning().at - a.beginning().at || a.id.localeCompare(b.id);
      const timepieces = inScope(scope, now).sort(latestFirst);
      const byId = new Map(timepieces.map((timepiece) => [timepiece.id, timepiece]));
      return new Timekeeper(TIMEKEEPER_ID, TIMEKEEPER_NAME, now, byId);
    },

    /** Empty when no timepiece has this id, active or closed; otherwise exactly one. */
    find: (id: string): Timepiece[] => load(selectById.all(id), time()),

    /** Takes an already-validated change (see schemas.ts), so it has no failure cases. Returns the timepiece as it now stands. */
    write: db.transaction((write: Write): Timepiece => {
      const { timepiece } = write;
      if (write.op === "chime") {
        record(timepiece.id, write.chime);
        return timepiece.chime(write.chime);
      }
      insertTimepiece.run(timepiece.id, timepiece.name);
      for (const chime of timepiece.marks) record(timepiece.id, chime);
      return timepiece;
    }),
  };
}
