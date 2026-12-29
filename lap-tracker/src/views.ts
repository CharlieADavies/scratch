import { type Clock, isAlarm, isMarker, isReminder } from "./clock";
import type { AlarmView, ClosedTrackerView, LapView, OpenTrackerView, ReminderView, TimeView } from "./schemas";
import { toIso } from "./time";

/** Every marker after the beginning is a lap. */
const lapViews = (clock: Clock): LapView[] => {
  const startedAt = clock.beginning().at;
  const markers = clock.marks.filter(isMarker);
  return markers.slice(1).map((lap, index) => ({
    number: index + 1,
    at: toIso(lap.at),
    splitMs: lap.at - (markers[index]?.at ?? startedAt),
    totalMs: lap.at - startedAt,
  }));
};

const alarmViews = (clock: Clock): AlarmView[] => clock.marks.filter(isAlarm).map(({ at }) => ({ at: toIso(at) }));

const reminderViews = (clock: Clock): ReminderView[] =>
  clock.marks.filter(isReminder).map(({ at, message }) => ({ at: toIso(at), message }));

export const toTimeView = (now: number): TimeView => ({ now: toIso(now), epochMs: now });

export const toOpenTrackerView = (clock: Clock, now: number): OpenTrackerView => {
  const startedAt = clock.beginning().at;
  return {
    id: clock.id,
    name: clock.name,
    status: now < startedAt ? "scheduled" : "running",
    startedAt: toIso(startedAt),
    elapsedMs: Math.max(0, now - startedAt),
    laps: lapViews(clock),
    alarms: alarmViews(clock),
    reminders: reminderViews(clock),
  };
};

export const toClosedTrackerView = (clock: Clock): ClosedTrackerView => {
  const startedAt = clock.beginning().at;
  const closedAt = clock.end().at;
  return {
    id: clock.id,
    name: clock.name,
    status: "closed",
    startedAt: toIso(startedAt),
    closedAt: toIso(closedAt),
    durationMs: closedAt - startedAt,
    laps: lapViews(clock),
    alarms: alarmViews(clock),
    reminders: reminderViews(clock),
  };
};
