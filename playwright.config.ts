import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real Next.js app plus the independent demo host site,
 * so the widget is exercised exactly as an external website would load it.
 */
const APP_PORT = 3000;
const DEMO_PORT = 4000;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${DEMO_PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: "pnpm dev",
      url: `http://localhost:${APP_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      env: { APP_ENV: "development", APP_MODE: "mock" },
    },
    {
      command: "pnpm demo:site",
      url: `http://localhost:${DEMO_PORT}`,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
