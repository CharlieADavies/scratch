import type { ValidationFailure } from "@lap-tracker/schemas";
import { find, setText } from "./dom";
import { formatHour, localiseInstants } from "./format";

/** What a request failed with, as Eden returns it. */
export type Failure = { value: unknown };

/** Why a request failed, in the reader's own time zone. */
export function explain({ value }: Failure): string {
  if (typeof value === "object" && value !== null && "issues" in value) {
    return (value as ValidationFailure).issues.map(({ message }) => localiseInstants(message)).join(" ");
  }
  return value instanceof Error ? value.message : String(value);
}

const MINUTE = 60_000;

/** What is chosen in a form, as of when this was created. */
export class Fields {
  readonly #data: FormData;
  readonly #now = Date.now();

  constructor(form: HTMLFormElement) {
    this.#data = new FormData(form);
  }

  text(name: string): string {
    return String(this.#data.get(name) ?? "");
  }

  /** The option chosen in a `Choice` between texts, or what was typed in place of one. */
  choice(name: string): string {
    const chosen = this.text(name);
    return chosen === "other" ? this.text(`other-${name}`) : chosen;
  }

  /** The instant picked with a `When`. */
  time(): string {
    const minutes = this.text("minutes");
    const picked = new Date(`${this.text("date")}T${this.text("hour")}:${this.text("minute")}`);
    return (minutes === "other" ? picked : new Date(this.#now + Number(minutes) * MINUTE)).toISOString();
  }
}

/** Readies the form's `When`: hours as the reader writes them, starting from the current time. */
function prepareTimePicker(form: HTMLFormElement) {
  const date = find<HTMLInputElement>(form, "[name=date]");
  const hour = find<HTMLSelectElement>(form, "[name=hour]");
  const minute = find<HTMLSelectElement>(form, "[name=minute]");
  for (const option of hour.options) option.text = formatHour(Number(option.value));

  const pickTime = find<HTMLInputElement>(form, "[name=minutes][value=other]");
  pickTime.addEventListener("change", () => {
    const now = new Date();
    // Its own setter rather than `value`, which would need today's date spelled out in local time.
    date.valueAsNumber = now.getTime() - now.getTimezoneOffset() * MINUTE;
    hour.selectedIndex = now.getHours();
    minute.selectedIndex = now.getMinutes();
  });
  // Only while it is on show: a hidden field that is missing would block the form without a word.
  form.addEventListener("change", () => (date.required = pickTime.checked));
  form.addEventListener("reset", () => (date.required = false));
  // Browsers otherwise only open the calendar from its small icon.
  date.addEventListener("click", () => date.showPicker());
}

/** Has `form` make a request when submitted. Goes back to its first choices if that succeeds, or says why it did not. */
export function onSubmit(
  form: HTMLFormElement,
  request: (fields: Fields, action: string) => Promise<{ error: Failure | null }>,
) {
  prepareTimePicker(form);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { error } = await request(new Fields(form), event.submitter?.getAttribute("value") ?? "");
    setText(find(form, ".issue"), error ? explain(error) : "");
    if (!error) form.reset();
  });
}
