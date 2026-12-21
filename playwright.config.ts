import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const URL = "http://localhost:3001";

/** Runs against the production build and the local Supabase. `pnpm test:e2e` resets the demo data first. */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // A retry would hide a flaky test, and the data would no longer be fresh.
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: URL,
    // Set to "msedge" or "chrome" to use an installed browser instead of downloading one.
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm start",
    url: `${URL}/login`,
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
  },
});
