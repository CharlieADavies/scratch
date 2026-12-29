const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;

const pad = (value: number) => String(value).padStart(2, "0");

/** Whole seconds, e.g. `1:02:03`, or `2d 1:02:03` from a day up. */
export function formatDuration(ms: number): string {
  const days = Math.floor(ms / DAY);
  const seconds = Math.floor(ms / SECOND) % (DAY / SECOND);
  const clock = `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return days > 0 ? `${days}d ${clock}` : clock;
}

/** As `formatDuration`, to the tenth of a second. */
export const formatReading = (ms: number) => `${formatDuration(ms)}.${Math.floor((ms % SECOND) / 100)}`;

const time = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** The time of day, kept on one line. */
export const formatTime = (ms: number) => time.format(ms).replaceAll(" ", "\u00a0");
export const formatDate = (ms: number) => longDate.format(ms);

/** The time of day, after the date if that is not today. */
export const formatInstant = (ms: number) =>
  new Date(ms).toDateString() === new Date().toDateString() ? formatTime(ms) : `${shortDate.format(ms)} ${formatTime(ms)}`;

/** The API's messages quote instants in UTC; this puts them in the reader's own time. */
export const localiseInstants = (message: string) =>
  message.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (iso) => formatInstant(Date.parse(iso)));

/** An id the API accepts, made from a name: "Morning run!" → "morning-run". */
export const toId = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");
