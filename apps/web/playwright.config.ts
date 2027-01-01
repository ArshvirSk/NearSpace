import { defineConfig, devices } from "@playwright/test";

const ci = !!process.env.CI;
const testWebPort = 3001;
const testRealtimePort = 2568;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? "github" : "list",
  use: { baseURL: `http://localhost:${testWebPort}`, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: ci ? `pnpm start -p ${testWebPort}` : `pnpm dev -p ${testWebPort}`,
      url: `http://localhost:${testWebPort}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        NEXT_DIST_DIR: ".next-test",
        NEXT_PUBLIC_REALTIME_URL: `ws://localhost:${testRealtimePort}`,
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      },
    },
    {
      command: ci
        ? "pnpm --filter @nearspace/realtime start"
        : "pnpm --filter @nearspace/realtime dev",
      url: `http://localhost:${testRealtimePort}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...process.env,
        PORT: String(testRealtimePort),
        NEARSPACE_TEST_DB: "1",
        ALLOWED_ORIGINS: `http://localhost:${testWebPort}`,
      },
    },
  ],
});
