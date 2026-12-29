/** A moment on a clock's timeline, in epoch milliseconds. */
export interface Chime {
  readonly kind: "marker" | "end";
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

export const marker = (at: number): Marker => ({ kind: "marker", at });
export const end = (at: number): End => ({ kind: "end", at });

/**
 * A named timeline of chimes. It always holds at least one, kept in time order;
 * it is closed once its last chime is an `End`.
 */
export class Clock {
  constructor(
    readonly id: number,
    readonly name: string,
    readonly marks: readonly Chime[],
  ) {}

  /** The earliest chime. */
  beginning(): Chime {
    return this.marks.reduce((earliest, chime) => (chime.at < earliest.at ? chime : earliest));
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
