import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import type { ClosedTrackerView, OpenTrackerView, TimeView, ValidationFailure } from "../src/schemas";
import { openStore } from "../src/store";
import { DAY_MS, toIso } from "../src/time";

const T0 = Date.parse("2026-06-15T12:00:00.000Z");
const SECOND = 1000;

let now = T0;
let app = createApp(openStore(":memory:"), () => now);

beforeEach(() => {
  now = T0;
  app = createApp(openStore(":memory:"), () => now);
});

async function call<Body>(method: "GET" | "POST", path: string, payload?: unknown) {
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      ...(payload === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }),
    }),
  );
  return { status: response.status, body: (await response.json()) as Body };
}

const get = <Body>(path: string) => call<Body>("GET", path);
const post = <Body>(path: string, payload?: unknown) => call<Body>("POST", path, payload);

/** Asserts a 422 and returns the paths of the reported issues. */
async function rejected(path: string, payload?: unknown) {
  const { status, body } = await post<ValidationFailure>(path, payload);
  expect(status).toBe(422);
  expect(body.error).toBe("validation_failed");
  expect(body.issues.length).toBeGreaterThan(0);
  return body.issues.map((issue) => issue.path);
}

async function createTracker(payload: object = { name: "Morning run" }) {
  const { status, body } = await post<OpenTrackerView>("/trackers", payload);
  expect(status).toBe(201);
  return body;
}

describe("GET /time", () => {
  test("shows the current time", async () => {
    const { status, body } = await get<TimeView>("/time");
    expect(status).toBe(200);
    expect(body).toEqual({ now: "2026-06-15T12:00:00.000Z", epochMs: T0 });
  });
});

describe("POST /trackers", () => {
  test("starts now by default", async () => {
    expect(await createTracker({ name: "  Morning run  " })).toEqual({
      id: 1,
      name: "Morning run",
      status: "running",
      startedAt: toIso(T0),
      elapsedMs: 0,
      laps: [],
      alarms: [],
      reminders: [],
    });
  });

  test("accepts a start anywhere within one day either side of now", async () => {
    const past = await createTracker({ name: "Earliest", startedAt: toIso(T0 - DAY_MS) });
    expect(past).toMatchObject({ status: "running", elapsedMs: DAY_MS });

    const future = await createTracker({ name: "Latest", startedAt: "2026-06-16T14:00:00+02:00" });
    expect(future).toMatchObject({ status: "scheduled", startedAt: toIso(T0 + DAY_MS), elapsedMs: 0 });
  });

  test("rejects a start more than one day from now", async () => {
    expect(await rejected("/trackers", { name: "Too early", startedAt: toIso(T0 - DAY_MS - 1) })).toEqual(["startedAt"]);
    expect(await rejected("/trackers", { name: "Too late", startedAt: toIso(T0 + DAY_MS + 1) })).toEqual(["startedAt"]);
  });

  test("requires a name", async () => {
    expect(await rejected("/trackers", {})).toEqual(["name"]);
    expect(await rejected("/trackers", { name: "   " })).toEqual(["name"]);
    expect(await rejected("/trackers", { name: "x".repeat(81) })).toEqual(["name"]);
    expect(await rejected("/trackers")).toEqual(["root"]);
  });

  test("rejects malformed times and unknown fields", async () => {
    expect(await rejected("/trackers", { name: "No offset", startedAt: "2026-06-15T12:00:00" })).toEqual(["startedAt"]);
    expect(await rejected("/trackers", { name: "Epoch", startedAt: T0 })).toEqual(["startedAt"]);
    expect(await rejected("/trackers", { name: "Null", startedAt: null })).toEqual(["startedAt"]);
    expect(await rejected("/trackers", { name: "Typo", startAt: toIso(T0) })).toEqual(["root"]);
  });
});

