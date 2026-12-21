import production from "../playwright.config.mjs";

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
    command: "npm run serve:react -- --port 4173 --strictPort",
    cwd: new URL("..", import.meta.url).pathname,
    reuseExistingServer: false
  }
};
