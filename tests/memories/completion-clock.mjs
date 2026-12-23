// The same Pages/Telegram mock entry point as the shipped app; no hosted data/network.
export function runCompletionClockScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow}) {
  const jump=async (page,view)=>{
    const link=page.locator(`#appSidebar [data-view="${view}"]`);
    if(!await link.isVisible() || await link.evaluate(el=>Boolean(el.closest("[inert]")))) await page.locator("#sidebarToggle").click();
    await link.click();
  };
  const enabled=process.env.OWL_COMPLETION_DATE_FIXTURE==="on";
  for(const mode of enabled?["current-schema","old-schema"]:["flag-off"]) {
    test("staging completion clock "+mode,async({browser,browserName})=>{
      const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:browserName!=="firefox",timezoneId:"Europe/Moscow",serviceWorkers:"block"});
      await context.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
      await context.addInitScript(mode=>{window.__completionClockFixture=true;window.__mockMissingCompletionDate=mode==="old-schema";},mode);
      const page=await context.newPage();
      try {
        await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
        const current=mode==="current-schema",screen=page.locator("#viewMemories"), row=id=>page.locator(`#wishList article[data-wish-id="${id}"]`);
        await jump(page,"memories");
        await expect(screen.locator(".memory-page")).toHaveCount(2);
        await expect(screen.getByRole("heading",{name:"Без даты",exact:true})).toBeVisible();
        await expect(screen.locator("time")).toHaveText(current?["6 ноября"]:[]);
        const state=()=>page.evaluate(()=>({probes:window.__ourWishlistTestState.completionDateProbes??0,projection:window.__ourWishlistTestState.lastWishProjection}));
        if(current) expect((await state()).probes).toBeGreaterThan(0);
        else expect(await state()).toMatchObject({probes:enabled?1:0});
        await jump(page,"wishes");
        await row("pending").locator(".check-button").click();
        await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.items.find(w=>w.id==="pending").done)).toBe(true);
        await jump(page,"memories");
        await expect(screen.locator(".memory-page")).toHaveCount(3);
        await expect(screen.locator("time")).toHaveText(current?["24 декабря","6 ноября"]:[]);
        await noHorizontalOverflow(page);
        // Reopening then re-completing with the Realtime echo omitted forces the real full snapshot path.
        await screen.getByRole("button",{name:"Открыть желание: Новая мечта"}).click();
        await page.evaluate(()=>{const s=window.__ourWishlistTestState;s.skipCompletionEvent=true;s.completionClock="2026-12-26T11:00:00Z";});
        await row("pending").locator(".check-button").click();
        await jump(page,"memories");await expect(screen.locator(".memory-page")).toHaveCount(2);
        await expect(screen.locator("time")).toHaveText(current?["6 ноября"]:[]);
        await jump(page,"wishes");await row("pending").locator(".check-button").click();
        await jump(page,"memories");await expect(screen.locator("time")).toHaveText(current?["26 декабря","6 ноября"]:[]);
        await expect(screen.locator(".memory-page")).toHaveCount(3);
        // A same-done partner update changes only the trusted completion stamp.
        await page.evaluate(()=>{
          const s=window.__ourWishlistTestState,w=s.items.find(w=>w.id==="pending");
          w.completed_at="2026-12-28T11:00:00Z";
          s.emitDatabaseChange("UPDATE",w);
        });
        await expect(screen.locator("time")).toHaveText(current?["28 декабря","6 ноября"]:[]);
        if(current) {
          // A partial event may not keep the previous cycle's date. Read the actual server row.
          await page.evaluate(()=>{
            const s=window.__ourWishlistTestState,w=s.items.find(w=>w.id==="pending");
            w.completed_at="2026-12-29T11:00:00Z";
            const partial={...w};delete partial.completed_at;s.emitDatabaseChange("UPDATE",partial);
          });
          await expect(screen.locator("time")).toHaveText(["29 декабря","6 ноября"]);
        }
        // Move/restore the completed record through the actual UI. The archived stamp survives;
        // restoration does not use either the archive deletion time or the client clock.
        await screen.getByRole("button",{name:"Открыть желание: Новая мечта"}).click();
        await row("pending").locator("summary").click();
        await row("pending").getByRole("button",{name:"В корзину",exact:true}).click();
        await page.getByRole("dialog").getByRole("button",{name:"Переместить",exact:true}).click();
        await expect(row("pending")).toHaveCount(0);
        await jump(page,"memories");await expect(screen.locator(".memory-page")).toHaveCount(2);
        await jump(page,"wishes");await page.locator("#wishlistTools summary").click();
        await page.getByRole("button",{name:"Корзина",exact:true}).click();
        await page.getByRole("dialog").getByRole("button",{name:"Восстановить: Новая мечта"}).click();
        await expect(page.getByRole("dialog")).toContainText("Корзина пуста");
        await page.keyboard.press("Escape");await expect(row("pending")).toBeVisible();
        await jump(page,"memories");await expect(screen.locator(".memory-page")).toHaveCount(3);
        await expect(screen.locator("time")).toHaveText(current?["29 декабря","6 ноября"]:[]);
        await expect(screen.getByRole("heading",{name:"Без даты",exact:true})).toBeVisible();
        if(!current) {
          expect((await state()).probes).toBe(enabled?1:0);
          expect((await state()).projection).not.toContain("completed_at");
        }
        // Client update payloads must never supply completion timestamps.
        expect(await page.evaluate(()=>window.__ourWishlistTestState.wishUpdates.every(w=>!("completed_at" in w)))).toBe(true);
      } finally {await context.close();}
    });
  }
}
