import { Database } from "bun:sqlite";
import { type Alarm, Clock, type Mark, type Marker, type Reminder, type Saved } from "./clock";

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

  CREATE TABLE IF NOT EXISTS alarms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS reminders (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      INTEGER NOT NULL,
    message TEXT    NOT NULL
  ) STRICT;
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
  const selectChimes = db.query<Mark, [number]>("SELECT kind, at FROM chimes WHERE clock_id = ? ORDER BY at, id");
  const insertClock = db.query<never, [string]>("INSERT INTO clocks (name) VALUES (?)");
  const insertChime = db.query<never, [number, Mark["kind"], number]>(
    "INSERT INTO chimes (clock_id, kind, at) VALUES (?, ?, ?)",
  );

  const selectAlarms = db.query<Saved<Alarm>, []>("SELECT id, 'alarm' AS kind, at FROM alarms ORDER BY at, id");
  const insertAlarm = db.query<never, [number]>("INSERT INTO alarms (at) VALUES (?)");
  const selectReminders = db.query<Saved<Reminder>, []>(
    "SELECT id, 'reminder' AS kind, at, message FROM reminders ORDER BY at, id",
  );
  const insertReminder = db.query<never, [number, string]>("INSERT INTO reminders (at, message) VALUES (?, ?)");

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

    chime(clock: Clock, mark: Mark): Clock {
      insertChime.run(clock.id, mark.kind, mark.at);
      return clock.chime(mark);
    },

    /** Every alarm, soonest first. */
    listAlarms: (): Saved<Alarm>[] => selectAlarms.all(),

    /** Every reminder, soonest first. */
    listReminders: (): Saved<Reminder>[] => selectReminders.all(),

    setAlarm(alarm: Alarm): Saved<Alarm> {
      const { lastInsertRowid } = insertAlarm.run(alarm.at);
      return { ...alarm, id: Number(lastInsertRowid) };
    },

    setReminder(reminder: Reminder): Saved<Reminder> {
      const { lastInsertRowid } = insertReminder.run(reminder.at, reminder.message);
      return { ...reminder, id: Number(lastInsertRowid) };
    },
  };
}
