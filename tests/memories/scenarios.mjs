import { mkdir } from "node:fs/promises";
// Reuse the app's local Telegram/Supabase transport fixture; no real user data.
export function runMemoryScenarios({test,expect,installSafeAppMocks,noHorizontalOverflow}) {
  const jump = async (page, view) => {
    const link=page.locator(`#appSidebar [data-view="${view}"]`);
    if(!await link.isVisible() || await link.evaluate(el=>Boolean(el.closest("[inert]")))) await page.locator("#sidebarToggle").click();
    await link.click();
  };
  for (const width of [390,1280]) test(`album keeps a safe keyboard position after the focused memory disappears at ${width}px`, async({page})=>{
    await page.setViewportSize({width,height:844});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await jump(page,"memories");
    const screen=page.locator("#viewMemories"), heading=screen.locator("h1"), entries=screen.locator(".memory-page");
    await page.evaluate(()=>{
      const s=window.__ourWishlistTestState;
      for(const text of ["Альбом А","Альбом Б","Альбом В","Альбом Г"]){
        const row=s.addRemoteWish({text,done:true}); s.emitDatabaseChange("INSERT",row);
      }
    });
    await expect(entries).toHaveCount(4);
    const revert=text=>page.evaluate(text=>{const s=window.__ourWishlistTestState;
      const row=s.items.find(r=>r.text===text); row.done=false; s.emitDatabaseChange("UPDATE",row);
    },text);
    await heading.focus(); await revert("Альбом А"); await expect(entries).toHaveCount(3);
    await expect(heading).toBeFocused(); // Never steal focus outside the disappearing row.
    const middle=entries.filter({hasText:"Альбом В"}); await middle.focus(); await expect(middle).toBeFocused();
    await revert("Альбом В"); await expect(entries).toHaveCount(2);
    expect(await page.evaluate(()=>document.activeElement?.tagName), "Focus must not fall through to the document body").not.toBe("BODY");
    const next=entries.filter({hasText:"Альбом Г"});
    await expect(next.locator("..")).toBeFocused();
    await page.keyboard.press("Enter"); await expect(screen).toBeVisible(); // No adjacent action invoked by Enter.
    await page.keyboard.press("Tab"); await expect(next).toBeFocused();
    await revert("Альбом Г"); await expect(entries).toHaveCount(1);
    await expect(entries.first().locator("..")).toBeFocused();
    await page.keyboard.press("Tab"); await expect(entries.first()).toBeFocused();
    await revert("Альбом Б"); await expect(entries).toHaveCount(0); await expect(heading).toBeFocused();
  });
  for (const width of [320,390,1280]) test(`shared memories album at ${width}px opens exact wish and follows the current room`, async({browser,browserName})=>{
    const context=await browser.newContext({viewport:{width,height:844},hasTouch:width<600,isMobile:width<600 && browserName!=="firefox",serviceWorkers:"block"});
    try {
      const page=await context.newPage();await installSafeAppMocks(page);
      const screen=page.locator("#viewMemories"), entries=screen.locator(".memory-page");
      await jump(page,"memories");
      await expect(screen).toBeVisible(); await expect(page.locator("#memoriesHeading")).toBeFocused();
      await expect(screen.getByRole("heading",{name:"Подключите общий список"})).toBeVisible();
      await expect(screen.getByText(/альбом для двоих/i)).toHaveCount(1);
      await screen.getByRole("button",{name:"Общий доступ"}).click();
      await page.locator("#createRoomButton").click(); await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
      await jump(page,"memories"); await expect(screen.getByText("Пока чистая страница")).toBeVisible();
      const back=screen.getByRole("button",{name:"К желаниям"});
      expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await back.press("Enter"); await expect(page.locator("#viewWishes h1")).toBeFocused();
      await jump(page,"memories");

      await page.evaluate(()=>{
        const s=window.__ourWishlistTestState, data=[
          ["Встретить рассвет на набережной","outdoors","Встали раньше будильника и взяли термос с чаем."],
          ["Испечь клубничный пирог","food","Тот самый рецепт из тетради."],
          ["Сходить на вечерний спектакль","culture","Первый ряд на балконе."],
          ["Разрисовать две кружки","creative",""],
          ["Поехать за город","travel",""]
        ];
        for(const [text,category_id,description] of data) {
          const row=s.addRemoteWish({text,category_id,description,done:true}); s.emitDatabaseChange("INSERT",row);
        }
      });
      await expect(entries).toHaveCount(5);
      await expect(screen.getByRole("heading",{name:"Без даты",exact:true})).toBeVisible();
      await expect(screen.locator("time")).toHaveCount(0); // created_at exists on every mock; never show it as completion.
      await expect(entries.first()).toHaveAccessibleName("Открыть желание: Встретить рассвет на набережной");
      await expect(screen.getByText("Встали раньше будильника и взяли термос с чаем.")).toBeVisible();
      await noHorizontalOverflow(page);
      for(const theme of ["light","dark"]) {
        if(theme==="dark") {
          const toggle=page.locator("#themeToggle");
          if(await toggle.evaluate(el=>Boolean(el.closest("[inert]")))) await page.locator("#sidebarToggle").click();
          await toggle.click();
          if(width<760) await page.locator("#sidebarBackdrop").click({position:{x:width-2,y:400}});
        }
        await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
        if(process.env.OWL_MEMORY_SHOTS && browserName==="chromium"){
          await expect(page.locator("#toast.show")).toHaveCount(0);
          await expect(page.locator("#toast")).toHaveCSS("opacity","0");
          await mkdir(process.env.OWL_MEMORY_SHOTS,{recursive:true});
          await page.screenshot({path:`${process.env.OWL_MEMORY_SHOTS}/${width}-${theme}.png`,animations:"disabled"});
        }
      }
      if(width===320){
        const heading=screen.locator("h1");
        await expect(heading).toHaveCSS("font-size","22px");
        const natural=await heading.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
        await page.locator("html").evaluate(el=>el.style.fontSize="200%");
        await expect(heading).toHaveCSS("font-size","44px");
        expect(await heading.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBe(natural*2);
        await noHorizontalOverflow(page);
        await page.locator("html").evaluate(el=>el.style.removeProperty("font-size"));
      }
      await entries.first().click();
      await expect(page.locator("#wishList [data-preview-target]")).toContainText("Встретить рассвет на набережной");
      await expect(screen).toBeHidden(); await expect(entries).toHaveCount(0);
      await jump(page,"memories");
      await page.evaluate(()=>{
        const s=window.__ourWishlistTestState;
        const row=s.items.find(r=>r.text==="Испечь клубничный пирог"); row.done=false; s.emitDatabaseChange("UPDATE",row);
        for(let i=0;i<14;i++){const r=s.addRemoteWish({text:"Январская прогулка "+i,done:true});s.emitDatabaseChange("INSERT",r);}
      });
      await expect(screen.getByText("Исполнено: 18")).toBeVisible(); await expect(entries).toHaveCount(12);
      await expect(screen.getByText("Испечь клубничный пирог")).toHaveCount(0);
      await screen.getByRole("button",{name:"Показать ещё 6"}).click();await expect(entries).toHaveCount(18); await expect(entries.nth(12)).toBeFocused();
      await jump(page,"connection");await page.locator("#exitRoomButton").click();await page.locator("#confirmExitRoomButton").click();
      await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
      await jump(page,"memories"); await expect(entries).toHaveCount(0); await expect(screen.getByRole("heading",{name:"Подключите общий список"})).toBeVisible();
    } finally {await context.close();}
  });
}
