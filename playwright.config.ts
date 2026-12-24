import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  timeout: 60000,
  expect: { timeout: 12000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["json", { outputFile: process.env.KIRDAAR_E2E_REPORT || ".reports/e2e.json" }], ["list"]],
  use: {
    baseURL: process.env.KIRDAAR_URL || `http://127.0.0.1:${process.env.KIRDAAR_PORT || "8787"}`,
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
  },
  webServer: process.env.KIRDAAR_URL
    ? undefined
    : {
        command: `node scripts/test-serve.mjs --port ${process.env.KIRDAAR_PORT || "8787"} --public on --caps high`,
        url: `http://127.0.0.1:${process.env.KIRDAAR_PORT || "8787"}/api/health`,
        reuseExistingServer: false,
        timeout: 120000,
        stdout: "pipe",
        stderr: "pipe",
      },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
