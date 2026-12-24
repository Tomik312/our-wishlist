// Verifies the actual packaged demo, not a Playwright-injected SDK.
// No traffic other than the local fixture server is allowed.
import { chromium, webkit } from "@playwright/test";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
const port = process.env.OWL_FIXTURE_PORT || "4333";
const base = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["scripts/preview-server.mjs", "react-preview/dist-design-fixture"],
  {env:{...process.env,PORT:port},stdio:["ignore","pipe","inherit"]});
try {
  await once(server.stdout,"data");
  for (const [type, engine, viewport] of [
    ["chromium",chromium,{width:390,height:844}],
    ["webkit",webkit,{width:390,height:844}],
    ["chromium",chromium,{width:1366,height:850}]
  ]) {
    const browser = await engine.launch(type==="chromium" && process.env.OWL_CHROMIUM_PATH
      ? {executablePath:process.env.OWL_CHROMIUM_PATH} : {});
    try {
      const context=await browser.newContext({viewport,hasTouch:viewport.width<600,isMobile:viewport.width<600,
        reducedMotion:"reduce",serviceWorkers:"block"});
      const unexpected=[],errors=[];
      await context.route("**/*",route=>{
        if(new URL(route.request().url()).origin===base)return route.continue();
        unexpected.push(route.request().url());return route.abort();
      });
      const page=await context.newPage();
      page.on("pageerror",error=>errors.push(String(error)));
      await page.goto(base);
      await page.locator("#onboardingSkip").click();
      await page.waitForFunction(()=>document.querySelector("#connectionStatus")?.dataset.state==="connected" &&
        document.querySelectorAll("#wishList .wish").length===4);
      assert(await page.locator("#fixture-badge").isVisible());
      assert.equal(await page.evaluate(()=>window.__supabaseMockCalls.find(c=>c.type==="createClient").url),
        "https://isolated-design-preview.invalid");
      const fab=page.locator("#addWishToggle");
      await fab.click();await page.locator("#wishInput").fill("Демонстрационное желание");
      await page.locator("#wishInput").press("Enter");
      // Existing submit handler performs a simulated write in the in-memory SDK.
      await page.waitForFunction(()=>document.querySelectorAll("#wishList .wish").length===5);
      const shell=page.locator("#appShell");
      if(viewport.width<600) await page.locator("#sidebarToggle").click();
      await page.locator("#themeToggle").click();
      if(viewport.width<600) await page.keyboard.press("Escape");
      assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
      assert(await page.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
      assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
      console.log(type,viewport.width,"px: synthetic create, theme, zero external requests");
    } finally {await browser.close();}
  }
} finally {server.kill();}
