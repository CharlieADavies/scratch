import { defineConfig } from "@playwright/test";

const url = "http://localhost:4327";

export default defineConfig({
  testDir: "test",
  fullyParallel: true,
  use: { baseURL: url },
  webServer: { command: "astro preview --ignore-lock --port 4327", url },
});