describe("POST /laps", () => {
  test("adds a lap now by default, with split and total times", async () => {
    const { id } = await createTracker();

    now = T0 + 90 * SECOND;
    await post("/laps", { trackerId: id });
    now = T0 + 150 * SECOND;
    const { status, body } = await post<OpenTrackerView>("/laps", { trackerId: id });

    expect(status).toBe(201);
    expect(body.laps).toEqual([
      { number: 1, at: toIso(T0 + 90 * SECOND), splitMs: 90 * SECOND, totalMs: 90 * SECOND },
      { number: 2, at: toIso(T0 + 150 * SECOND), splitMs: 60 * SECOND, totalMs: 150 * SECOND },
    ]);
  });

  test("accepts any time after the last entry, however far ahead", async () => {
    const { id } = await createTracker();

    const first = await post<OpenTrackerView>("/laps", { trackerId: id, at: toIso(T0 + 1) });
    expect(first.status).toBe(201);

    const distant = await post<OpenTrackerView>("/laps", { trackerId: id, at: "9999-12-31T23:59:59.999Z" });
    expect(distant.status).toBe(201);
    expect(distant.body.laps).toHaveLength(2);
  });

  test("slots a lap in anywhere: between entries, on top of one, or before the start", async () => {
    const { id } = await createTracker();
    await post("/laps", { trackerId: id, at: toIso(T0 + 30 * SECOND) });
    await post("/laps", { trackerId: id, at: toIso(T0 + 10 * SECOND) });
    await post("/laps", { trackerId: id, at: toIso(T0 + 10 * SECOND) });

    const between = await post<OpenTrackerView>("/laps", { trackerId: id }); // now === start
    expect(between.status).toBe(201);
    expect(between.body.startedAt).toBe(toIso(T0));
    expect(between.body.laps.map((lap) => [lap.number, lap.splitMs, lap.totalMs])).toEqual([
      [1, 0, 0],
      [2, 10 * SECOND, 10 * SECOND],
      [3, 0, 10 * SECOND],
      [4, 20 * SECOND, 30 * SECOND],
    ]);

    // An earlier marker becomes the new beginning; the old start is then the first lap.
    const earlier = await post<OpenTrackerView>("/laps", { trackerId: id, at: toIso(T0 - 5 * SECOND) });
    expect(earlier.status).toBe(201);
    expect(earlier.body).toMatchObject({ startedAt: toIso(T0 - 5 * SECOND), elapsedMs: 5 * SECOND });
    expect(earlier.body.laps[0]).toEqual({ number: 1, at: toIso(T0), splitMs: 5 * SECOND, totalMs: 5 * SECOND });
    expect(earlier.body.laps).toHaveLength(5);
  });

  test("rejects a time that cannot be written back as a four-digit-year ISO date", async () => {
    const { id } = await createTracker();
    expect(await rejected("/laps", { trackerId: id, at: "9999-12-31T23:59:59-01:00" })).toEqual(["at"]);
  });

  test("rejects unknown, closed and malformed tracker ids", async () => {
    const { id } = await createTracker();
    now = T0 + SECOND;
    await post("/closures", { trackerId: id });

    expect(await rejected("/laps", { trackerId: id })).toEqual(["trackerId"]);
    expect(await rejected("/laps", { trackerId: 999 })).toEqual(["trackerId"]);
    expect(await rejected("/laps", { trackerId: "1" })).toEqual(["trackerId"]);
    expect(await rejected("/laps", { trackerId: 1.5 })).toEqual(["trackerId"]);
    expect(await rejected("/laps", {})).toEqual(["trackerId"]);
  });
});

