import { z } from "zod";
import { alarm, end, marker, reminder } from "./clock";
import type { Store } from "./store";
import { DAY_MS, type TimeSource, toIso } from "./time";

// ───────────────────────────── Requests ─────────────────────────────
//
// Request schemas check everything a request can get wrong — shape, time
// rules, and whether the tracker it names exists and is open — and resolve
// to the clock and chime the store can then record unconditionally. A
// request that parses therefore always succeeds. Validation is synchronous and runs in the same
// tick as the handler, so what a schema saw in the database still holds
// when the write happens.

export const NAME_MAX_LENGTH = 80;
export const MESSAGE_MAX_LENGTH = 200;

// Instants outside these bounds have no four-digit-year ISO 8601 form to send back.
const MIN_INSTANT = Date.parse("0000-01-01T00:00:00.000Z");
const MAX_INSTANT = Date.parse("9999-12-31T23:59:59.999Z");

/** ISO 8601 date-time with an explicit offset, parsed to epoch milliseconds. */
const instant = z.iso
  .datetime({ offset: true, error: "Must be an ISO 8601 date-time with an offset, e.g. 2026-01-31T09:30:00Z" })
  .transform((text) => Date.parse(text))
  .refine((ms) => ms >= MIN_INSTANT && ms <= MAX_INSTANT, "Must fall within the years 0000–9999 (UTC)");

export function requestSchemas(store: Store, time: TimeSource) {
  /** A tracker id, resolved to the open clock it names. */
  const openClock = z
    .int()
    .positive()
    .transform((id, ctx) => {
      const [clock] = store.findOpen(id);
      if (clock) return clock;
      ctx.issues.push({ code: "custom", message: `No open tracker with id ${id}`, input: id });
      return z.NEVER;
    });

  const createTracker = z
    .strictObject({
      name: z
        .string()
        .trim()
        .min(1, "Name must not be empty")
        .max(NAME_MAX_LENGTH, `Name must be at most ${NAME_MAX_LENGTH} characters`),
      startedAt: instant.optional(),
    })
    .transform((input, ctx) => {
      const now = time();
      const { name, startedAt = now } = input;
      if (Math.abs(startedAt - now) <= DAY_MS) return { name, beginning: marker(startedAt) };
      ctx.issues.push({
        code: "custom",
        path: ["startedAt"],
        message: `Must be within one day of now (${toIso(now)})`,
        input: startedAt,
      });
      return z.NEVER;
    });

  // A marker may land anywhere on the timeline: between existing chimes, or before the beginning.
  const addLap = z
    .strictObject({ trackerId: openClock, at: instant.optional() })
    .transform(({ trackerId: clock, at = time() }) => ({ clock, chime: marker(at) }));

  const closeTracker = z
    .strictObject({ trackerId: openClock, at: instant.optional() })
    .transform(({ trackerId: clock, at = time() }, ctx) => {
      const latest = clock.end().at;
      if (at > latest) return { clock, chime: end(at) };
      ctx.issues.push({
        code: "custom",
        path: ["at"],
        message: `Must be after the tracker's latest lap, alarm or reminder (${toIso(latest)})`,
        input: at,
      });
      return z.NEVER;
    });

  /** An instant that has yet to come. */
  const future = instant.transform((at, ctx) => {
    const now = time();
    if (at > now) return at;
    ctx.issues.push({ code: "custom", message: `Must be in the future (now is ${toIso(now)})`, input: at });
    return z.NEVER;
  });

  const setAlarm = z
    .strictObject({ trackerId: openClock, at: future })
    .transform(({ trackerId: clock, at }) => ({ clock, chime: alarm(at) }));

  const setReminder = z
    .strictObject({
      trackerId: openClock,
      at: future,
      message: z
        .string()
        .trim()
        .min(1, "Message must not be empty")
        .max(MESSAGE_MAX_LENGTH, `Message must be at most ${MESSAGE_MAX_LENGTH} characters`),
    })
    .transform(({ trackerId: clock, at, message }) => ({ clock, chime: reminder(at, message) }));

  return { createTracker, addLap, closeTracker, setAlarm, setReminder };
}

// ───────────────────────────── Responses ─────────────────────────────

const isoInstant = z.iso.datetime();
const duration = z.int().nonnegative();

const lapView = z.object({
  number: z.int().positive(),
  at: isoInstant,
  /** Time since the previous entry; zero when two entries share an instant. */
  splitMs: duration,
  /** Time since the tracker started. */
  totalMs: duration,
});

const alarmView = z.object({ at: isoInstant });

const reminderView = z.object({ at: isoInstant, message: z.string() });

const trackerView = z.object({
  id: z.int().positive(),
  name: z.string(),
  startedAt: isoInstant,
  laps: z.array(lapView),
  alarms: z.array(alarmView),
  reminders: z.array(reminderView),
});

export const openTrackerView = trackerView.extend({
  /** `scheduled` until the start time arrives, then `running`. */
  status: z.enum(["scheduled", "running"]),
  elapsedMs: duration,
});

export const closedTrackerView = trackerView.extend({
  status: z.literal("closed"),
  closedAt: isoInstant,
  durationMs: duration,
});

export const timeView = z.object({ now: isoInstant, epochMs: z.int() });

export const validationFailure = z.object({
  error: z.literal("validation_failed"),
  issues: z.array(z.object({ path: z.string(), message: z.string() })),
});

export type LapView = z.infer<typeof lapView>;
export type OpenTrackerView = z.infer<typeof openTrackerView>;
export type ClosedTrackerView = z.infer<typeof closedTrackerView>;
export type AlarmView = z.infer<typeof alarmView>;
export type ReminderView = z.infer<typeof reminderView>;
export type TimeView = z.infer<typeof timeView>;
export type ValidationFailure = z.infer<typeof validationFailure>;
