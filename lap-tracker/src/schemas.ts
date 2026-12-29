import { z } from "zod";
import { alarm, type Chime, end, marker, reminder, type Timekeeper, type Timepiece } from "./clock";
import type { Store, Write } from "./store";
import { DAY_MS, type TimeSource, toIso } from "./time";

// ───────────────────────────── Requests ─────────────────────────────
//
// Request schemas check everything a request can get wrong — shape, time
// rules, and the state of the timepiece it names — and resolve to the
// `Write` the store can then apply unconditionally. A request that parses
// therefore always succeeds. Validation is synchronous and runs in the same
// tick as the handler, so what a schema saw in the database still holds
// when the write happens.

export const ID_MAX_LENGTH = 40;
export const NAME_MAX_LENGTH = 80;
export const TEXT_MAX_LENGTH = 200;

/** Where alarms and reminders go when the request does not name a timepiece. */
export const ALARM_CLOCK_ID = "alarm-clock";
export const REMINDERS_ID = "reminders";

// Instants outside these bounds have no four-digit-year ISO 8601 form to send back.
const MIN_INSTANT = Date.parse("0000-01-01T00:00:00.000Z");
const MAX_INSTANT = Date.parse("9999-12-31T23:59:59.999Z");

/** ISO 8601 date-time with an explicit offset, parsed to epoch milliseconds. */
const instant = z.iso
  .datetime({ offset: true, error: "Must be an ISO 8601 date-time with an offset, e.g. 2026-01-31T09:30:00Z" })
  .transform((text) => Date.parse(text))
  .refine((ms) => ms >= MIN_INSTANT && ms <= MAX_INSTANT, "Must fall within the years 0000–9999 (UTC)");

const timepieceId = z
  .string()
  .max(ID_MAX_LENGTH, `Must be at most ${ID_MAX_LENGTH} characters`)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Must be lowercase letters and digits, with single hyphens between words, e.g. morning-run");

const name = z
  .string()
  .trim()
  .min(1, "Name must not be empty")
  .max(NAME_MAX_LENGTH, `Name must be at most ${NAME_MAX_LENGTH} characters`);

const text = z
  .string()
  .trim()
  .min(1, "Text must not be empty")
  .max(TEXT_MAX_LENGTH, `Text must be at most ${TEXT_MAX_LENGTH} characters`);

