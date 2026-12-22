import {defineConfig} from "@playwright/test";
import {fileURLToPath} from "node:url";
const cwd=fileURLToPath(new URL("../../",import.meta.url));
process.env.OWL_TRASH_FIXTURE="1";process.env.OWL_TEST_REACT="1";
export default defineConfig({testDir:"../browser",grep:/wish trash rollout/,workers:1,reporter:"list",
  outputDir:"../../test-results/trash-fixture",timeout:35000,
  use:{baseURL:"http://127.0.0.1:4394",actionTimeout:5500,browserName:"chromium",
    launchOptions:process.env.OWL_CHROMIUM_PATH?{executablePath:process.env.OWL_CHROMIUM_PATH}:{}},
  webServer:[{cwd,env:{PORT:"4394"},
    command:"node scripts/preview-server.mjs",
    url:"http://127.0.0.1:4394/our-wishlist/",reuseExistingServer:false},
    {cwd,env:{PORT:"4395",VITE_OURWISHLIST_TRASH:"0"},
    command:"npm run build:react -- --outDir ../test-results/trash-disabled && node scripts/preview-server.mjs test-results/trash-disabled",
    url:"http://127.0.0.1:4395/our-wishlist/",reuseExistingServer:false},
    {cwd,env:{PORT:"4396",VITE_OURWISHLIST_TRASH:"recovery"},
    command:"npm run build:react -- --outDir ../test-results/trash-recovery && node scripts/preview-server.mjs test-results/trash-recovery",
    url:"http://127.0.0.1:4396/our-wishlist/",reuseExistingServer:false}]});