describe("POST /closures", () => {
  test("closes a tracker now", async () => {
    const { id } = await createTracker();
    now = T0 + 60 * SECOND;
    await post("/laps", { trackerId: id });
    now = T0 + 100 * SECOND;

    const { status, body } = await post<ClosedTrackerView>("/closures", { trackerId: id });
    expect(status).toBe(201);
    expect(body).toEqual({
      id,
      name: "Morning run",
      status: "closed",
      startedAt: toIso(T0),
      closedAt: toIso(T0 + 100 * SECOND),
      durationMs: 100 * SECOND,
      laps: [{ number: 1, at: toIso(T0 + 60 * SECOND), splitMs: 60 * SECOND, totalMs: 60 * SECOND }],
      alarms: [],
      reminders: [],
    });
  });

  test("closes at a given time strictly after the last entry", async () => {
    const { id } = await createTracker();
    await post("/laps", { trackerId: id, at: toIso(T0 + 60 * SECOND) });

    expect(await rejected("/closures", { trackerId: id })).toEqual(["at"]); // now is before the last lap
    expect(await rejected("/closures", { trackerId: id, at: toIso(T0 + 60 * SECOND) })).toEqual(["at"]);

    const { status, body } = await post<ClosedTrackerView>("/closures", { trackerId: id, at: toIso(T0 + 60 * SECOND + 1) });
    expect(status).toBe(201);
    expect(body).toMatchObject({ closedAt: toIso(T0 + 60 * SECOND + 1), durationMs: 60 * SECOND + 1 });
    expect(body.laps).toHaveLength(1);
  });

  test("cannot close a tracker at the very instant it began", async () => {
    const { id } = await createTracker();
    expect(await rejected("/closures", { trackerId: id })).toEqual(["at"]);
  });

  test("rejects closing twice, and unknown trackers", async () => {
    const { id } = await createTracker();
    now = T0 + SECOND;
    await post("/closures", { trackerId: id });
    expect(await rejected("/closures", { trackerId: id })).toEqual(["trackerId"]);
    expect(await rejected("/closures", { trackerId: 999 })).toEqual(["trackerId"]);
  });
});

describe("GET /trackers/open and /trackers/closed", () => {
  test("lists each tracker under its current state", async () => {
    const run = await createTracker({ name: "Run" });
    const swim = await createTracker({ name: "Swim", startedAt: toIso(T0 + 3600 * SECOND) });
    now = T0 + 30 * SECOND;
    await post("/laps", { trackerId: run.id });

    const before = await get<OpenTrackerView[]>("/trackers/open");
    expect(before.status).toBe(200);
    expect(before.body.map(({ name, status, elapsedMs, laps }) => [name, status, elapsedMs, laps.length])).toEqual([
      ["Swim", "scheduled", 0, 0],
      ["Run", "running", 30 * SECOND, 1],
    ]);
    expect((await get<ClosedTrackerView[]>("/trackers/closed")).body).toEqual([]);

    now = T0 + 45 * SECOND;
    await post("/closures", { trackerId: run.id });

    const open = await get<OpenTrackerView[]>("/trackers/open");
    expect(open.body.map((tracker) => tracker.id)).toEqual([swim.id]);

    const closed = await get<ClosedTrackerView[]>("/trackers/closed");
    expect(closed.status).toBe(200);
    expect(closed.body).toHaveLength(1);
    expect(closed.body[0]).toMatchObject({ id: run.id, status: "closed", durationMs: 45 * SECOND });
    expect(closed.body[0]?.laps).toHaveLength(1);
  });
});

