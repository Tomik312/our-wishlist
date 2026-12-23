import { fileURLToPath } from "node:url";
import {defineConfig} from "@playwright/test";
const baseURL = "http://127.0.0.1:4297";
process.env.OWL_CATEGORY_FIXTURE = "1";
process.env.OWL_TEST_REACT = "1";
export default defineConfig({
  testDir: "../browser", grep: /category rollout|Duet heart-plus add action|idea collections: no repeats|edit conflict: received changes/, reporter: "list",
  outputDir: "../../test-results/category-fixture", timeout: 35000, workers: 1,
  use: {baseURL, actionTimeout: 5000, browserName:"chromium",
    launchOptions: process.env.OWL_CHROMIUM_PATH ? {executablePath:process.env.OWL_CHROMIUM_PATH} : {}},
  webServer: [
    // The test target is the exact checked-in Pages artifact, not a flag-forced test build.
    {command:"node scripts/preview-server.mjs", env:{PORT:"4297"}, cwd:fileURLToPath(new URL("../../",import.meta.url)),
      url:baseURL+"/our-wishlist/", reuseExistingServer:false},
    {command:"npm run build:react -- --outDir ../test-results/category-built-off && node scripts/preview-server.mjs test-results/category-built-off",
      env:{VITE_OURWISHLIST_CATEGORIES:"0",PORT:"4298"}, cwd:fileURLToPath(new URL("../../",import.meta.url)),
      url:"http://127.0.0.1:4298/our-wishlist/", reuseExistingServer:false}
  ]
});
