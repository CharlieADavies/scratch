import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { reminder, Timekeeper } from "../src/clock";
import type { ClockView, TimekeeperView, TimepieceView, ValidationFailure } from "../src/schemas";
import { openStore } from "../src/store";
import { DAY_MS, toIso } from "../src/time";

const T0 = Date.parse("2026-06-15T12:00:00.000Z");
const SECOND = 1000;

let now = T0;
const time = () => now;
let app = createApp(openStore(":memory:", time), time);

beforeEach(() => {
  now = T0;
  app = createApp(openStore(":memory:", time), time);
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

/** Asserts a 201 and returns the timepiece. */
async function post(path: string, payload?: unknown) {
  const { status, body } = await call<TimepieceView>("POST", path, payload);
  expect(status).toBe(201);
  return body;
}

/** Asserts a 422 and returns the paths of the reported issues. */
async function rejected(path: string, payload?: unknown) {
  const { status, body } = await call<ValidationFailure>("POST", path, payload);
  expect(status).toBe(422);
  expect(body.error).toBe("validation_failed");
  expect(body.issues.length).toBeGreaterThan(0);
  return body.issues.map((issue) => issue.path);
}

/** The ids of the timepieces the timekeeper shows at `path`, sorted. */
async function shown(path: string) {
  const { status, body } = await get<TimekeeperView>(path);
  expect(status).toBe(200);
  return Object.keys(body.timepieces).sort();
}

const at = (offsetMs: number) => toIso(T0 + offsetMs);
const markerAt = (offsetMs: number) => ({ kind: "marker" as const, at: at(offsetMs) });

describe("GET /time", () => {
  test("shows the current time on the timekeeper's clock", async () => {
    const { status, body } = await get<ClockView>("/time");
    expect(status).toBe(200);
    expect(body).toEqual({ id: "timekeeper", name: "Timekeeper", now: "2026-06-15T12:00:00.000Z" });
  });
});

describe("POST /stopwatch/start", () => {
  test("begins now by default, named after its id", async () => {
    expect(await post("/stopwatch/start", { timepieceId: "morning-run" })).toEqual({
      id: "morning-run",
      name: "morning-run",
      now: at(0),
      status: "running",
      marks: [markerAt(0)],
    });
  });

  test("takes a name", async () => {
    const run = await post("/stopwatch/start", { timepieceId: "run", name: "  Morning run  " });
    expect(run).toMatchObject({ id: "run", name: "Morning run" });

    expect(await rejected("/stopwatch/start", { timepieceId: "a", name: "   " })).toEqual(["name"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", name: "x".repeat(81) })).toEqual(["name"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", name: 7 })).toEqual(["name"]);
    await post("/stopwatch/start", { timepieceId: "a", name: "x".repeat(80) });
  });

  test("accepts a beginning anywhere within one day either side of now", async () => {
    const past = await post("/stopwatch/start", { timepieceId: "earliest", time: at(-DAY_MS) });
    expect(past).toMatchObject({ status: "running", marks: [markerAt(-DAY_MS)] });

    const future = await post("/stopwatch/start", { timepieceId: "latest", time: "2026-06-16T14:00:00+02:00" });
    expect(future).toMatchObject({ status: "scheduled", marks: [markerAt(DAY_MS)] });
  });

  test("rejects a beginning more than one day from now", async () => {
    expect(await rejected("/stopwatch/start", { timepieceId: "a", time: at(-DAY_MS - 1) })).toEqual(["time"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", time: at(DAY_MS + 1) })).toEqual(["time"]);
  });

  test("requires a well-formed id", async () => {
    expect(await rejected("/stopwatch/start", {})).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "" })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "Morning Run" })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "-run" })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "x".repeat(41) })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/start", { timepieceId: 1 })).toEqual(["timepieceId"]);
    await post("/stopwatch/start", { timepieceId: "x".repeat(40) });
    await post("/stopwatch/start", { timepieceId: "5k-run-2" });
  });

  test("rejects an id already in use, by an active or a closed timepiece", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    expect(await rejected("/stopwatch/start", { timepieceId: "run" })).toEqual(["timepieceId"]);

    now += SECOND;
    await post("/stopwatch/end", { timepieceId: "run" });
    expect(await rejected("/stopwatch/start", { timepieceId: "run" })).toEqual(["timepieceId"]);
  });

  test("rejects malformed times, unknown fields and missing bodies", async () => {
    expect(await rejected("/stopwatch/start", { timepieceId: "a", time: "yesterday" })).toEqual(["time"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", time: "2026-06-15T12:00:00" })).toEqual(["time"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", time: T0 })).toEqual(["time"]);
    expect(await rejected("/stopwatch/start", { timepieceId: "a", startedAt: at(0) })).toEqual(["root"]);
    expect(await rejected("/stopwatch/start")).toEqual(["root"]);
    expect(await shown("/timekeeper/all")).toEqual([]);
  });
});

