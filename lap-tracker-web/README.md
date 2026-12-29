# Lap tracker, in the browser

[lap-tracker](../lap-tracker) with nothing behind it: the same API, running in a web worker, with its
SQLite database in the browser's own storage, and a page to use it from.

```sh
bun install
bun run dev        # http://localhost:4321
bun run build      # static files in dist/, for any web server
bun run test       # builds, then drives the build in Chromium
bun run typecheck
bun run deploy     # builds into /lap-tracker on the gh-pages branch; --dry-run to not push
```

It is served at <https://charlieadavies.github.io/scratch/lap-tracker/>.

## How it fits together

```
page ── Eden Treaty ── fetch over postMessage ── worker: Elysia app ── store ── SQLite (WebAssembly) ── OPFS
```

- **The API is lap-tracker's own source**, compiled from `../lap-tracker/src`: routes, validation, model
  and store. A change there is a change here. Its README describes the endpoints and their rules.
- **`bun:sqlite` is the one part that needs Bun.** An alias (`astro.config.ts`, `tsconfig.json`) points
  it at `src/worker/bun-sqlite.ts`, which covers what the store uses of it over `@sqlite.org/sqlite-wasm`.
  If the store starts using more of `bun:sqlite`, `bun run typecheck` says so.
- **The page calls it through Eden Treaty**, typed from `createApp`, with a `fetcher` that posts
  requests to the worker (`src/transport.ts`). No request leaves the browser.
- **Tabs share one database.** The storage in use, SQLite's `opfs-sahpool`, can be open in one worker
  at a time, so each worker opens it for a single request, under a Web Lock. That costs some tens of
  milliseconds per request, so the page sends the instant of the click with every start, lap and end.
  In return it needs no COOP/COEP headers, and works from any static host.

## Good to know

- Nothing has to be typed. Names, reminders and times are options to tap, each form can be sent as it
  opens, and timepiece ids are made from the names. Typing a name or a reminder of your own is optional.
- Timepieces belong to one browser profile and one origin. Clearing the site's data deletes them.
- As in lap-tracker, alarms and reminders are only recorded: nothing fires when their time arrives.
- When lap-tracker's `SCHEMA_VERSION` goes up, databases already in browsers are refused, just as
  files are on the server. There is no migration; clear the site's data to start again.
- It needs OPFS sync access handles, Web Locks, and CSS `light-dark()`: browsers from mid-2024 on.
  Private windows may not offer OPFS, in which case the page says it could not read the timepieces.
- To serve it from a subdirectory, build with `bunx astro build --base /subdirectory`.

## Layout

- `src/pages`, `src/components`, `src/styles` — the page, as static HTML and CSS
- `src/client` — what runs in it: `api.ts` (the Eden client), `main.ts`, `timepiece.ts`, `forms.ts`
- `src/transport.ts` — requests and responses as messages, both ends
- `src/worker` — the API, and the stand-in for `bun:sqlite`