export function requestSchemas(store: Store, time: TimeSource) {
  /** A timepiece id, resolved to the active timepiece it names. */
  const active = timepieceId.transform((id, ctx) => {
    const [timepiece] = store.find(id);
    if (timepiece && timepiece.status() !== "closed") return timepiece;
    const message = timepiece ? `Timepiece ${id} is closed` : `No timepiece with id ${id}`;
    ctx.issues.push({ code: "custom", message, input: id });
    return z.NEVER;
  });

  /** A timepiece id that nothing has used yet, active or closed. */
  const unused = timepieceId.transform((id, ctx) => {
    if (store.find(id).length === 0) return id;
    ctx.issues.push({ code: "custom", message: `A timepiece with id ${id} already exists`, input: id });
    return z.NEVER;
  });

  /** A timepiece id, `fallback` if left out, resolved to the active timepiece it names — or none, if it is yet to be started. */
  const activeOrNew = (fallback: string) =>
    timepieceId.default(fallback).transform((id, ctx) => {
      const held = store.find(id);
      if (held.every((timepiece) => timepiece.status() !== "closed")) return { id, held };
      ctx.issues.push({ code: "custom", message: `Timepiece ${id} is closed`, input: id });
      return z.NEVER;
    });

  /** An instant that has yet to come. */
  const future = instant.transform((at, ctx) => {
    const now = time();
    if (at > now) return at;
    ctx.issues.push({ code: "custom", message: `Must be in the future (now is ${toIso(now)})`, input: at });
    return z.NEVER;
  });

  const chimeOn = (timepiece: Timepiece, chime: Chime): Write => ({ op: "chime", timepiece, chime });

  /** Chimes on the timepiece if the timekeeper holds it; otherwise has the timekeeper start it. */
  const chimeOrStart = (held: readonly Timepiece[], chime: Chime, start: (timekeeper: Timekeeper) => Timepiece): Write => {
    const [timepiece] = held;
    return timepiece ? chimeOn(timepiece, chime) : { op: "start", timepiece: start(store.timekeeper("active")) };
  };

  const startStopwatch = z
    .strictObject({ timepieceId: unused, name: name.optional(), time: instant.optional() })
    .transform((input, ctx): Write => {
      const timekeeper = store.timekeeper("active");
      const { timepieceId: id, name = id, time: at = timekeeper.now } = input;
      if (Math.abs(at - timekeeper.now) <= DAY_MS) {
        return { op: "start", timepiece: timekeeper.startStopwatch(id, name, marker(at)) };
      }
      ctx.issues.push({
        code: "custom",
        path: ["time"],
        message: `Must be within one day of now (${toIso(timekeeper.now)})`,
        input: at,
      });
      return z.NEVER;
    });

  // A marker may land anywhere on the timeline: between existing chimes, or before the beginning.
  const lapStopwatch = z
    .strictObject({ timepieceId: active, time: instant.optional() })
    .transform(({ timepieceId: timepiece, time: at = timepiece.now }) => chimeOn(timepiece, marker(at)));

  const endStopwatch = z
    .strictObject({ timepieceId: active, time: instant.optional() })
    .transform(({ timepieceId: timepiece, time: at = timepiece.now }, ctx) => {
      const latest = timepiece.end().at;
      if (at > latest) return chimeOn(timepiece, end(at));
      ctx.issues.push({
        code: "custom",
        path: ["time"],
        message: `Must be after the timepiece's latest lap, alarm or reminder (${toIso(latest)})`,
        input: at,
      });
      return z.NEVER;
    });

  const addAlarm = z
    .strictObject({ timepieceId: activeOrNew(ALARM_CLOCK_ID), time: future })
    .transform(({ timepieceId: { id, held }, time: at }) => {
      const chime = alarm(at);
      return chimeOrStart(held, chime, (timekeeper) => timekeeper.startAlarm(id, chime));
    });

  const addReminder = z
    .strictObject({ timepieceId: activeOrNew(REMINDERS_ID), time: future, text })
    .transform(({ timepieceId: { id, held }, time: at, text }) => {
      const chime = reminder(at, text);
      return chimeOrStart(held, chime, (timekeeper) => timekeeper.startReminder(id, chime));
    });

  return { startStopwatch, lapStopwatch, endStopwatch, addAlarm, addReminder };
}

// ───────────────────────────── Responses ─────────────────────────────

const isoInstant = z.iso.datetime();

/** `Clock`: what `GET /time` returns, and the fields every timepiece and the timekeeper share. */
export const clockView = z.object({ id: z.string(), name: z.string(), now: isoInstant });

const chimeView = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["marker", "end", "alarm"]), at: isoInstant }),
  z.object({ kind: z.literal("reminder"), at: isoInstant, text: z.string() }),
]);

/** `Timepiece`: its chimes in time order. The first marker is the beginning; later markers are laps. */
export const timepieceView = clockView.extend({
  status: z.enum(["scheduled", "running", "closed"]),
  marks: z.array(chimeView),
});

/** `Timekeeper`: its timepieces, keyed by id. */
export const timekeeperView = clockView.extend({ timepieces: z.record(z.string(), timepieceView) });

export const validationFailure = z.object({
  error: z.literal("validation_failed"),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});

export type ClockView = z.infer<typeof clockView>;
export type ChimeView = z.infer<typeof chimeView>;
export type TimepieceView = z.infer<typeof timepieceView>;
export type TimekeeperView = z.infer<typeof timekeeperView>;
export type ValidationFailure = z.infer<typeof validationFailure>;
