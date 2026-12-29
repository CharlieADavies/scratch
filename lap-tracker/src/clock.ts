/** Something that happens at a moment on a clock's timeline, in epoch milliseconds. */
export interface Chime {
  readonly kind: "marker" | "end" | "alarm" | "reminder";
  readonly at: number;
}

/** An ordinary point on the timeline. May be placed at any instant. */
export interface Marker extends Chime {
  readonly kind: "marker";
}

/** Stops the clock. Must be strictly later than every chime before it. */
export interface End extends Chime {
  readonly kind: "end";
}

/** Set for a moment that has yet to come. */
export interface Alarm extends Chime {
  readonly kind: "alarm";
}

/** An alarm that says what it is for. */
export interface Reminder extends Chime {
  readonly kind: "reminder";
  readonly message: string;
}

export const marker = (at: number): Marker => ({ kind: "marker", at });
export const end = (at: number): End => ({ kind: "end", at });
export const alarm = (at: number): Alarm => ({ kind: "alarm", at });
export const reminder = (at: number, message: string): Reminder => ({ kind: "reminder", at, message });

export const isMarker = (chime: Chime): chime is Marker => chime.kind === "marker";
export const isAlarm = (chime: Chime): chime is Alarm => chime.kind === "alarm";
export const isReminder = (chime: Chime): chime is Reminder => chime.kind === "reminder";

/**
 * A named timeline of chimes, kept in time order. It always holds at least one
 * `Marker`; it is closed once its last chime is an `End`.
 */
export class Clock {
  constructor(
    readonly id: number,
    readonly name: string,
    readonly marks: readonly Chime[],
  ) {}

  /** Where the clock starts: its earliest marker. An alarm or reminder set for before then does not move it. */
  beginning(): Marker {
    return this.marks.filter(isMarker).reduce((earliest, mark) => (mark.at < earliest.at ? mark : earliest));
  }

  /** The latest chime — an `End` if the clock is closed. */
  end(): Chime {
    return this.marks.reduce((latest, chime) => (chime.at >= latest.at ? chime : latest));
  }

  /** This clock with one more chime, slotted into time order. */
  chime(chime: Chime): Clock {
    return new Clock(this.id, this.name, [...this.marks, chime].sort((a, b) => a.at - b.at));
  }
}
