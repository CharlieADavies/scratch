import { expect, type Page, test } from "@playwright/test";

// Playwright gives each test a browser context of its own, so each starts without a database.

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Nothing to show here yet.")).toBeVisible();
});

const card = (page: Page, name: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
const marks = (page: Page, name: string) => card(page, name).locator("tbody tr td:first-child");

const option = (scope: Page | ReturnType<typeof card>, name: string) => scope.getByText(name, { exact: true }).locator("visible=true");

/** Names it `name`, which must be one of the options. */
async function start(page: Page, name: string) {
  await option(page, name).click();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(card(page, name)).toBeVisible();
}

async function addReminder(page: Page, text: string, timepiece: string) {
  await page.getByText("Reminder", { exact: true }).click();
  await option(page, text).click();
  await page.locator("#reminder").getByLabel("On").selectOption(timepiece);
  await page.getByRole("button", { name: "Add reminder" }).click();
}

test("needs no more than one tap for a stopwatch, an alarm or a reminder", async ({ page }) => {
  await page.getByRole("button", { name: "Start" }).click();
  await expect(marks(page, "Stopwatch")).toHaveText(["Start"]);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(marks(page, "Stopwatch 2")).toHaveText(["Start"]);

  await page.getByText("Alarm", { exact: true }).click();
  await page.getByRole("button", { name: "Add alarm" }).click();
  await expect(marks(page, "Alarm clock")).toHaveText(["Start", "Alarm"]);
  await expect(card(page, "Alarm clock")).toContainText(/in 0:0[45]:/);

  await page.getByText("Reminder", { exact: true }).click();
  await page.getByRole("button", { name: "Add reminder" }).click();
  await expect(marks(page, "Reminders")).toHaveText(["Start", "Drink water"]);
});

test("times a stopwatch from start to end", async ({ page }) => {
  await start(page, "Run");
  const run = card(page, "Run");
  await expect(run).toContainText("running");

  await run.getByRole("button", { name: "Lap" }).click();
  await expect(marks(page, "Run")).toHaveText(["Start", "Lap 1"]);

  await run.getByRole("button", { name: "End" }).click();
  await expect(run).toBeHidden();
  await page.getByText("Closed", { exact: true }).click();
  await expect(marks(page, "Run")).toHaveText(["Start", "Lap 1", "End"]);
  await expect(run.getByRole("button", { name: "Lap" })).toBeHidden();
});

test("keeps timepieces across a reload", async ({ page }) => {
  await start(page, "Swim");
  await addReminder(page, "Stretch", "Swim");
  await expect(marks(page, "Swim")).toHaveText(["Start", "Stretch"]);

  await page.reload();
  await expect(marks(page, "Swim")).toHaveText(["Start", "Stretch"]);
});

test("takes a name that is typed instead", async ({ page }) => {
  await option(page, "Something else").click();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.locator("#stopwatch").getByRole("alert")).toHaveText("Name must not be empty");

  await page.getByLabel("Another name").fill("Café 早");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(card(page, "Café 早")).toBeVisible();
  await expect(page.getByLabel("Another name")).toBeHidden();
});

test("says why the API rejects a request", async ({ page }) => {
  await start(page, "Run");
  await addReminder(page, "Head out", "Run");
  await expect(marks(page, "Run")).toHaveText(["Start", "Head out"]);
  await card(page, "Run").getByRole("button", { name: "End" }).click();
  await expect(card(page, "Run").getByRole("alert")).toContainText("Must be after the timepiece's latest lap, alarm or reminder");
});

test("starts a new alarm clock once the last one is closed", async ({ page }) => {
  await page.getByText("Alarm", { exact: true }).click();
  await page.clock.install();
  await page.getByRole("button", { name: "Add alarm" }).click();
  await expect(card(page, "Alarm clock")).toBeVisible();
  await page.clock.fastForward("06:00");
  await card(page, "Alarm clock").getByRole("button", { name: "End" }).click();
  await expect(card(page, "Alarm clock")).toBeHidden();

  await expect(page.locator("#alarm").getByLabel("On")).toHaveValue("alarm-clock-2");
});

test("adds a lap at another time", async ({ page }) => {
  await start(page, "Run");
  const run = card(page, "Run");
  await run.getByText("At another time").click();
  await option(run, "5 min ago").click();
  await run.getByRole("button", { name: "Lap" }).click();
  await expect(marks(page, "Run")).toHaveText(["Start", "Lap 1"]);
  await expect(run.locator("[data-reading]")).toHaveText(/^0:05:0/);

  // Closing it forgets the choice, so the next lap is now.
  await expect(option(run, "5 min ago")).toHaveCount(0);
  await run.getByRole("button", { name: "Lap" }).click();
  await expect(marks(page, "Run")).toHaveText(["Start", "Lap 1", "Lap 2"]);
  await expect(run.locator("[data-reading]")).toHaveText(/^0:05:0/);
});

test("picks a date and time", async ({ page }) => {
  await page.getByText("Alarm", { exact: true }).click();
  const form = page.locator("#alarm");
  await option(page, "Pick a time").click();
  const today = await page.evaluate(() => new Date().toLocaleDateString("sv"));
  await expect(form.getByLabel("Date")).toHaveValue(today);

  await form.getByLabel("Date").fill("2099-03-04");
  await form.getByLabel("Hour", { exact: true }).selectOption("7 AM");
  await form.getByLabel("Minute").selectOption("05");
  await form.getByRole("button").click();
  await expect(card(page, "Alarm clock")).toContainText(/Mar 4, 2099 7:05:00\sAM/);

  // Back to the first choice, with nothing left over from the picker.
  await form.getByRole("button").click();
  await expect(marks(page, "Alarm clock")).toHaveText(["Start", "Alarm", "Alarm"]);
});

test("shows a scheduled stopwatch as running once its start arrives", async ({ page }) => {
  // The worker's clock is the real one. With the page's a little behind, "in 1 min" is soon.
  await page.clock.install({ time: Date.now() - 58_000 });
  await option(page, "In 1 min").click();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(card(page, "Stopwatch")).toContainText("scheduled");
  await expect(card(page, "Stopwatch")).toContainText("starts in");

  await page.waitForTimeout(2_500);
  await page.clock.fastForward("01:00");
  await expect(card(page, "Stopwatch")).toContainText("running");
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
