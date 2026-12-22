import { fileURLToPath } from "node:url";
import {defineConfig} from "@playwright/test";
const baseURL="http://127.0.0.1:4390";
process.env.OWL_PRICE_FIXTURE="1";process.env.OWL_TEST_REACT="1";
export default defineConfig({testDir:"../browser",grep:/estimate rollout/,workers:1,reporter:"list",
  outputDir:"../../test-results/price-fixture",
  use:{baseURL,actionTimeout:5500,browserName:"chromium",launchOptions:process.env.OWL_CHROMIUM_PATH?{executablePath:process.env.OWL_CHROMIUM_PATH}:{}},
  // Primary target is the actual checked-in Pages site, not a feature-forced build.
  webServer:[
    {command:"node scripts/preview-server.mjs",env:{PORT:"4390"},cwd:fileURLToPath(new URL("../../",import.meta.url)),
      url:baseURL+"/our-wishlist/",reuseExistingServer:false},
    {command:"npm run build:react -- --outDir ../test-results/price-disabled && node scripts/preview-server.mjs test-results/price-disabled",
      env:{PORT:"4391",VITE_OURWISHLIST_PRICE:"0"},cwd:fileURLToPath(new URL("../../",import.meta.url)),
      url:"http://127.0.0.1:4391/our-wishlist/",reuseExistingServer:false}
  ]
});
