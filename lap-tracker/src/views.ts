import type { ClosedTrackerView, LapView, OpenTrackerView, TimeView } from "./schemas";
import type { ClosedTracker, OpenTracker } from "./store";
import { toIso } from "./time";

const lapViews = ({ startedAt, lapTimes }: OpenTracker): LapView[] =>
  lapTimes.map((at, index) => ({
    number: index + 1,
    at: toIso(at),
    splitMs: at - (lapTimes[index - 1] ?? startedAt),
    totalMs: at - startedAt,
  }));

export const toTimeView = (now: number): TimeView => ({ now: toIso(now), epochMs: now });

export const toOpenTrackerView = (tracker: OpenTracker, now: number): OpenTrackerView => ({
  id: tracker.id,
  name: tracker.name,
  status: now < tracker.startedAt ? "scheduled" : "running",
  startedAt: toIso(tracker.startedAt),
  elapsedMs: Math.max(0, now - tracker.startedAt),
  laps: lapViews(tracker),
});

export const toClosedTrackerView = (tracker: ClosedTracker): ClosedTrackerView => ({
  id: tracker.id,
  name: tracker.name,
  status: "closed",
  startedAt: toIso(tracker.startedAt),
  closedAt: toIso(tracker.closedAt),
  durationMs: tracker.closedAt - tracker.startedAt,
  laps: lapViews(tracker),
});