describe("POST /stopwatch/lap", () => {
  test("adds a lap now by default", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    now += 90 * SECOND;
    const run = await post("/stopwatch/lap", { timepieceId: "run" });
    expect(run).toMatchObject({ now: at(90 * SECOND), status: "running", marks: [markerAt(0), markerAt(90 * SECOND)] });
  });

  test("places a lap at any instant, keeping the marks in time order", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    await post("/stopwatch/lap", { timepieceId: "run", time: at(60 * SECOND) });
    await post("/stopwatch/lap", { timepieceId: "run", time: at(30 * SECOND) });
    await post("/stopwatch/lap", { timepieceId: "run", time: at(60 * SECOND) });

    // A marker before the beginning becomes the new beginning.
    const run = await post("/stopwatch/lap", { timepieceId: "run", time: at(-10 * DAY_MS) });
    expect(run.marks).toEqual([
      markerAt(-10 * DAY_MS),
      markerAt(0),
      markerAt(30 * SECOND),
      markerAt(60 * SECOND),
      markerAt(60 * SECOND),
    ]);
  });

  test("turns a scheduled timepiece into a running one when a lap lands in the past", async () => {
    const scheduled = await post("/stopwatch/start", { timepieceId: "run", time: at(3600 * SECOND) });
    expect(scheduled.status).toBe("scheduled");
    expect((await post("/stopwatch/lap", { timepieceId: "run" })).status).toBe("running");
  });

  test("requires an active timepiece and a well-formed time", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    expect(await rejected("/stopwatch/lap", { timepieceId: "swim" })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/lap", { timepieceId: "Run" })).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/lap", {})).toEqual(["timepieceId"]);
    expect(await rejected("/stopwatch/lap", { timepieceId: "run", time: "soon" })).toEqual(["time"]);
    expect(await rejected("/stopwatch/lap", { timepieceId: "run", at: at(SECOND) })).toEqual(["root"]);

    now += SECOND;
    await post("/stopwatch/end", { timepieceId: "run" });
    expect(await rejected("/stopwatch/lap", { timepieceId: "run" })).toEqual(["timepieceId"]);
  });
});

