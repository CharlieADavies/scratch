import { Elysia } from "elysia";
import { z } from "zod";
import {
  closedTrackerView,
  openTrackerView,
  requestSchemas,
  timeView,
  type ValidationFailure,
} from "./schemas";
import type { Store } from "./store";
import type { Clock } from "./time";
import { toClosedTrackerView, toOpenTrackerView, toTimeView } from "./views";

const INDEX_HTML = `${import.meta.dir}/../public/index.html`;

export function createApp(store: Store, clock: Clock) {
  const request = requestSchemas(store, clock);

  return new Elysia()
    .onError(({ code, error, status }) => {
      if (code !== "VALIDATION") return;
      // `error.all` re-runs the schema. Should the clock have ticked past a time rule's boundary
      // in between, the re-run finds nothing, so fall back to the issue that rejected the request.
      const issues = error.all.map(({ path, message }) => ({ path, message }));
      const rejection = { path: "root", message: error.valueError?.message ?? "Invalid request" };
      return status(422, {
        error: "validation_failed",
        issues: issues.length > 0 ? issues : [rejection],
      } satisfies ValidationFailure);
    })

    .get("/", () => Bun.file(INDEX_HTML))

    .get("/time", () => toTimeView(clock()), { response: timeView })

    .get("/trackers/open", () => store.listOpen().map((tracker) => toOpenTrackerView(tracker, clock())), {
      response: z.array(openTrackerView),
    })

    .get("/trackers/closed", () => store.listClosed().map(toClosedTrackerView), {
      response: z.array(closedTrackerView),
    })

    .post(
      "/trackers",
      ({ body, status }) => status(201, toOpenTrackerView(store.create(body.name, body.startedAt), clock())),
      { body: request.createTracker, response: { 201: openTrackerView } },
    )

    .post(
      "/laps",
      ({ body, status }) => status(201, toOpenTrackerView(store.addLap(body.tracker, body.at), clock())),
      { body: request.addLap, response: { 201: openTrackerView } },
    )

    .post("/closures", ({ body, status }) => status(201, toClosedTrackerView(store.close(body.tracker, body.closedAt))), {
      body: request.closeTracker,
      response: { 201: closedTrackerView },
    });
}
