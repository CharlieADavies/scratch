import { Database } from "bun:sqlite";

/** All instants are stored and passed around as integer epoch milliseconds. */
export type OpenTracker = {
  id: number;
  name: string;
  startedAt: number;
  /** Strictly ascending, all after `startedAt`. */
  lapTimes: number[];
};

export type ClosedTracker = OpenTracker & { closedAt: number };

export type Store = ReturnType<typeof openStore>;

// No nullable columns: a tracker is closed when it has a row in `closures`.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS trackers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    started_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS laps (
    tracker_id INTEGER NOT NULL REFERENCES trackers (id),
    at         INTEGER NOT NULL,
    PRIMARY KEY (tracker_id, at)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS closures (
    tracker_id INTEGER PRIMARY KEY REFERENCES trackers (id),
    closed_at  INTEGER NOT NULL
  ) STRICT;
`;

type TrackerRow = { id: number; name: string; startedAt: number };
type ClosedRow = TrackerRow & { closedAt: number };

export function openStore(path: string) {
  const db = new Database(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);

  const openColumns = "id, name, started_at AS startedAt";
  const isOpen = "id NOT IN (SELECT tracker_id FROM closures)";

  const selectOpen = db.query<TrackerRow, []>(
    `SELECT ${openColumns} FROM trackers WHERE ${isOpen} ORDER BY started_at DESC, id DESC`,
  );
  const selectOpenById = db.query<TrackerRow, [number]>(
    `SELECT ${openColumns} FROM trackers WHERE id = ? AND ${isOpen}`,
  );
  const selectClosed = db.query<ClosedRow, []>(
    `SELECT t.id, t.name, t.started_at AS startedAt, c.closed_at AS closedAt
       FROM trackers t JOIN closures c ON c.tracker_id = t.id
      ORDER BY c.closed_at DESC, t.id DESC`,
  );
  const selectLapTimes = db.query<{ at: number }, [number]>(
    "SELECT at FROM laps WHERE tracker_id = ? ORDER BY at",
  );
  const insertTracker = db.query<never, [string, number]>(
    "INSERT INTO trackers (name, started_at) VALUES (?, ?)",
  );
  const insertLap = db.query<never, [number, number]>("INSERT INTO laps (tracker_id, at) VALUES (?, ?)");
  const insertClosure = db.query<never, [number, number]>(
    "INSERT INTO closures (tracker_id, closed_at) VALUES (?, ?)",
  );

  const withLaps = <Row extends TrackerRow>(row: Row) => ({
    ...row,
    lapTimes: selectLapTimes.all(row.id).map((lap) => lap.at),
  });

  return {
    listOpen: (): OpenTracker[] => selectOpen.all().map(withLaps),

    listClosed: (): ClosedTracker[] => selectClosed.all().map(withLaps),

    /** Empty when the tracker does not exist or is closed; otherwise exactly one. */
    findOpen: (id: number): OpenTracker[] => selectOpenById.all(id).map(withLaps),

    // The writes below take already-validated input (see schemas.ts) and so have no failure cases.

    create(name: string, startedAt: number): OpenTracker {
      const { lastInsertRowid } = insertTracker.run(name, startedAt);
      return { id: Number(lastInsertRowid), name, startedAt, lapTimes: [] };
    },

    addLap(tracker: OpenTracker, at: number): OpenTracker {
      insertLap.run(tracker.id, at);
      return { ...tracker, lapTimes: [...tracker.lapTimes, at] };
    },

    close(tracker: OpenTracker, closedAt: number): ClosedTracker {
      insertClosure.run(tracker.id, closedAt);
      return { ...tracker, closedAt };
    },
  };
}
