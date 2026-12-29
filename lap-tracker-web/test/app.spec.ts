import { expect, type Page, test } from "@playwright/test";

// Playwright gives each test a browser context of its own, so each starts without a database.

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Nothing to show here yet.")).toBeVisible();
});

const card = (page: Page, name: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
const marks = (page: Page, name: string) => card(page, name).locator("tbody tr td:first-child");

/** Local time, `offsetMs` from now, as a `datetime-local` input takes it. */
const localTime = (page: Page, offsetMs: number) =>
  page.evaluate((offset) => {
    const at = Date.now() + offset;
    return new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  }, offsetMs);

const HOUR = 3_600_000;

async function start(page: Page, name: string) {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(card(page, name)).toBeVisible();
}

async function addReminder(page: Page, text: string, timepieceId: string) {
  await page.getByText("Reminder", { exact: true }).click();
  const form = page.locator("#reminder");
  await form.getByLabel("Remind me to").fill(text);
  await form.getByLabel("Time", { exact: true }).fill(await localTime(page, HOUR));
  await form.getByLabel("Timepiece id").fill(timepieceId);
  await form.getByRole("button").click();
}

test("times a stopwatch from start to end", async ({ page }) => {
  await start(page, "Morning run");
  const run = card(page, "Morning run");
  await expect(run).toContainText("morning-run");
  await expect(run).toContainText("running");

  await run.getByRole("button", { name: "Lap" }).click();
  await expect(marks(page, "Morning run")).toHaveText(["Start", "Lap 1"]);

  await run.getByRole("button", { name: "End" }).click();
  await expect(run).toBeHidden();
  await page.getByText("Closed", { exact: true }).click();
  await expect(marks(page, "Morning run")).toHaveText(["Start", "Lap 1", "End"]);
  await expect(run.getByRole("button", { name: "Lap" })).toBeHidden();
});

test("keeps timepieces across a reload", async ({ page }) => {
  await start(page, "Swim");
  await addReminder(page, "2026-01-01", "swim");
  await expect(marks(page, "Swim")).toHaveText(["Start", "2026-01-01"]);

  await page.reload();
  await expect(marks(page, "Swim")).toHaveText(["Start", "2026-01-01"]);
});

test("shows what the API rejects, next to the field it concerns", async ({ page }) => {
  await start(page, "Run");
  await page.getByLabel("Name").fill("Run");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator("#stopwatch [data-issue=timepieceId]")).toHaveText("A timepiece with id run already exists");

  await addReminder(page, "Drink", "run");
  await expect(marks(page, "Run")).toHaveText(["Start", "Drink"]);
  await card(page, "Run").getByRole("button", { name: "End" }).click();
  await expect(card(page, "Run").getByRole("alert")).toContainText("Must be after the timepiece's latest lap, alarm or reminder");
});

test("adds a lap at another time", async ({ page }) => {
  await start(page, "Run");
  const run = card(page, "Run");
  await run.getByText("At another time").click();
  await run.getByLabel("Lap or end at").fill(await localTime(page, -HOUR));
  await run.getByRole("button", { name: "Lap" }).click();
  await expect(marks(page, "Run")).toHaveText(["Start", "Lap 1"]);
  await expect(run.locator("[data-reading]")).toHaveText(/^1:00:0/);
});

test("shows a scheduled stopwatch as running once its start arrives", async ({ page }) => {
  await page.getByLabel("Name").fill("Race");
  await page.getByLabel("Start at").fill(await localTime(page, 3_000));
  await page.getByRole("button", { name: "Start" }).click();
  await expect(card(page, "Race")).toContainText("starts in");
  await expect(card(page, "Race")).toContainText("running");
});

test("shares one database between tabs", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/");
  await start(page, "Run");
  await expect(card(other, "Run")).toBeVisible();

  const laps = 10;
  await Promise.all(
    [page, other].map(async (tab) => {
      for (let lap = 0; lap < laps; lap++) await card(tab, "Run").getByRole("button", { name: "Lap" }).click();
    }),
  );
  for (const tab of [page, other]) await expect(marks(tab, "Run")).toHaveCount(1 + 2 * laps);
});

test("keeps the database when one of its files fails to open", async ({ page, context }) => {
  await start(page, "Run");

  // The first handle SQLite asks for only probes for support; the second is for a file of its own.
  const failOnce = `{
    const open = FileSystemFileHandle.prototype.createSyncAccessHandle;
    let calls = 0;
    FileSystemFileHandle.prototype.createSyncAccessHandle = function () {
      return ++calls === 2 ? Promise.reject(new Error("Disk trouble")) : open.call(this);
    };
  }`;
  const workerScript = "**/_astro/index-*.js";
  await context.route(workerScript, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${failOnce}\n${await response.text()}` });
  });
  await page.reload();
  await expect(page.getByText("Could not read your timepieces: Disk trouble")).toBeVisible();

  await context.unroute(workerScript);
  await page.reload();
  await expect(card(page, "Run")).toBeVisible();
});