describe("POST /alarms", () => {
  test("sets an alarm on a tracker for a future instant", async () => {
    const { id } = await createTracker();
    const { status, body } = await post<OpenTrackerView>("/alarms", { trackerId: id, at: "2026-06-15T14:30:00+02:00" });
    expect(status).toBe(201);
    expect(body).toEqual({
      id,
      name: "Morning run",
      status: "running",
      startedAt: toIso(T0),
      elapsedMs: 0,
      laps: [],
      alarms: [{ at: "2026-06-15T12:30:00.000Z" }],
      reminders: [],
    });
  });

  test("accepts the first instant after now, and nothing sooner", async () => {
    const { id } = await createTracker();
    expect((await post("/alarms", { trackerId: id, at: toIso(T0 + 1) })).status).toBe(201);
    expect(await rejected("/alarms", { trackerId: id, at: toIso(T0) })).toEqual(["at"]);
    expect(await rejected("/alarms", { trackerId: id, at: toIso(T0 - SECOND) })).toEqual(["at"]);
  });

  test("requires an open tracker, a well-formed time, and nothing else", async () => {
    const { id } = await createTracker();
    const at = toIso(T0 + SECOND);
    expect(await rejected("/alarms")).toEqual(["root"]);
    expect(await rejected("/alarms", { trackerId: id })).toEqual(["at"]);
    expect(await rejected("/alarms", { at })).toEqual(["trackerId"]);
    expect(await rejected("/alarms", { trackerId: 999, at })).toEqual(["trackerId"]);
    expect(await rejected("/alarms", { trackerId: id, at: "tomorrow" })).toEqual(["at"]);
    expect(await rejected("/alarms", { trackerId: id, at: "2026-06-16T12:00:00" })).toEqual(["at"]);
    expect(await rejected("/alarms", { trackerId: id, at: T0 + SECOND })).toEqual(["at"]);
    expect(await rejected("/alarms", { trackerId: id, at, message: "Stretch" })).toEqual(["root"]);

    now = T0 + SECOND;
    await post("/closures", { trackerId: id });
    expect(await rejected("/alarms", { trackerId: id, at: toIso(T0 + DAY_MS) })).toEqual(["trackerId"]);
  });

  test("keeps alarms in time order, apart from laps and the start", async () => {
    const { id } = await createTracker({ name: "Evening run", startedAt: toIso(T0 + 3600 * SECOND) });
    await post("/alarms", { trackerId: id, at: toIso(T0 + 7200 * SECOND) });
    // Earlier than the tracker's scheduled start: the start stays where it is.
    await post("/alarms", { trackerId: id, at: toIso(T0 + 1800 * SECOND) });

    now = T0 + 3660 * SECOND;
    const { body } = await post<OpenTrackerView>("/laps", { trackerId: id });
    expect(body.startedAt).toBe(toIso(T0 + 3600 * SECOND));
    expect(body.laps).toEqual([{ number: 1, at: toIso(now), splitMs: 60 * SECOND, totalMs: 60 * SECOND }]);
    expect(body.alarms).toEqual([{ at: toIso(T0 + 1800 * SECOND) }, { at: toIso(T0 + 7200 * SECOND) }]);
  });
});

describe("POST /reminders", () => {
  test("sets a reminder on a tracker for a future instant", async () => {
    const { id } = await createTracker();
    const at = toIso(T0 + 365 * DAY_MS);
    const { status, body } = await post<OpenTrackerView>("/reminders", {
      trackerId: id,
      at,
      message: "  Renew passport  ",
    });
    expect(status).toBe(201);
    expect(body.reminders).toEqual([{ at, message: "Renew passport" }]);
    expect(body.alarms).toEqual([]);
    expect(body.laps).toEqual([]);
  });

  test("rejects times that are not in the future, and trackers that are not open", async () => {
    const { id } = await createTracker();
    expect(await rejected("/reminders", { trackerId: id, at: toIso(T0), message: "Stretch" })).toEqual(["at"]);
    expect(await rejected("/reminders", { trackerId: id, at: toIso(T0 - DAY_MS), message: "Stretch" })).toEqual(["at"]);
    expect(await rejected("/reminders", { trackerId: 999, at: toIso(T0 + SECOND), message: "Stretch" })).toEqual([
      "trackerId",
    ]);
  });

  test("requires a message of sensible length", async () => {
    const { id } = await createTracker();
    const at = toIso(T0 + SECOND);
    expect(await rejected("/reminders", { trackerId: id, at })).toEqual(["message"]);
    expect(await rejected("/reminders", { trackerId: id, at, message: "   " })).toEqual(["message"]);
    expect(await rejected("/reminders", { trackerId: id, at, message: "x".repeat(201) })).toEqual(["message"]);
    expect(await rejected("/reminders", { trackerId: id, at, message: 7 })).toEqual(["message"]);
    expect((await post("/reminders", { trackerId: id, at, message: "x".repeat(200) })).status).toBe(201);
    expect(await rejected("/reminders", { trackerId: id, at, message: "Stretch", name: "x" })).toEqual(["root"]);
  });
});

