import { defineConfig, devices } from "@playwright/test";

// reuses a running `npm run dev` (Next 16 allows only one dev server per project)
const PORT = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/warm-up.ts",
  // the long trade flows take ~15 s alone, but several times that while 4 workers share the dev server
  timeout: 120_000,
  // the dev server compiles each page the first time it is opened; with several workers at once
  // that alone can take longer than the default 5 s, which made screens look "missing"
  expect: { timeout: 15_000 },
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/api/sheets?period=2030-01`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
