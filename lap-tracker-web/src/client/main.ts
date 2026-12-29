import type { TimepieceView } from "@lap-tracker/schemas";
import type { Scope } from "@lap-tracker/store";
import { api } from "./api";
import { find, setText } from "./dom";
import { type Failure, issuesOf, onSubmit } from "./forms";
import { formatDate, formatTime, toId } from "./format";
import { beginning, timepieceCard } from "./timepiece";

const clock = find(document, "#clock");
const date = find(document, "#date");
const failure = find(document, "#failure");
const empty = find(document, "#empty");
const list = find(document, "#timepieces");
const activeIds = find(document, "#active-ids");
const scopes = find(document, "#scopes");

const cards = new Map<string, ReturnType<typeof timepieceCard>>();
/** When the next scheduled timepiece shown here starts running. */
let nextStart = Infinity;

// ── Showing timepieces ──────────────────────────────────────────────

/** Shows exactly these timepieces, in this order. Cards already on the page stay, with whatever is typed into them. */
function show(timepieces: TimepieceView[]) {
  const ids = new Set(timepieces.map(({ id }) => id));
  for (const [id, { element }] of cards) {
    if (ids.has(id)) continue;
    element.remove();
    cards.delete(id);
  }
  timepieces.forEach((timepiece, index) => {
    const card = cards.get(timepiece.id) ?? timepieceCard(timepiece.id, mark);
    cards.set(timepiece.id, card);
    card.update(timepiece);
    const occupant = list.children[index] ?? null;
    if (occupant !== card.element) list.insertBefore(card.element, occupant);
  });

  empty.hidden = timepieces.length > 0;
  nextStart = Math.min(...timepieces.filter(({ status }) => status === "scheduled").map(beginning));
  activeIds.replaceChildren(
    ...timepieces.filter(({ status }) => status !== "closed").map(({ id }) => Object.assign(document.createElement("option"), { value: id })),
  );
}

async function refresh() {
  const scope = find<HTMLInputElement>(scopes, ":checked").value as Scope;
  const { data, error } = await (scope === "active" ? api.timekeeper.get() : api.timekeeper[scope].get());
  failure.hidden = !error;
  if (error) failure.textContent = `Could not read your timepieces: ${issuesOf(error).map(({ message }) => message).join(" ")}`;
  if (data) show(Object.values(data.timepieces));
}

// ── Changing them ───────────────────────────────────────────────────

/** Tells the other tabs that what is stored has changed. */
const changes = new BroadcastChannel("lap-tracker");
changes.addEventListener("message", refresh);

/** Has a successful write show up here and in the other tabs. */
async function written<Written extends { data: TimepieceView | null; error: Failure | null }>(response: Promise<Written>) {
  const result = await response;
  if (result.data) {
    changes.postMessage("changed");
    await refresh();
  }
  return result;
}

/** As `written`, for something just added: moves to the active timepieces if the current set leaves it out. */
async function added<Written extends { data: TimepieceView | null; error: Failure | null }>(response: Promise<Written>) {
  const result = await written(response);
  if (result.data && !cards.has(result.data.id)) {
    find<HTMLInputElement>(scopes, "[value=active]").checked = true;
    await refresh();
  }
  return result;
}

// Laps, starts and ends default to the instant of the click. The API's own default is when the
// request gets its turn at the database, which is some tens of milliseconds later.
const now = () => new Date().toISOString();

const mark = (action: "lap" | "end", timepieceId: string, { time = now() }: { time?: string }) =>
  written(api.stopwatch[action].post({ timepieceId, time }));

const stopwatch = find<HTMLFormElement>(document, "#stopwatch");
onSubmit(stopwatch, (fields) => {
  const { timepieceId = "" } = fields.text("timepieceId");
  return added(api.stopwatch.start.post({ timepieceId, time: now(), ...fields.text("name"), ...fields.time() }));
});

onSubmit(find(document, "#alarm"), (fields) => {
  const { time = "" } = fields.time();
  return added(api.alarm.add.post({ time, ...fields.text("timepieceId") }));
});

onSubmit(find(document, "#reminder"), (fields) => {
  const { time = "" } = fields.time();
  const { text = "" } = fields.text("text");
  return added(api.reminder.add.post({ time, text, ...fields.text("timepieceId") }));
});

// The id follows the name until it is edited by hand.
const nameInput = find<HTMLInputElement>(stopwatch, "[name=name]");
const idInput = find<HTMLInputElement>(stopwatch, "[name=timepieceId]");
let suggestedId = "";
nameInput.addEventListener("input", () => {
  if (idInput.value !== suggestedId && idInput.value !== "") return;
  idInput.value = suggestedId = toId(nameInput.value);
});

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

scopes.addEventListener("change", refresh);
refresh();
tick();
