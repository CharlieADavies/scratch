import { Elysia } from "elysia";
import { z } from "zod";
import {
  alarmView,
  closedTrackerView,
  openTrackerView,
  reminderView,
  requestSchemas,
  timeView,
  type ValidationFailure,
} from "./schemas";
import type { Store } from "./store";
import type { TimeSource } from "./time";
import { toAlarmView, toClosedTrackerView, toOpenTrackerView, toReminderView, toTimeView } from "./views";

export function createApp(store: Store, time: TimeSource) {
  const request = requestSchemas(store, time);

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

    .get("/time", () => toTimeView(time()), { response: timeView })

    .get("/trackers/open", () => store.listOpen().map((clock) => toOpenTrackerView(clock, time())), {
      response: z.array(openTrackerView),
    })

    .get("/trackers/closed", () => store.listClosed().map(toClosedTrackerView), {
      response: z.array(closedTrackerView),
    })

    .post(
      "/trackers",
      ({ body, status }) => status(201, toOpenTrackerView(store.create(body.name, body.beginning), time())),
      { body: request.createTracker, response: { 201: openTrackerView } },
    )

    .post(
      "/laps",
      ({ body, status }) => status(201, toOpenTrackerView(store.chime(body.clock, body.chime), time())),
      { body: request.addLap, response: { 201: openTrackerView } },
    )

    .post(
      "/closures",
      ({ body, status }) => status(201, toClosedTrackerView(store.chime(body.clock, body.chime))),
      { body: request.closeTracker, response: { 201: closedTrackerView } },
    )

    .get("/alarms", () => store.listAlarms().map(toAlarmView), { response: z.array(alarmView) })

    .post("/alarms", ({ body, status }) => status(201, toAlarmView(store.setAlarm(body))), {
      body: request.setAlarm,
      response: { 201: alarmView },
    })

    .get("/reminders", () => store.listReminders().map(toReminderView), { response: z.array(reminderView) })

    .post("/reminders", ({ body, status }) => status(201, toReminderView(store.setReminder(body))), {
      body: request.setReminder,
      response: { 201: reminderView },
    });
}
