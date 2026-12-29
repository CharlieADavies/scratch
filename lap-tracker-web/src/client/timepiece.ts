import type { ChimeView, TimepieceView } from "@lap-tracker/schemas";
import { find, setText } from "./dom";
import { type Failure, onSubmit } from "./forms";
import { formatDuration, formatInstant, formatReading } from "./format";

export type Action = "lap" | "end";

const isMarker = (mark: ChimeView) => mark.kind === "marker";

/** When a timepiece starts: its earliest marker. */
export const beginning = ({ marks }: TimepieceView) => Date.parse(marks.find(isMarker)?.at ?? "");

function row(...cells: (string | HTMLTableCellElement)[]) {
  const tr = document.createElement("tr");
  tr.append(
    ...cells.map((cell) => {
      if (typeof cell !== "string") return cell;
      const td = document.createElement("td");
      td.textContent = cell;
      return td;
    }),
  );
  return tr;
}

/** A timepiece on the page. `update` gives it a newer view to show; `tick` moves its readings on to `now`. */
export function timepieceCard(
  id: string,
  request: (action: Action, id: string, time: { time?: string }) => Promise<{ error: Failure | null }>,
) {
  const element = find(find<HTMLTemplateElement>(document, "#timepiece").content, "article").cloneNode(true) as HTMLElement;
  const form = find<HTMLFormElement>(element, "form");
  const otherTime = find<HTMLDetailsElement>(element, "details");
  const reading = find(element, "[data-reading]");
  const lap = find(element, "[data-lap]");

  let view: TimepieceView;
  let countdowns: { cell: HTMLTableCellElement; at: number }[] = [];

  onSubmit(form, (fields, action) => request(action as Action, id, fields.time()));
  form.addEventListener("reset", () => (otherTime.open = false));
  // A time that is out of sight must not apply to the next lap.
  otherTime.addEventListener("toggle", () => {
    if (!otherTime.open) find<HTMLInputElement>(otherTime, "input").value = "";
  });

  /** One row per mark. Alarms and reminders are not laps, so they count down instead of having a split. */
  const rows = () => {
    const start = beginning(view);
    let previous = start;
    let laps = 0;
    countdowns = [];
    return view.marks.map((mark) => {
      const at = Date.parse(mark.at);
      if (mark.kind === "alarm" || mark.kind === "reminder") {
        const cell = document.createElement("td");
        cell.colSpan = 2;
        countdowns.push({ cell, at });
        return row(mark.kind === "reminder" ? mark.text : "Alarm", cell, formatInstant(at));
      }
      const split = at - previous;
      previous = at;
      if (isMarker(mark) && laps++ === 0) return row("Start", "", "", formatInstant(at));
      return row(isMarker(mark) ? `Lap ${laps - 1}` : "End", formatReading(split), formatReading(at - start), formatInstant(at));
    });
  };

  const tick = (now: number) => {
    for (const { cell, at } of countdowns) setText(cell, at > now ? `in ${formatDuration(at - now + 999)}` : "passed");
    const start = beginning(view);
    if (view.status === "closed") return setText(reading, formatReading(Date.parse(view.marks.at(-1)?.at ?? "") - start));
    if (now < start) {
      setText(lap, "");
      return setText(reading, `starts in ${formatDuration(start - now + 999)}`);
    }
    const markers = view.marks.filter(isMarker).map((mark) => Date.parse(mark.at)).filter((at) => at <= now);
    setText(reading, formatReading(now - start));
    // The first lap's split is the reading itself.
    setText(lap, markers.length > 1 ? `Lap ${markers.length}: ${formatReading(now - (markers.at(-1) ?? start))}` : "");
  };

  const update = (next: TimepieceView) => {
    view = next;
    element.dataset.state = view.status;
    setText(find(element, "[data-name]"), view.name);
    setText(find(element, "[data-id]"), view.name === view.id ? "" : view.id);
    setText(find(element, "[data-status]"), view.status);
    find(element, "tbody").replaceChildren(...rows());
    tick(Date.now());
  };

  return { element, update, tick };
}
