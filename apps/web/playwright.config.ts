import { defineConfig, devices } from "@playwright/test";

const ci = !!process.env.CI;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? "github" : "list",
  use: { baseURL: "http://localhost:3000", trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: ci ? "pnpm start" : "pnpm dev",
      url: "http://localhost:3000",
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
    {
      command: ci
        ? "pnpm --filter @nearspace/realtime start"
        : "pnpm --filter @nearspace/realtime dev",
      url: "http://localhost:2567/health",
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
  ],
});