describe("POST /stopwatch/end", () => {
  test("closes the timepiece now by default", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    now += 60 * SECOND;
    await post("/stopwatch/lap", { timepieceId: "run" });
    now += 30 * SECOND;

    expect(await post("/stopwatch/end", { timepieceId: "run" })).toEqual({
      id: "run",
      name: "run",
      now: at(90 * SECOND),
      status: "closed",
      marks: [markerAt(0), markerAt(60 * SECOND), { kind: "end", at: at(90 * SECOND) }],
    });
  });

  test("must be strictly later than every chime on the timepiece", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    await post("/stopwatch/lap", { timepieceId: "run", time: at(60 * SECOND) });

    expect(await rejected("/stopwatch/end", { timepieceId: "run" })).toEqual(["time"]);
    expect(await rejected("/stopwatch/end", { timepieceId: "run", time: at(60 * SECOND) })).toEqual(["time"]);
    expect(await rejected("/stopwatch/end", { timepieceId: "run", time: at(59 * SECOND) })).toEqual(["time"]);

    const run = await post("/stopwatch/end", { timepieceId: "run", time: at(60 * SECOND + 1) });
    expect(run.status).toBe("closed");
  });

  test("cannot come before an alarm or reminder still on the timepiece", async () => {
    await post("/stopwatch/start", { timepieceId: "run" });
    await post("/alarm/add", { timepieceId: "run", time: at(60 * SECOND) });
    await post("/reminder/add", { timepieceId: "run", time: at(120 * SECOND), text: "Stretch" });

    now = T0 + 90 * SECOND;
    expect(await rejected("/stopwatch/end", { timepieceId: "run" })).toEqual(["time"]);
    expect(await rejected("/stopwatch/end", { timepieceId: "run", time: at(120 * SECOND) })).toEqual(["time"]);

    now = T0 + 121 * SECOND;
    expect((await post("/stopwatch/end", { timepieceId: "run" })).status).toBe("closed");
  });

  test("requires an active timepiece: a closed one takes nothing more", async () => {
    expect(await rejected("/stopwatch/end", { timepieceId: "run" })).toEqual(["timepieceId"]);

    await post("/stopwatch/start", { timepieceId: "run" });
    now += SECOND;
    await post("/stopwatch/end", { timepieceId: "run" });
    now += SECOND;

    const later = at(3600 * SECOND);
    expect(await rejected("/stopwatch/end", { timepieceId: "run" })).toEqual(["timepieceId"]);
    expect(await rejected("/alarm/add", { timepieceId: "run", time: later })).toEqual(["timepieceId"]);
    expect(await rejected("/reminder/add", { timepieceId: "run", time: later, text: "x" })).toEqual(["timepieceId"]);
  });
});

describe("POST /alarm/add", () => {
  test("goes to the alarm clock by default, starting it on the first alarm", async () => {
    const first = await post("/alarm/add", { time: at(3600 * SECOND) });
    expect(first).toEqual({
      id: "alarm-clock",
      name: "alarm-clock",
      now: at(0),
      status: "running",
      marks: [markerAt(0), { kind: "alarm", at: at(3600 * SECOND) }],
    });

    now += SECOND;
    const second = await post("/alarm/add", { time: "2026-06-15T14:30:00+02:00" });
    expect(second.marks).toEqual([
      markerAt(0),
      { kind: "alarm", at: at(1800 * SECOND) },
      { kind: "alarm", at: at(3600 * SECOND) },
    ]);
    expect(await shown("/timekeeper")).toEqual(["alarm-clock"]);
  });

  test("goes on any active timepiece that is named, or starts one with that id", async () => {
    await post("/stopwatch/start", { timepieceId: "run", name: "Morning run" });
    const run = await post("/alarm/add", { timepieceId: "run", time: at(60 * SECOND) });
    expect(run).toMatchObject({ name: "Morning run", marks: [markerAt(0), { kind: "alarm", at: at(60 * SECOND) }] });

    now += SECOND;
    const oven = await post("/alarm/add", { timepieceId: "oven", time: at(60 * SECOND) });
    expect(oven).toMatchObject({ id: "oven", marks: [markerAt(SECOND), { kind: "alarm", at: at(60 * SECOND) }] });
    expect(await shown("/timekeeper")).toEqual(["oven", "run"]);
  });

  test("leaves a scheduled beginning where it is when set for before then", async () => {
    await post("/stopwatch/start", { timepieceId: "run", time: at(3600 * SECOND) });
    const run = await post("/alarm/add", { timepieceId: "run", time: at(60 * SECOND) });
    expect(run.status).toBe("scheduled");
    expect(run.marks).toEqual([{ kind: "alarm", at: at(60 * SECOND) }, markerAt(3600 * SECOND)]);
  });

  test("requires a time strictly in the future", async () => {
    expect(await rejected("/alarm/add", {})).toEqual(["time"]);
    expect(await rejected("/alarm/add", { time: at(0) })).toEqual(["time"]);
    expect(await rejected("/alarm/add", { time: at(-SECOND) })).toEqual(["time"]);
    expect(await rejected("/alarm/add", { time: "tomorrow" })).toEqual(["time"]);
    expect(await shown("/timekeeper/all")).toEqual([]);
    await post("/alarm/add", { time: at(1) });
  });

  test("rejects malformed ids and unknown fields", async () => {
    const time = at(SECOND);
    expect(await rejected("/alarm/add", { timepieceId: "Alarm Clock", time })).toEqual(["timepieceId"]);
    expect(await rejected("/alarm/add", { time, text: "Wake up" })).toEqual(["root"]);
    expect(await rejected("/alarm/add")).toEqual(["root"]);
  });
});

