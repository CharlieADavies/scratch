import type { ValidationFailure } from "@lap-tracker/schemas";
import { localiseInstants } from "./format";

/** What a request failed with, as Eden returns it. */
export type Failure = { value: unknown };

/** Failures other than a rejected request concern no field in particular, and get an empty path. */
export function issuesOf({ value }: Failure): ValidationFailure["issues"] {
  if (typeof value === "object" && value !== null && "issues" in value) return (value as ValidationFailure).issues;
  return [{ path: "", message: value instanceof Error ? value.message : String(value) }];
}

/** Shows each issue by the field it is about, or by the form's button if there is no such field. */
function showIssues(form: HTMLFormElement, issues: ValidationFailure["issues"]) {
  const slots = [...form.querySelectorAll<HTMLElement>("[data-issue]")];
  const fields = slots.map((slot) => slot.dataset.issue);
  for (const slot of slots) {
    const field = slot.dataset.issue;
    const own = issues.filter(({ path }) => (fields.includes(path) ? path : "") === field);
    slot.textContent = own.map(({ message }) => localiseInstants(message)).join(" ");
    if (field) form.querySelector(`[name="${field}"]`)?.toggleAttribute("aria-invalid", own.length > 0);
  }
}

/** The form's filled-in fields, with times as instants. Blank ones are left out, so the API's defaults apply. */
export class Fields {
  readonly #data: FormData;

  constructor(form: HTMLFormElement) {
    this.#data = new FormData(form);
  }

  text<Name extends string>(name: Name): { [Key in Name]?: string } {
    const value = this.#data.get(name);
    return (typeof value === "string" && value !== "" ? { [name]: value } : {}) as { [Key in Name]?: string };
  }

  /** `datetime-local` inputs hold local time without an offset. */
  time(): { time?: string } {
    const { time } = this.text("time");
    return time ? { time: new Date(time).toISOString() } : {};
  }
}

/** Has `form` make a request when submitted, and clears it if that succeeds. */
export function onSubmit(
  form: HTMLFormElement,
  request: (fields: Fields, action: string) => Promise<{ error: Failure | null }>,
) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { error } = await request(new Fields(form), event.submitter?.getAttribute("value") ?? "");
    showIssues(form, error ? issuesOf(error) : []);
    if (!error) form.reset();
  });
}
