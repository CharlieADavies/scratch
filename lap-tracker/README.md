# Lap tracker

A small Bun + Elysia + SQLite JSON API: a timekeeper that shows the current time and holds
timepieces — stopwatches with laps, an alarm clock, a list of reminders.

```sh
bun install
bun run dev        # http://localhost:3000
bun test
bun run typecheck
```

`PORT` (default `3000`) and `DB_PATH` (default `lap-tracker.sqlite`) are read from the environment.
A database file written by an earlier layout of the tables is refused at startup; delete it or point
`DB_PATH` at a new file.

## API

| Request | Body | Response |
| --- | --- | --- |
| `GET /time` | | `200` `Clock` |
| `GET /timekeeper` | | `200` `Timekeeper`, holding the active timepieces |
| `GET /timekeeper/{scheduled,running,closed,all}` | | `200` `Timekeeper`, holding that set instead |
| `POST /stopwatch/start` | `{ timepieceId, name?, time? }` | `201` the new `Timepiece` |
| `POST /stopwatch/lap` | `{ timepieceId, time? }` | `201` the `Timepiece`, with the new lap |
| `POST /stopwatch/end` | `{ timepieceId, time? }` | `201` the `Timepiece`, now closed |
| `POST /alarm/add` | `{ timepieceId?, time }` | `201` the `Timepiece`, with the new alarm |
| `POST /reminder/add` | `{ timepieceId?, time, text }` | `201` the `Timepiece`, with the new reminder |

Times are sent as ISO 8601 with an offset (`2026-01-31T09:30:00Z`, `…+02:00`) and returned in UTC.
Optional fields are omitted, never `null`.

```jsonc
// Clock
{ "id": "timekeeper", "name": "Timekeeper", "now": "2026-06-15T12:02:30.000Z" }

// Timepiece: a Clock, plus its status and its chimes in time order
{ "id": "morning-run", "name": "Morning run", "now": "2026-06-15T12:02:30.000Z",
  "status": "running", // "scheduled" until its first marker arrives; "closed" once it has an end
  "marks": [
    { "kind": "marker", "at": "2026-06-15T12:00:00.000Z" },  // the beginning
    { "kind": "marker", "at": "2026-06-15T12:01:30.000Z" },  // a lap
    { "kind": "reminder", "at": "2026-06-15T12:10:00.000Z", "text": "Drink" },
    { "kind": "alarm", "at": "2026-06-15T12:30:00.000Z" }
  ] }

// Timekeeper: a Clock, plus its timepieces keyed by id
{ "id": "timekeeper", "name": "Timekeeper", "now": "2026-06-15T12:02:30.000Z",
  "timepieces": { "morning-run": { … }, "alarm-clock": { … } } }
```

Timepieces are active (`scheduled` or `running`) until closed. `GET /timekeeper` shows the active
ones; the trailer picks a different set.

Any timepiece can hold any kind of chime — the routes only follow how each kind is usually set up.
A stopwatch is started under an id of your choosing. Alarms go to the timepiece `alarm-clock` and
reminders to `reminders` unless the request names another; either way the timepiece is started,
beginning now, if it does not exist yet. So an alarm can sit on a stopwatch, and the alarm clock
can be lapped or ended like any other timepiece.

## Validation

Every rule lives in the Zod schemas in `src/schemas.ts`, including the ones that depend on stored
state, and each schema resolves to a write the store can apply without further checks. So a request
that passes validation always gets a `2xx`; one that fails gets a `422`:

```json
{ "error": "validation_failed", "issues": [{ "path": "time", "message": "Must be in the future (now is …)" }] }
```

- `timepieceId` — 1–40 characters: lowercase letters and digits, with single hyphens between words.
  - on `stopwatch/start` — required; must not be in use by any timepiece, active or closed.
  - on `stopwatch/lap` and `stopwatch/end` — required; must name an active timepiece.
  - on `alarm/add` and `reminder/add` — defaults to `alarm-clock` / `reminders`; must not name a
    closed timepiece.
- `name` — defaults to the id; 1–80 characters after trimming.
- `time` on `stopwatch/start` — defaults to now; must be within one day of now, either way.
- `time` on `stopwatch/lap` — defaults to now; may be any instant. A lap can land between existing
  marks, or before the beginning, in which case it becomes the new beginning.
- `time` on `stopwatch/end` — defaults to now; must be strictly after everything on the timepiece:
  every lap, alarm and reminder. A timepiece with an alarm still to come can't be ended until that
  time has passed.
- `time` on `alarm/add` and `reminder/add` — required; must be strictly after now. It may fall
  before a timepiece's scheduled beginning, which it leaves where it is.
- `text` — required, 1–200 characters after trimming.
- Unknown fields are rejected, so a typo like `tiem` can't silently fall back to "now".

## Model

```ts
interface Chime { kind: "marker" | "end" | "alarm" | "reminder"; at: number }
interface Marker extends Chime { kind: "marker" }      // may be placed at any instant
interface End extends Chime { kind: "end" }            // strictly later than everything before it
interface Alarm extends Chime { kind: "alarm" }        // set for a future instant
interface Reminder extends Chime { kind: "reminder"; text: string }  // likewise, with what it is for

class Clock {
  id; name
  now                          // when this snapshot was read
}

class Timekeeper extends Clock {
  timepieces: ReadonlyMap<id, Timepiece>
  startStopwatch(id, name, start: Marker): Timepiece
  startAlarm(id, alarm: Alarm): Timepiece                          // begins now
  startReminder(id, reminders: Reminder | Reminder[]): Timepiece   // begins now
}

class Timepiece extends Clock {
  marks: readonly Chime[]      // in time order, with at least one Marker
  beginning(): Marker          // the earliest marker
  end(): Chime                 // the latest chime — an End once the timepiece is closed
  status()                     // "scheduled" | "running" | "closed"
  chime(chime: Chime): Timepiece   // a new Timepiece with the chime slotted in
}
```

All three are immutable snapshots; the store reads them from SQLite and writes back what the
request schemas resolve to — a timepiece the timekeeper has just started, or a chime for one it
already holds.

Alarms and reminders are only recorded: nothing fires when their time arrives.

## Layout

- `src/clock.ts` — the domain model above
- `src/schemas.ts` — request schemas (validation) and response schemas (the API's types)
- `src/store.ts` — SQLite persistence; `timepieces`, `chimes` and `reminder_texts` tables, no nullable columns
- `src/views.ts` — clocks → response shapes
- `src/app.ts` — routes
