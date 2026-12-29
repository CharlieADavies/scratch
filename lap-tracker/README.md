# Lap tracker

A small Bun + Elysia + SQLite app: a clock, plus named trackers you can add laps to and close.

```sh
bun install
bun run dev        # http://localhost:3000 — UI at /, JSON API below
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
| `POST /closures` | `{ trackerId }` | `201` the closed tracker |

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
- `at` — defaults to now; must be strictly after the tracker's last entry (its latest lap, or its
  start if it has none).
- Unknown fields are rejected, so a typo like `startAt` can't silently fall back to "now".

Closing takes no time: a tracker closes now, or at its last entry if that lies in the future.

## Layout

- `src/schemas.ts` — request schemas (validation) and response schemas (the API's types)
- `src/store.ts` — SQLite persistence; three tables, no nullable columns
- `src/views.ts` — stored trackers → response shapes
- `src/app.ts` — routes
- `public/index.html` — the UI
