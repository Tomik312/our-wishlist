import {defineConfig} from "@playwright/test";
import {fileURLToPath} from "node:url";
const cwd=fileURLToPath(new URL("../../",import.meta.url));process.env.OWL_DISCUSSION_FIXTURE="1";process.env.OWL_TEST_REACT="1";
const target=process.env.OWL_DISCUSSION_TARGET??"fixture";
const port=target==="staging"?4787:target==="off"?4788:target==="bad"?4789:4786,baseURL="http://127.0.0.1:"+port;
const built=target==="staging"?"discussion-staging":target==="off"?"discussion-off":target==="bad"?"discussion-bad":"discussion-built";
export default defineConfig({testDir:"../browser",testMatch:"ourwishlist.spec.mjs",grep:/local SQL discussion/,workers:1,fullyParallel:false,timeout:110000,expect:{timeout:8000},outputDir:"../../test-results/discussion-browser",reporter:"list",use:{baseURL,actionTimeout:8000,trace:"off"},projects:[{name:"chromium",use:{browserName:"chromium",launchOptions:{executablePath:process.env.OWL_CHROMIUM_PATH||"/usr/bin/chromium"}}},{name:"webkit",use:{browserName:"webkit"}}],webServer:{command:"node scripts/preview-server.mjs test-results/"+built,env:{PORT:String(port)},url:baseURL+"/our-wishlist/",cwd,reuseExistingServer:false}});
