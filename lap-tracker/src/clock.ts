/** Something that happens at a moment, in epoch milliseconds. */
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

/** Set for a moment that has yet to come. Stands alone, on no clock. */
export interface Alarm extends Chime {
  readonly kind: "alarm";
}

/** An alarm that says what it is for. */
export interface Reminder extends Chime {
  readonly kind: "reminder";
  readonly message: string;
}

/** The chimes that sit on a clock's timeline. */
export type Mark = Marker | End;

/** A chime once the store has given it an id. */
export type Saved<C extends Chime> = C & { readonly id: number };

export const marker = (at: number): Marker => ({ kind: "marker", at });
export const end = (at: number): End => ({ kind: "end", at });
export const alarm = (at: number): Alarm => ({ kind: "alarm", at });
export const reminder = (at: number, message: string): Reminder => ({ kind: "reminder", at, message });

/**
 * A named timeline of marks. It always holds at least one, kept in time order;
 * it is closed once its last mark is an `End`.
 */
export class Clock {
  constructor(
    readonly id: number,
    readonly name: string,
    readonly marks: readonly Mark[],
  ) {}

  /** The earliest mark. */
  beginning(): Mark {
    return this.marks.reduce((earliest, mark) => (mark.at < earliest.at ? mark : earliest));
  }

  /** The latest mark — an `End` if the clock is closed. */
  end(): Mark {
    return this.marks.reduce((latest, mark) => (mark.at >= latest.at ? mark : latest));
  }

  /** This clock with one more mark, slotted into time order. */
  chime(mark: Mark): Clock {
    return new Clock(this.id, this.name, [...this.marks, mark].sort((a, b) => a.at - b.at));
  }
}
