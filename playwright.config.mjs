import { readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";
const pagesReact = readFileSync(new URL("./index.html", import.meta.url), "utf8").includes('id="react-root"');
if (pagesReact) process.env.OWL_TEST_REACT = "1";
const chromiumPath = process.env.OWL_CHROMIUM_PATH;
const isCI = Boolean(process.env.CI);
export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "test-results",
  fullyParallel: true,
  timeout: 30000,
  expect: { timeout: 8000 },
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    actionTimeout: 10000,
    navigationTimeout: 15000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure"
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium", ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}) } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } }
  ],
  webServer: {
    command: "node scripts/preview-server.mjs",
    url: `http://127.0.0.1:4173${pagesReact ? "/our-wishlist/" : ""}`,
    reuseExistingServer: !isCI,
    timeout: 15000
  }
});
