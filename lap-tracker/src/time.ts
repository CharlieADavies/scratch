/** Returns the current instant as epoch milliseconds. Injected so tests can control time. */
export type TimeSource = () => number;

export const DAY_MS = 24 * 60 * 60 * 1000;

export const toIso = (ms: number) => new Date(ms).toISOString();
