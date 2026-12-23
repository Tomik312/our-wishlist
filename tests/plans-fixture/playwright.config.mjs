import { fileURLToPath } from "node:url";
import {defineConfig} from "@playwright/test";
const baseURL="http://127.0.0.1:4307";
process.env.OWL_PLANS_FIXTURE="1";process.env.OWL_TEST_REACT="1";
export default defineConfig({testDir:"../browser",grep:/plans rollout|wish actions keep keyboard position/,workers:1,reporter:"list",
 outputDir:"../../test-results/plans-ui",use:{baseURL,actionTimeout:7000,browserName:"chromium",
 launchOptions:process.env.OWL_CHROMIUM_PATH?{executablePath:process.env.OWL_CHROMIUM_PATH}:{}},
 webServer:[{command:"node scripts/preview-server.mjs",cwd:fileURLToPath(new URL("../../",import.meta.url)),env:{PORT:"4307"},url:baseURL+"/our-wishlist/",reuseExistingServer:false},
 {command:"npm run build:react -- --outDir ../test-results/plans-built-off && node scripts/preview-server.mjs test-results/plans-built-off",cwd:fileURLToPath(new URL("../../",import.meta.url)),env:{PORT:"4308",VITE_OURWISHLIST_PLANS:"0"},url:"http://127.0.0.1:4308/our-wishlist/",reuseExistingServer:false}]});
