import { fileURLToPath } from "node:url";
import production from "../playwright.config.mjs";

process.env.OWL_TEST_REACT = "1";

const projects = process.env.OWL_CHROMIUM_PATH
  ? production.projects.filter(project => project.name === "chromium").map(project => ({
    ...project, use: { ...project.use, launchOptions: { executablePath: process.env.OWL_CHROMIUM_PATH } }
  }))
  : production.projects;
export default {
  ...production,
  projects,
  testDir: "../tests/browser",
  outputDir: "../test-results/react-preview",
  reporter: [["list"]],
  webServer: {
    ...production.webServer,
    url: "http://127.0.0.1:4173/our-wishlist/",
    command: "npm run serve:react -- --port 4173 --strictPort --base /our-wishlist/",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    reuseExistingServer: false
  }
};
