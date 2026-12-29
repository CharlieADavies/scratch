import { Database } from "bun:sqlite";
import { type Chime, Clock, type Marker } from "./clock";

export type Store = ReturnType<typeof openStore>;

// No nullable columns: a clock is closed when one of its chimes is an 'end'.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS clocks (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT    NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS chimes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    clock_id INTEGER NOT NULL REFERENCES clocks (id),
    kind     TEXT    NOT NULL CHECK (kind IN ('marker', 'end')),
    at       INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS chimes_in_time_order ON chimes (clock_id, at, id);
  CREATE UNIQUE INDEX IF NOT EXISTS one_end_per_clock ON chimes (clock_id) WHERE kind = 'end';
`;

type ClockRow = { id: number; name: string };

export function openStore(path: string) {
  const db = new Database(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);

  const ended = "(SELECT clock_id FROM chimes WHERE kind = 'end')";

  const selectOpen = db.query<ClockRow, []>(`SELECT id, name FROM clocks WHERE id NOT IN ${ended}`);
  const selectOpenById = db.query<ClockRow, [number]>(`SELECT id, name FROM clocks WHERE id = ? AND id NOT IN ${ended}`);
  const selectClosed = db.query<ClockRow, []>(`SELECT id, name FROM clocks WHERE id IN ${ended}`);
  const selectChimes = db.query<Chime, [number]>("SELECT kind, at FROM chimes WHERE clock_id = ? ORDER BY at, id");
  const insertClock = db.query<never, [string]>("INSERT INTO clocks (name) VALUES (?)");
  const insertChime = db.query<never, [number, Chime["kind"], number]>(
    "INSERT INTO chimes (clock_id, kind, at) VALUES (?, ?, ?)",
  );

  const toClock = ({ id, name }: ClockRow) => new Clock(id, name, selectChimes.all(id));
  const newestFirst = (when: (clock: Clock) => number) => (a: Clock, b: Clock) => when(b) - when(a) || b.id - a.id;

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
      insertChime.run(clock.id, beginning.kind, beginning.at);
      return clock;
    }),

    chime(clock: Clock, chime: Chime): Clock {
      insertChime.run(clock.id, chime.kind, chime.at);
      return clock.chime(chime);
    },
  };
}
