import { z } from "zod";
import type { OpenTracker, Store } from "./store";
import { type Clock, DAY_MS, toIso } from "./time";

// ───────────────────────────── Requests ─────────────────────────────
//
// Request schemas check everything a request can get wrong — shape, time
// rules, and whether the tracker it names exists and is open — and resolve
// to a command the store can execute unconditionally. A request that parses
// therefore always succeeds. Validation is synchronous and runs in the same
// tick as the handler, so what a schema saw in the database still holds
// when the write happens.

export const NAME_MAX_LENGTH = 80;

// Instants outside these bounds have no four-digit-year ISO 8601 form to send back.
const MIN_INSTANT = Date.parse("0000-01-01T00:00:00.000Z");
const MAX_INSTANT = Date.parse("9999-12-31T23:59:59.999Z");

/** ISO 8601 date-time with an explicit offset, parsed to epoch milliseconds. */
const instant = z.iso
  .datetime({ offset: true, error: "Must be an ISO 8601 date-time with an offset, e.g. 2026-01-31T09:30:00Z" })
  .transform((text) => Date.parse(text))
  .refine((ms) => ms >= MIN_INSTANT && ms <= MAX_INSTANT, "Must fall within the years 0000–9999 (UTC)");

/** The latest point on a tracker's timeline: its last lap, or its start if it has none. */
const lastEntryAt = (tracker: OpenTracker) => Math.max(tracker.startedAt, ...tracker.lapTimes);

export function requestSchemas(store: Store, clock: Clock) {
  /** A tracker id, resolved to the open tracker it names. */
  const openTracker = z
    .int()
    .positive()
    .transform((id, ctx) => {
      const [tracker] = store.findOpen(id);
      if (tracker) return tracker;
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
      const now = clock();
      const { name, startedAt = now } = input;
      if (Math.abs(startedAt - now) <= DAY_MS) return { name, startedAt };
      ctx.issues.push({
        code: "custom",
        path: ["startedAt"],
        message: `Must be within one day of now (${toIso(now)})`,
        input: startedAt,
      });
      return z.NEVER;
    });

  const addLap = z
    .strictObject({ trackerId: openTracker, at: instant.optional() })
    .transform(({ trackerId: tracker, at = clock() }, ctx) => {
      const lastEntry = lastEntryAt(tracker);
      if (at > lastEntry) return { tracker, at };
      ctx.issues.push({
        code: "custom",
        path: ["at"],
        message: `Must be after the tracker's last entry (${toIso(lastEntry)})`,
        input: at,
      });
      return z.NEVER;
    });

  // Closes now — or at the last entry, if that lies in the future — so a timeline never runs backwards.
  const closeTracker = z
    .strictObject({ trackerId: openTracker })
    .transform(({ trackerId: tracker }) => ({ tracker, closedAt: Math.max(clock(), lastEntryAt(tracker)) }));

  return { createTracker, addLap, closeTracker };
}

// ───────────────────────────── Responses ─────────────────────────────

const isoInstant = z.iso.datetime();
const duration = z.int().nonnegative();

const lapView = z.object({
  number: z.int().positive(),
  at: isoInstant,
  /** Time since the previous entry. */
  splitMs: duration,
  /** Time since the tracker started. */
  totalMs: duration,
});

const trackerView = z.object({
  id: z.int().positive(),
  name: z.string(),
  startedAt: isoInstant,
  laps: z.array(lapView),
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
export type TimeView = z.infer<typeof timeView>;
export type ValidationFailure = z.infer<typeof validationFailure>;
