import type { TimepieceView } from "@lap-tracker/schemas";
import type { Scope } from "@lap-tracker/store";
import { api } from "./api";
import { find, setText } from "./dom";
import { explain, type Failure, type Fields, onSubmit } from "./forms";
import { displayName, formatDate, formatTime, toId } from "./format";
import { type Action, beginning, timepieceCard } from "./timepiece";

const clock = find(document, "#clock");
const date = find(document, "#date");
const failure = find(document, "#failure");
const empty = find(document, "#empty");
const list = find(document, "#timepieces");
const scopes = find(document, "#scopes");

/** Every timepiece by id, as last read. */
let timepieces = new Map<string, TimepieceView>();
/** Those on the page. */
const cards = new Map<string, ReturnType<typeof timepieceCard>>();
/** When the next scheduled timepiece starts running. */
let nextStart = Infinity;

// ── Showing timepieces ──────────────────────────────────────────────

const inScope = ({ status }: TimepieceView, scope: Scope) =>
  scope === "all" || (scope === "active" ? status !== "closed" : status === scope);

/** Shows the timepieces in the chosen scope. Cards already on the page stay, with whatever is chosen in them. */
function show() {
  const scope = find<HTMLInputElement>(scopes, ":checked").value as Scope;
  const shown = [...timepieces.values()].filter((timepiece) => inScope(timepiece, scope));
  const ids = new Set(shown.map(({ id }) => id));
  for (const [id, { element }] of cards) {
    if (ids.has(id)) continue;
    element.remove();
    cards.delete(id);
  }
  shown.forEach((timepiece, index) => {
    const card = cards.get(timepiece.id) ?? timepieceCard(timepiece.id, mark);
    cards.set(timepiece.id, card);
    card.update(timepiece);
    const occupant = list.children[index] ?? null;
    if (occupant !== card.element) list.insertBefore(card.element, occupant);
  });
  empty.hidden = shown.length > 0;
}

async function refresh() {
  const { data, error } = await api.timekeeper.all.get();
  failure.hidden = !error;
  if (error) failure.textContent = `Could not read your timepieces: ${explain(error)}`;
  if (!data) return;
  timepieces = new Map(Object.entries(data.timepieces));
  nextStart = Math.min(...[...timepieces.values()].filter(({ status }) => status === "scheduled").map(beginning));
  show();
  offerTimepieces(find(alarm, "select[name=timepieceId]"), "alarm-clock");
  offerTimepieces(find(reminder, "select[name=timepieceId]"), "reminders");
}

// ── Changing them ───────────────────────────────────────────────────

type Written = { data: TimepieceView | null; error: Failure | null };

/** Tells the other tabs that what is stored has changed. */
const changes = new BroadcastChannel("lap-tracker");
changes.addEventListener("message", refresh);

/** Has a successful write show up here and in the other tabs. */
async function written(response: Promise<Written>) {
  const result = await response;
  if (result.data) {
    changes.postMessage("changed");
    await refresh();
  }
  return result;
}

const mark = (action: Action, timepieceId: string, time: string) => written(api.stopwatch[action].post({ timepieceId, time }));

/** The first of `id`, `id-2`, `id-3`… whose timepiece, if there is one, is `usable`. */
function numberedId(id: string, usable: (timepiece: TimepieceView) => boolean) {
  for (let number = 1; ; number++) {
    const candidate = number === 1 ? id : `${id}-${number}`;
    const timepiece = timepieces.get(candidate);
    if (!timepiece || usable(timepiece)) return { id: candidate, suffix: number === 1 ? "" : ` ${number}` };
  }
}

/** Offers the active timepieces to put something on, `usual` first: a new one of those if the last has been closed. */
function offerTimepieces(select: HTMLSelectElement, usual: string) {
  const { id } = numberedId(usual, ({ status }) => status !== "closed");
  const first = timepieces.get(id) ?? { id, name: id };
  const others = [...timepieces.values()].filter((timepiece) => timepiece.status !== "closed" && timepiece.id !== id);
  const chosen = select.value;
  select.replaceChildren(...[first, ...others].map((timepiece) => new Option(displayName(timepiece), timepiece.id)));
  select.value = chosen;
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

/** Has a form add something, one at a time, and brings what it added into view. */
function adds(form: HTMLFormElement, request: (fields: Fields) => Promise<Written>) {
  const button = find<HTMLButtonElement>(form, "button");
  onSubmit(form, async (fields) => {
    button.disabled = true;
    const result = await written(request(fields));
    button.disabled = false;
    if (result.data && !cards.has(result.data.id)) {
      find<HTMLInputElement>(scopes, "[value=active]").checked = true;
      show();
    }
    return result;
  });
}

adds(find(document, "#stopwatch"), async (fields) => {
  await refresh(); // so that the id is new, even just after the page has opened
  const name = fields.choice("name");
  const { id, suffix } = numberedId(toId(name) || "stopwatch", () => false);
  return api.stopwatch.start.post({ timepieceId: id, name: name && name + suffix, time: fields.time() });
});

const alarm = find<HTMLFormElement>(document, "#alarm");
adds(alarm, (fields) => api.alarm.add.post({ timepieceId: fields.text("timepieceId"), time: fields.time() }));

const reminder = find<HTMLFormElement>(document, "#reminder");
adds(reminder, (fields) =>
  api.reminder.add.post({ timepieceId: fields.text("timepieceId"), time: fields.time(), text: fields.choice("text") }),
);

// ── Keeping time ────────────────────────────────────────────────────

function tick() {
  const now = Date.now();
  setText(clock, formatTime(now));
  setText(date, formatDate(now));
  for (const card of cards.values()) card.tick(now);
  if (now >= nextStart) {
    nextStart = Infinity;
    refresh();
  }
  requestAnimationFrame(tick);
}

scopes.addEventListener("change", show);
refresh();
tick();
