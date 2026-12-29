# Lap tracker

A small Bun + Elysia + SQLite JSON API: the current time, named trackers you can add laps to and
close, and alarms and reminders set for a future time.

```sh
bun install
bun run dev        # http://localhost:3000
bun test
bun run typecheck
```

`PORT` (default `3000`) and `DB_PATH` (default `lap-tracker.sqlite`) are read from the environment.

## API

| Request | Body | Response |
| --- | --- | --- |
| `GET /time` | | `200` `{ now, epochMs }` |
| `GET /trackers/open` | | `200` open trackers, newest start first |
| `GET /trackers/closed` | | `200` closed trackers, most recently closed first |
| `POST /trackers` | `{ name, startedAt? }` | `201` the open tracker |
| `POST /laps` | `{ trackerId, at? }` | `201` the open tracker, with the new lap |
| `POST /closures` | `{ trackerId, at? }` | `201` the closed tracker |
| `GET /alarms` | | `200` every alarm, soonest first |
| `POST /alarms` | `{ at }` | `201` the alarm, `{ id, at }` |
| `GET /reminders` | | `200` every reminder, soonest first |
| `POST /reminders` | `{ at, message }` | `201` the reminder, `{ id, at, message }` |

Times are sent as ISO 8601 with an offset (`2026-01-31T09:30:00Z`, `…+02:00`) and returned in UTC.
Optional fields are omitted, never `null`.

```jsonc
// open tracker
{ "id": 1, "name": "Morning run", "status": "running", // or "scheduled" until startedAt arrives
  "startedAt": "2026-06-15T12:00:00.000Z", "elapsedMs": 150000,
  "laps": [{ "number": 1, "at": "2026-06-15T12:01:30.000Z", "splitMs": 90000, "totalMs": 90000 }] }

// closed tracker: same, with status "closed", and closedAt + durationMs in place of elapsedMs
```

## Validation

Every rule lives in the Zod schemas in `src/schemas.ts`, including the ones that depend on stored
state, and each schema resolves to a command the store can run without further checks. So a request
that passes validation always gets a `2xx`; one that fails gets a `422`:

```json
{ "error": "validation_failed", "issues": [{ "path": "at", "message": "Must be after the tracker's last entry (…)" }] }
```

- `name` — required, 1–80 characters after trimming.
- `startedAt` — defaults to now; must be within one day of now, either way.
- `trackerId` — must name an existing, open tracker.
- `at` on a lap — defaults to now; may be any instant. A lap can land between existing entries, or
  before the start, in which case it becomes the new start.
- `at` on a closure — defaults to now; must be strictly after every entry.
- `at` on an alarm or reminder — required; must be strictly after now.
- `message` — required, 1–200 characters after trimming.
- Unknown fields are rejected, so a typo like `startAt` can't silently fall back to "now".

## Model

```ts
interface Chime { kind: "marker" | "end" | "alarm" | "reminder"; at: number }
interface Marker extends Chime { kind: "marker" }      // may be placed at any instant
interface End extends Chime { kind: "end" }            // strictly later than everything before it
interface Alarm extends Chime { kind: "alarm" }        // set for a future instant
interface Reminder extends Chime { kind: "reminder"; message: string }  // likewise, with what it is for

type Mark = Marker | End       // the chimes that sit on a clock

class Clock {
  id; name
  marks: readonly Mark[]       // never empty, in time order
  beginning(): Mark            // earliest
  end(): Mark                  // latest — an End once the clock is closed
  chime(mark: Mark): Clock     // a new Clock with the mark slotted in
}
```

A tracker is a `Clock`: creating one records its first `Marker`, each lap adds another, and closing
adds the `End`. The API's `startedAt`, `laps` and `closedAt` are all read off `marks`.

Alarms and reminders are chimes that stand alone, on no clock. They are only recorded: nothing fires
when their time arrives, and they stay listed afterwards.

## Layout

- `src/clock.ts` — the domain model above
- `src/schemas.ts` — request schemas (validation) and response schemas (the API's types)
- `src/store.ts` — SQLite persistence; `clocks`, `chimes`, `alarms` and `reminders` tables, no nullable columns
- `src/views.ts` — clocks and chimes → response shapes
- `src/app.ts` — routes