describe("alarms and reminders on a tracker's timeline", () => {
  test("a tracker cannot be closed before its last alarm or reminder", async () => {
    const { id } = await createTracker();
    await post("/alarms", { trackerId: id, at: toIso(T0 + 60 * SECOND) });
    await post("/reminders", { trackerId: id, at: toIso(T0 + 120 * SECOND), message: "Stretch" });

    now = T0 + 90 * SECOND;
    expect(await rejected("/closures", { trackerId: id })).toEqual(["at"]);
    expect(await rejected("/closures", { trackerId: id, at: toIso(T0 + 120 * SECOND) })).toEqual(["at"]);

    now = T0 + 121 * SECOND;
    const { status, body } = await post<ClosedTrackerView>("/closures", { trackerId: id });
    expect(status).toBe(201);
    expect(body).toMatchObject({ status: "closed", closedAt: toIso(now), durationMs: 121 * SECOND, laps: [] });
  });

  test("open and closed listings carry each tracker's alarms and reminders", async () => {
    const run = await createTracker({ name: "Run" });
    const swim = await createTracker({ name: "Swim" });
    await post("/alarms", { trackerId: run.id, at: toIso(T0 + 30 * SECOND) });
    await post("/reminders", { trackerId: run.id, at: toIso(T0 + 10 * SECOND), message: "Drink" });
    await post("/reminders", { trackerId: swim.id, at: toIso(T0 + 20 * SECOND), message: "Turn" });

    // Listed by start, newest first — an alarm set for before a scheduled start changes nothing.
    const ride = await createTracker({ name: "Ride", startedAt: toIso(T0 + 3600 * SECOND) });
    await post("/alarms", { trackerId: ride.id, at: toIso(T0 + 5 * SECOND) });

    const open = await get<OpenTrackerView[]>("/trackers/open");
    expect(open.body.map(({ name, alarms, reminders }) => [name, alarms.length, reminders.length])).toEqual([
      ["Ride", 1, 0],
      ["Swim", 0, 1],
      ["Run", 1, 1],
    ]);

    await post("/closures", { trackerId: run.id, at: toIso(T0 + 31 * SECOND) });
    const closed = await get<ClosedTrackerView[]>("/trackers/closed");
    expect(closed.body).toHaveLength(1);
    expect(closed.body[0]).toMatchObject({
      id: run.id,
      closedAt: toIso(T0 + 31 * SECOND),
      alarms: [{ at: toIso(T0 + 30 * SECOND) }],
      reminders: [{ at: toIso(T0 + 10 * SECOND), message: "Drink" }],
    });
  });
});

describe("openStore", () => {
  test("refuses a database file laid out by another version", () => {
    const path = join(tmpdir(), `lap-tracker-${crypto.randomUUID()}.sqlite`);
    const stale = new Database(path);
    stale.exec("CREATE TABLE trackers (id INTEGER PRIMARY KEY)");
    stale.close();

    expect(() => openStore(path)).toThrow("different version");
  });

  test("reopens a database file it created", async () => {
    const path = join(tmpdir(), `lap-tracker-${crypto.randomUUID()}.sqlite`);
    const first = createApp(openStore(path), () => T0);
    await first.handle(
      new Request("http://localhost/trackers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Kept" }),
      }),
    );

    expect(openStore(path).listOpen().map((clock) => clock.name)).toEqual(["Kept"]);
  });
});
