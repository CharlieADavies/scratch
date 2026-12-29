/** A point on a timepiece's timeline, as epoch milliseconds. */
export interface Chime {
  readonly kind: "marker" | "end" | "alarm" | "reminder";
  readonly at: number;
}

/** Where a stopwatch starts, and each lap after that. May be placed at any instant. */
export interface Marker extends Chime {
  readonly kind: "marker";
}

/** Closes a timepiece. Strictly later than every other chime on it. */
export interface End extends Chime {
  readonly kind: "end";
}

/** Set for an instant that was still to come when it was added. */
export interface Alarm extends Chime {
  readonly kind: "alarm";
}

/** An alarm that says what it is for. */
export interface Reminder extends Chime {
  readonly kind: "reminder";
  readonly text: string;
}

export const marker = (at: number): Marker => ({ kind: "marker", at });
export const end = (at: number): End => ({ kind: "end", at });
export const alarm = (at: number): Alarm => ({ kind: "alarm", at });
export const reminder = (at: number, text: string): Reminder => ({ kind: "reminder", at, text });

export const isMarker = (chime: Chime): chime is Marker => chime.kind === "marker";
export const isEnd = (chime: Chime): chime is End => chime.kind === "end";
export const isAlarm = (chime: Chime): chime is Alarm => chime.kind === "alarm";
export const isReminder = (chime: Chime): chime is Reminder => chime.kind === "reminder";

/** Something with a name that knows what time it is. Instances are snapshots: `now` is when they were read. */
export class Clock {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly now: number,
  ) {}
}

/**
 * A clock with a timeline of chimes, kept in time order. It can hold any mix of them — laps,
 * alarms, reminders — and always holds at least one `Marker`. It is closed once it holds an `End`.
 */
export class Timepiece extends Clock {
  constructor(
    id: string,
    name: string,
    now: number,
    readonly marks: readonly Chime[],
  ) {
    super(id, name, now);
  }

  /** Where the timepiece starts: its earliest marker. An alarm or reminder set for before then does not move it. */
  beginning(): Marker {
    return this.marks.filter(isMarker).reduce((earliest, mark) => (mark.at < earliest.at ? mark : earliest));
  }

  /** The latest chime — an `End` if the timepiece is closed. */
  end(): Chime {
    return this.marks.reduce((latest, chime) => (chime.at >= latest.at ? chime : latest));
  }

  /** `scheduled` until the beginning arrives, then `running` until an `End` closes it. */
  status(): "scheduled" | "running" | "closed" {
    if (this.marks.some(isEnd)) return "closed";
    return this.now < this.beginning().at ? "scheduled" : "running";
  }

  /** A new timepiece with the chime slotted into the timeline. */
  chime(chime: Chime): Timepiece {
    return new Timepiece(this.id, this.name, this.now, [...this.marks, chime].sort((a, b) => a.at - b.at));
  }
}

/** The clock that holds the timepieces, and starts new ones. */
export class Timekeeper extends Clock {
  constructor(
    id: string,
    name: string,
    now: number,
    readonly timepieces: ReadonlyMap<string, Timepiece>,
  ) {
    super(id, name, now);
  }

  /** A timepiece that begins at `start`. */
  startStopwatch(id: string, name: string, start: Marker): Timepiece {
    return new Timepiece(id, name, this.now, [start]);
  }

  /** A timepiece that begins now, holding the alarm. */
  startAlarm(id: string, alarm: Alarm): Timepiece {
    return this.startStopwatch(id, id, marker(this.now)).chime(alarm);
  }

  /** A timepiece that begins now, holding the reminder or reminders. */
  startReminder(id: string, reminders: Reminder | readonly Reminder[]): Timepiece {
    const begun = this.startStopwatch(id, id, marker(this.now));
    return [reminders].flat().reduce((timepiece, reminder) => timepiece.chime(reminder), begun);
  }
}
