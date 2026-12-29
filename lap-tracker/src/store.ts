import { Database } from "bun:sqlite";
import { type Chime, Clock, isReminder, type Marker, reminder } from "./clock";

export type Store = ReturnType<typeof openStore>;

/** Bumped whenever SCHEMA changes shape; stored in the file as `user_version`. */
const SCHEMA_VERSION = 2;

// No nullable columns: a clock is closed when one of its chimes is an 'end',
// and only reminders have a row in reminder_messages.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS clocks (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT    NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS chimes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    clock_id INTEGER NOT NULL REFERENCES clocks (id),
    kind     TEXT    NOT NULL CHECK (kind IN ('marker', 'end', 'alarm', 'reminder')),
    at       INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS chimes_in_time_order ON chimes (clock_id, at, id);
  CREATE UNIQUE INDEX IF NOT EXISTS one_end_per_clock ON chimes (clock_id) WHERE kind = 'end';

  CREATE TABLE IF NOT EXISTS reminder_messages (
    chime_id INTEGER PRIMARY KEY REFERENCES chimes (id),
    message  TEXT    NOT NULL
  ) STRICT;
`;

type ClockRow = { id: number; name: string };
type ChimeRow = { kind: Chime["kind"]; at: number; message: string };

export function openStore(path: string) {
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

  const ended = "(SELECT clock_id FROM chimes WHERE kind = 'end')";

  const selectOpen = db.query<ClockRow, []>(`SELECT id, name FROM clocks WHERE id NOT IN ${ended}`);
  const selectOpenById = db.query<ClockRow, [number]>(`SELECT id, name FROM clocks WHERE id = ? AND id NOT IN ${ended}`);
  const selectClosed = db.query<ClockRow, []>(`SELECT id, name FROM clocks WHERE id IN ${ended}`);
  const selectChimes = db.query<ChimeRow, [number]>(`
    SELECT chimes.kind, chimes.at, coalesce(reminder_messages.message, '') AS message
    FROM chimes LEFT JOIN reminder_messages ON reminder_messages.chime_id = chimes.id
    WHERE chimes.clock_id = ?
    ORDER BY chimes.at, chimes.id
  `);
  const insertClock = db.query<never, [string]>("INSERT INTO clocks (name) VALUES (?)");
  const insertChime = db.query<never, [number, Chime["kind"], number]>(
    "INSERT INTO chimes (clock_id, kind, at) VALUES (?, ?, ?)",
  );
  const insertMessage = db.query<never, [number, string]>(
    "INSERT INTO reminder_messages (chime_id, message) VALUES (?, ?)",
  );

  const toChime = ({ kind, at, message }: ChimeRow): Chime => (kind === "reminder" ? reminder(at, message) : { kind, at });
  const toClock = ({ id, name }: ClockRow) => new Clock(id, name, selectChimes.all(id).map(toChime));
  const newestFirst = (when: (clock: Clock) => number) => (a: Clock, b: Clock) => when(b) - when(a) || b.id - a.id;

  const record = (clockId: number, chime: Chime) => {
    const { lastInsertRowid } = insertChime.run(clockId, chime.kind, chime.at);
    if (isReminder(chime)) insertMessage.run(Number(lastInsertRowid), chime.message);
  };

  return {
    /** Open clocks, latest beginning first. */
    listOpen: (): Clock[] => selectOpen.all().map(toClock).sort(newestFirst((clock) => clock.beginning().at)),

    /** Closed clocks, most recently ended first. */
    listClosed: (): Clock[] => selectClosed.all().map(toClock).sort(newestFirst((clock) => clock.end().at)),

    /** Empty when the clock does not exist or is closed; otherwise exactly one. */
    findOpen: (id: number): Clock[] => selectOpenById.all(id).map(toClock),

    // The writes below take already-validated input (see schemas.ts) and so have no failure cases.

    create: db.transaction((name: string, beginning: Marker): Clock => {
      const { lastInsertRowid } = insertClock.run(name);
      const clock = new Clock(Number(lastInsertRowid), name, [beginning]);
      record(clock.id, beginning);
      return clock;
    }),

    chime: db.transaction((clock: Clock, chime: Chime): Clock => {
      record(clock.id, chime);
      return clock.chime(chime);
    }),
  };
}
