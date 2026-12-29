import { type Chime, type Clock, isAlarm, isMarker, isReminder, type Timekeeper, type Timepiece } from "./clock";
import type { ChimeView, ClockView, TimekeeperView, TimepieceView } from "./schemas";
import { toIso } from "./time";

const toChimeView = (chime: Chime): ChimeView => {
  const at = toIso(chime.at);
  if (isReminder(chime)) return { kind: "reminder", at, text: chime.text };
  if (isAlarm(chime)) return { kind: "alarm", at };
  return { kind: isMarker(chime) ? "marker" : "end", at };
};

export const toClockView = (clock: Clock): ClockView => ({ id: clock.id, name: clock.name, now: toIso(clock.now) });

export const toTimepieceView = (timepiece: Timepiece): TimepieceView => ({
  ...toClockView(timepiece),
  status: timepiece.status(),
  marks: timepiece.marks.map(toChimeView),
});

export const toTimekeeperView = (timekeeper: Timekeeper): TimekeeperView => ({
  ...toClockView(timekeeper),
  timepieces: Object.fromEntries([...timekeeper.timepieces].map(([id, timepiece]) => [id, toTimepieceView(timepiece)])),
});
