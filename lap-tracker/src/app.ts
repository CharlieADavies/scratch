import { Elysia } from "elysia";
import { clockView, requestSchemas, timekeeperView, timepieceView, type ValidationFailure } from "./schemas";
import type { Scope, Store, Write } from "./store";
import type { TimeSource } from "./time";
import { toClockView, toTimekeeperView, toTimepieceView } from "./views";

export function createApp(store: Store, time: TimeSource) {
  const request = requestSchemas(store, time);

  const timekeeper = (scope: Scope) => () => toTimekeeperView(store.timekeeper(scope));
  const written = (write: Write) => toTimepieceView(store.write(write));
  const timepiece = { 201: timepieceView };

  return new Elysia()
    .onError(({ code, error, status }) => {
      if (code !== "VALIDATION") return;
      // `error.all` re-runs the schema. Should time have moved past a rule's boundary in between,
      // the re-run finds nothing, so fall back to the issue that rejected the request.
      const issues = error.all.map(({ path, message }) => ({ path, message }));
      const rejection = { path: "root", message: error.valueError?.message ?? "Invalid request" };
      return status(422, {
        error: "validation_failed",
        issues: issues.length > 0 ? issues : [rejection],
      } satisfies ValidationFailure);
    })

    .get("/time", () => toClockView(store.clock()), { response: clockView })

    // The timekeeper shows its active timepieces; a trailer narrows or widens the set.
    .get("/timekeeper", timekeeper("active"), { response: timekeeperView })
    .get("/timekeeper/scheduled", timekeeper("scheduled"), { response: timekeeperView })
    .get("/timekeeper/running", timekeeper("running"), { response: timekeeperView })
    .get("/timekeeper/closed", timekeeper("closed"), { response: timekeeperView })
    .get("/timekeeper/all", timekeeper("all"), { response: timekeeperView })

    // Any timepiece can hold any kind of chime; the routes just follow how each kind is usually set up.
    .post("/stopwatch/start", ({ body, status }) => status(201, written(body)), { body: request.startStopwatch, response: timepiece })
    .post("/stopwatch/lap", ({ body, status }) => status(201, written(body)), { body: request.lapStopwatch, response: timepiece })
    .post("/stopwatch/end", ({ body, status }) => status(201, written(body)), { body: request.endStopwatch, response: timepiece })
    .post("/alarm/add", ({ body, status }) => status(201, written(body)), { body: request.addAlarm, response: timepiece })
    .post("/reminder/add", ({ body, status }) => status(201, written(body)), { body: request.addReminder, response: timepiece });
}
