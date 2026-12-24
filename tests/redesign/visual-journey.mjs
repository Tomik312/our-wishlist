import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// A user's route, not a pixel-golden: the same fixture is useful before and after a design change.
// The shared suite supplies synthetic Telegram, session and Realtime state.
export function runRedesignJourney({test, expect, installSafeAppMocks}) {
  for (const [width, height] of [[390,844],[1366,850]]) {
    test(`redesign: inspect a priority and return to an unsaved draft at ${width}px`, async ({browser,browserName,baseURL}, info) => {
      const touch=width<600;
      const context=await browser.newContext({baseURL, locale:"ru-RU", viewport:{width,height},
        hasTouch:touch,isMobile:touch && browserName!=="firefox",colorScheme:"light",
        reducedMotion:"reduce",serviceWorkers:"block"});
      try {
        const page=await context.newPage(),unexpectedOrigins=[],writeCounts=()=>page.evaluate(()=>{
          const s=window.__ourWishlistTestState;return [s.wishWriteCount,s.wishInsertCount];
        });
        // The helper locally fulfils the two SDK scripts. Everything unrecognised is denied.
        const origin=new URL(baseURL).origin;
        const fixtureScripts=new Set(["https://telegram.org/js/telegram-web-app.js","https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1"]);
        const unexpectedRequests=[];
        page.on("request",r=>{if(new URL(r.url()).origin!==origin && !fixtureScripts.has(r.url()))unexpectedRequests.push(new URL(r.url()).origin);});
        await context.route("**/*",route=>{
          const u=new URL(route.request().url());
          if(u.origin===origin) return route.continue();
          unexpectedOrigins.push(u.origin);return route.abort();
        });
        await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,simulateCanonicalProfiles:true,expectedConnected:true});
        await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
        await page.evaluate(()=>{
          const s=window.__ourWishlistTestState;
          for(const [id,text,priority,category_id,done] of [
            ["qa-1","Встретить рассвет у озера",3,"outdoors",false],
            ["qa-2","Устроить вечер винила",2,null,false],
            ["qa-3","Испечь вместе чизкейк",2,null,true],
            ["qa-4","Париж на выходные",3,"travel",false],
          ]) s.emitDatabaseChange("INSERT",s.addRemoteWish({id,text,priority,category_id,done,
            created_at:"2026-10-10T12:00:00Z",description:id==="qa-1"?"Взять плед и термос":""}));
        });
        await expect(page.locator("#wishList .wish")).toHaveCount(4);
        const initialWrites=await writeCounts();
        const evidence=process.env.OWL_REDESIGN_EVIDENCE;
        if(evidence)await mkdir(evidence,{recursive:true});
        async function shot(theme,name){
          if(evidence)await page.screenshot({path:join(evidence,`${info.project.name}-${width}-${theme}-${name}.png`),animations:"disabled"});
        }
        // Check the actual hit target of the center AND both sides of the 44px zone.
        async function reachable(control) {
          await expect(control).toBeVisible();
          await control.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
          await expect.poll(()=>control.evaluate(el=>{
            const r=el.getBoundingClientRect();
            const x=r.left+r.width/2,y=r.top+r.height/2;
            return r.width>=43.99 && r.height>=43.99 && [0,-15,15].every(dx=>{
              const at=document.elementFromPoint(x+dx,y);
              return at!==null && el.contains(at);
            });
          }),{message:"Physical tap points must belong to this control, not a fixed sibling or backdrop"}).toBe(true);
        }
        const fab=page.locator("#addWishToggle"),title=page.locator("#wishInput");
        const close=page.locator("#closeAddWishComposer"),savedDraft="Сходить на выставку";
        for(const theme of ["light","dark"]){
          const toggle=page.locator("#themeToggle");
          if(await page.locator("html").getAttribute("data-theme")!==theme){
            if(touch)await page.locator("#sidebarToggle").click();
            await toggle.click();
            if(touch)await page.keyboard.press("Escape");
          }
          await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
          await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
          await expect(page.locator("#toast")).not.toHaveClass(/\bshow\b/);
          await shot(theme,"home");
          const priority=page.locator('#homePriorityGroup [data-wish-id="qa-1"]');
          await reachable(priority);await priority.click();
          const row=page.locator('#wishList [data-wish-id="qa-1"]');
          await expect(row).toBeFocused();
          const editMenu=row.locator(".wish-more-button");
          await reachable(editMenu);await editMenu.click();
          const edit=row.getByRole("button",{name:"Изменить",exact:true});
          await expect(edit).toBeVisible();await edit.click();
          const input=row.locator(".wish-edit-input");
          await expect(input).toHaveValue("Встретить рассвет у озера");
          await input.fill("Не сохранять эту правку");await input.press("Escape");
          await expect(row).toContainText("Встретить рассвет у озера");
          await expect(input).toHaveCount(0);
          await shot(theme,"list");
          await reachable(fab);await fab.click();await expect(title).toBeFocused();
          if(theme==="light")await title.fill(savedDraft);
          else await expect(title).toHaveValue(savedDraft);
          await shot(theme,"composer");
          await reachable(close);await close.click();
          await expect(fab).toBeFocused();
          expect(await writeCounts()).toEqual(initialWrites);
          expect(await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth) <= document.documentElement.clientWidth)).toBe(true);
        }
        expect(unexpectedOrigins).toEqual([]);
        expect(unexpectedRequests).toEqual([]);
      } finally {await context.close();}
    });
  }
}
