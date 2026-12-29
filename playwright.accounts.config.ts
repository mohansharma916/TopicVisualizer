import { defineConfig, devices } from "@playwright/test";

// Tests accounts against the local backend: start it with `aws amplifygen3 local run` first, which starts the site too.
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.accounts.ts",
  reporter: "list",
  timeout: 60_000,
  use: { baseURL: "http://localhost:3000" },
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "safari", use: devices["Desktop Safari"] },
    { name: "iphone", use: devices["iPhone 15"] },
  ],
});