describe("POST /reminder/add", () => {
  test("goes to the reminders timepiece by default, starting it on the first reminder", async () => {
    const first = await post("/reminder/add", { time: at(365 * DAY_MS), text: "  Renew passport  " });
    expect(first).toEqual({
      id: "reminders",
      name: "reminders",
      now: at(0),
      status: "running",
      marks: [markerAt(0), { kind: "reminder", at: at(365 * DAY_MS), text: "Renew passport" }],
    });

    const second = await post("/reminder/add", { time: at(DAY_MS), text: "Water the plants" });
    expect(second.marks).toEqual([
      markerAt(0),
      { kind: "reminder", at: at(DAY_MS), text: "Water the plants" },
      { kind: "reminder", at: at(365 * DAY_MS), text: "Renew passport" },
    ]);
  });

  test("goes on any active timepiece that is named, alongside its other chimes", async () => {
    await post("/alarm/add", { time: at(60 * SECOND) });
    const alarmClock = await post("/reminder/add", { timepieceId: "alarm-clock", time: at(30 * SECOND), text: "Soon" });
    expect(alarmClock.marks).toEqual([
      markerAt(0),
      { kind: "reminder", at: at(30 * SECOND), text: "Soon" },
      { kind: "alarm", at: at(60 * SECOND) },
    ]);
  });

  test("requires a future time and text of sensible length", async () => {
    const time = at(SECOND);
    expect(await rejected("/reminder/add", { time: at(0), text: "Stretch" })).toEqual(["time"]);
    expect(await rejected("/reminder/add", { text: "Stretch" })).toEqual(["time"]);
    expect(await rejected("/reminder/add", { time })).toEqual(["text"]);
    expect(await rejected("/reminder/add", { time, text: "   " })).toEqual(["text"]);
    expect(await rejected("/reminder/add", { time, text: "x".repeat(201) })).toEqual(["text"]);
    expect(await rejected("/reminder/add", { time, text: 7 })).toEqual(["text"]);
    expect(await rejected("/reminder/add", { time, text: "Stretch", message: "x" })).toEqual(["root"]);
    expect(await shown("/timekeeper/all")).toEqual([]);
    await post("/reminder/add", { time, text: "x".repeat(200) });
  });
});

describe("GET /timekeeper", () => {
  beforeEach(async () => {
    await post("/stopwatch/start", { timepieceId: "done", time: at(-60 * SECOND) });
    await post("/stopwatch/end", { timepieceId: "done" });
    await post("/stopwatch/start", { timepieceId: "run", name: "Morning run" });
    await post("/stopwatch/start", { timepieceId: "later", time: at(3600 * SECOND) });
    await post("/alarm/add", { time: at(60 * SECOND) });
    now += 10 * SECOND;
  });

  test("shows the active timepieces, keyed by id", async () => {
    const { status, body } = await get<TimekeeperView>("/timekeeper");
    expect(status).toBe(200);
    expect(body).toEqual({
      id: "timekeeper",
      name: "Timekeeper",
      now: at(10 * SECOND),
      timepieces: {
        later: { id: "later", name: "later", now: at(10 * SECOND), status: "scheduled", marks: [markerAt(3600 * SECOND)] },
        run: { id: "run", name: "Morning run", now: at(10 * SECOND), status: "running", marks: [markerAt(0)] },
        "alarm-clock": {
          id: "alarm-clock",
          name: "alarm-clock",
          now: at(10 * SECOND),
          status: "running",
          marks: [markerAt(0), { kind: "alarm", at: at(60 * SECOND) }],
        },
      },
    });
  });

  test("a trailer narrows or widens the set", async () => {
    expect(await shown("/timekeeper")).toEqual(["alarm-clock", "later", "run"]);
    expect(await shown("/timekeeper/scheduled")).toEqual(["later"]);
    expect(await shown("/timekeeper/running")).toEqual(["alarm-clock", "run"]);
    expect(await shown("/timekeeper/closed")).toEqual(["done"]);
    expect(await shown("/timekeeper/all")).toEqual(["alarm-clock", "done", "later", "run"]);
  });

  test("reads closed timepieces back with their marks", async () => {
    const { body } = await get<TimekeeperView>("/timekeeper/closed");
    expect(body.timepieces).toEqual({
      done: {
        id: "done",
        name: "done",
        now: at(10 * SECOND),
        status: "closed",
        marks: [markerAt(-60 * SECOND), { kind: "end", at: at(0) }],
      },
    });
  });

  test("moves a timepiece between sets as time passes and as it is closed", async () => {
    now = T0 + 3600 * SECOND;
    expect(await shown("/timekeeper/scheduled")).toEqual([]);
    expect(await shown("/timekeeper/running")).toEqual(["alarm-clock", "later", "run"]);

    await post("/stopwatch/end", { timepieceId: "run" });
    expect(await shown("/timekeeper")).toEqual(["alarm-clock", "later"]);
    expect(await shown("/timekeeper/closed")).toEqual(["done", "run"]);
  });

  test("has nothing under other trailers", async () => {
    expect((await app.handle(new Request("http://localhost/timekeeper/open"))).status).toBe(404);
  });
});

describe("Timekeeper", () => {
  test("starts a reminders timepiece from one reminder or several", () => {
    const timekeeper = new Timekeeper("timekeeper", "Timekeeper", T0, new Map());
    const later = reminder(T0 + 2 * SECOND, "Later");
    const sooner = reminder(T0 + SECOND, "Sooner");

    expect(timekeeper.startReminder("reminders", later).marks).toEqual([{ kind: "marker", at: T0 }, later]);

    const several = timekeeper.startReminder("reminders", [later, sooner]);
    expect(several.marks).toEqual([{ kind: "marker", at: T0 }, sooner, later]);
    expect(several.beginning()).toEqual({ kind: "marker", at: T0 });
    expect(several.end()).toEqual(later);
    expect(several.status()).toBe("running");
  });
});

describe("openStore", () => {
  const temporaryPath = () => join(tmpdir(), `lap-tracker-${crypto.randomUUID()}.sqlite`);

  test("refuses a database file laid out by another version", () => {
    const path = temporaryPath();
    const stale = new Database(path);
    stale.exec("CREATE TABLE trackers (id INTEGER PRIMARY KEY)");
    stale.close();

    expect(() => openStore(path, time)).toThrow("different version");
  });

  test("reopens a database file it created", async () => {
    const path = temporaryPath();
    app = createApp(openStore(path, time), time);
    await post("/stopwatch/start", { timepieceId: "kept", name: "Kept" });
    await post("/reminder/add", { timepieceId: "kept", time: at(SECOND), text: "Still here" });

    const [kept] = openStore(path, time).find("kept");
    expect(kept?.name).toBe("Kept");
    expect(kept?.marks).toEqual([{ kind: "marker", at: T0 }, reminder(T0 + SECOND, "Still here")]);
  });
});
