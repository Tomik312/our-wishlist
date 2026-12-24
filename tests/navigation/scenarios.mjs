// The local Telegram/Supabase transport fixture intercepts all external app traffic.
export function runNavigationScenarios({ test, expect, installSafeAppMocks, noHorizontalOverflow }) {
  for (const width of [320, 1280]) {
    test(`navigation polish: current location, theme and feedback at ${width}px`, async ({ browser, browserName }, info) => {
      const touch = width === 320;
      const context = await browser.newContext({ viewport: {width, height: touch ? 640 : 850}, hasTouch: touch, isMobile: touch && browserName !== "firefox", colorScheme:"light", reducedMotion:"reduce" });
      try {
        const page = await context.newPage();
        await installSafeAppMocks(page);
        const drawer = page.locator("#appSidebar"), toggle = page.locator("#sidebarToggle");
        if(touch) await toggle.tap();
        const support = drawer.locator('[data-view="support"]');
        async function expectGroupedSettings() {
          const layout = await drawer.evaluate(rail => {
            const contrast = (a,b) => {
              const luminance = rgb => rgb.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number)
                .map(n => n/255 <= .04045 ? n/3294.6 : ((n/255+.055)/1.055)**2.4)
                .reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
              const x=luminance(a), y=luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
            };
            const surface = getComputedStyle(rail).getPropertyValue("--duet-surface").trim();
            const actualSurface = `rgb(${surface.slice(1).match(/../g).map(c=>parseInt(c,16)).join(", ")})`;
            const track = rail.querySelector(".sidebar-theme-track");
            return {
              // Reduced motion must suppress even the legacy global .01ms transition.
              transitionProperties: [rail, ...rail.querySelectorAll(".sidebar-row-group, button, .sidebar-theme-track")].map(node => getComputedStyle(node).transitionProperty),
              thumbTransitionProperty: getComputedStyle(track, "::after").transitionProperty,
              groups: [...rail.querySelectorAll(".sidebar-row-group")].map(group => ({
                rows: group.children.length,
                radius: getComputedStyle(group).borderTopLeftRadius,
                background: getComputedStyle(group).backgroundColor,
                borders: getComputedStyle(group).borderTopWidth,
                surface: actualSurface,
              })),
              settings: [...rail.querySelectorAll("#themeToggle, #onboardingReplay")].map(button => {
                const layers = [];
                for (let el = button; el && el.id !== "appSidebar"; el = el.parentElement) {
                  if (getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)") layers.push(el.id || el.className);
                }
                return layers;
              }),
              lines: [...rail.querySelectorAll(".sidebar-row-group > button + button")].map(button => {
                const pseudo = getComputedStyle(button, "::after");
                return [pseudo.borderTopWidth, pseudo.content, pseudo.pointerEvents];
              }),
              labels: [...rail.querySelectorAll(".sidebar-label")].map(label => getComputedStyle(label).textTransform),
              heights: [...rail.querySelectorAll("button")].map(button => button.getBoundingClientRect().height),
              track: track?.getAttribute("aria-hidden"),
              position: getComputedStyle(track, "::after").transform,
              labelContrast: [...rail.querySelectorAll(".sidebar-label")].map(label => contrast(getComputedStyle(label).color,getComputedStyle(rail).backgroundColor)),
              thumbContrast: contrast(getComputedStyle(track,"::after").backgroundColor,getComputedStyle(track).backgroundColor),
              borderContrast: contrast(getComputedStyle(track).borderTopColor,actualSurface),
            };
          });
          expect(layout.transitionProperties.every(property => property === "none")).toBe(true);
          expect(layout.thumbTransitionProperty).toBe("none");
          expect(layout.groups.map(group => group.rows)).toEqual([4,1,3]);
          for (const group of layout.groups) {
            expect(group.radius).toBe("12px");
            expect(group.borders).toBe("0px");
            expect(group.background).toBe(group.surface);
          }
          expect(layout.settings).toEqual([["sidebar-row-group"],["sidebar-row-group"]]);
          expect(layout.lines).toEqual(Array(5).fill(["1px", '""', "none"]));
          expect(layout.labels).toEqual(["uppercase","uppercase","uppercase"]);
          expect(layout.heights, "row heights").toHaveLength(8);
          expect(layout.heights.every(height => height >= 48 && height <= 56)).toBe(true);
          expect(layout.track).toBe("true");
          expect(Math.min(...layout.labelContrast)).toBeGreaterThanOrEqual(4.5);
          expect(layout.thumbContrast).toBeGreaterThanOrEqual(3);
          expect(layout.borderContrast).toBeGreaterThanOrEqual(3);
          console.log("sidebar group contrast:", JSON.stringify({width,labels:layout.labelContrast,thumb:layout.thumbContrast,border:layout.borderContrast}));
          expect(layout.position).toBe(await theme.getAttribute("aria-pressed") === "true" ? "matrix(1, 0, 0, 1, 14, 0)" : "none");
          await expect(drawer.locator('button[aria-current="page"]')).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        }
        // A voice command can use the on-screen label in both states.
        const theme = drawer.getByRole("button",{name:"Тема оформления: тёмная тема", exact:true});
        await expect(theme).toHaveAttribute("aria-pressed","false");
        for (const button of await drawer.getByRole("button").all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await expect(drawer.locator('button[aria-current="page"]')).toHaveAttribute("data-view","wishes");
        await expectGroupedSettings();
        await page.screenshot({path: info.outputPath(`nav-${width}-light.png`)});
        await support.press("Enter");
        const heading = page.locator("#supportHeading");
        await expect(heading).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(page.locator("#supportTopic")).toBeFocused();
        await page.locator("#supportMessage").fill("Проверка");
        await expect(page.locator("#supportLength")).toHaveText("8 / 1500");
        await expect(page.locator("#supportHelp")).toContainText("Telegram");
        await expect(page.locator("#supportLimitNote")).toHaveText("");
        await page.locator("#supportMessage").fill("а".repeat(1500));
        await expect(page.locator("#supportLimitNote")).toContainText("1500");
        await page.locator("#supportMessage").fill("Хочется добавить дату.");
        if(touch) { await toggle.press("Enter"); await expect(support).toBeFocused(); }
        await theme.press("Space");
        await expect(theme).toBeFocused();
        await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
        await expect(theme).toHaveAttribute("aria-pressed","true");
        await expect(drawer.locator('button[aria-current="page"]')).toHaveAttribute("data-view","support");
        await expectGroupedSettings();
        await page.screenshot({path:info.outputPath(`nav-${width}-dark.png`)});
        if(touch) { await page.keyboard.press("Escape"); await expect(toggle).toBeFocused(); }
        await noHorizontalOverflow(page);
        await page.screenshot({path:info.outputPath(`support-${width}-dark.png`)});
        expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>c.options?.body?.action==="support"))).toBe(false);
      } finally { await context.close(); }
    });
  }
  for (const width of [320, 1280]) {
    test(`drawer shortcuts reach working controls without writes at ${width}px`, async ({page}) => {
      await page.setViewportSize({width,height:700});
      await page.emulateMedia({reducedMotion:"reduce"});
      await installSafeAppMocks(page);
      const drawer=page.locator("#appSidebar"), toggle=page.locator("#sidebarToggle");
      async function openDrawer() { if(width===320) await toggle.click(); }
      async function target(key) { await openDrawer(); await drawer.locator(`[data-shortcut="${key}"]`).click(); }
      await openDrawer();
      for (const key of ["calendar","categories","trash"]) await expect(drawer.locator(`[data-shortcut="${key}"]`)).toHaveCount(0);
      await drawer.locator('[data-view="connection"]').click();
      await page.locator("#createRoomButton").click(); // Synthetic room via intercepted transport.
      await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
      const writes=()=>page.evaluate(()=>window.__ourWishlistTestState.wishWriteCount +
        window.__supabaseMockCalls.filter(c=>c.type==="rpc" && /^(move_wish_to_trash|restore_trashed_wish)$/.test(c.name)).length);
      const before=await writes();
      await target("generator");
      await expect(page.locator("#wishIdeaNext")).toBeFocused();
      await expect(page.locator("#wishIdeaPreview")).toHaveText("");
      await page.locator("#wishIdeaNext").click();
      await expect(page.locator("#wishIdeaPreview")).not.toHaveText("");
      await target("categories");
      await expect(page.locator("#wishCategoryFilter")).toBeFocused();
      await target("calendar");
      await expect(page.locator("#sharedPlanHost summary")).toBeFocused();
      await expect(page.getByRole("group",{name:"Повестка недели"})).toBeVisible();
      await target("trash");
      await expect(page.locator("dialog.wish-trash-dialog")).toBeVisible();
      await page.getByRole("button",{name:"Закрыть",exact:true}).click();
      await target("list");
      await expect(page.locator("#wishListTitle")).toBeFocused();
      await expect(page.locator("#wishFilter")).toHaveValue("all");
      expect(await writes()).toBe(before);
    });
  }
  for (const width of [320,1280]) {
    test(`archive discovery waits for navigation intent at ${width}px`, async ({page}) => {
      await page.setViewportSize({width,height:700});
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      const rail=page.locator("#appSidebar"), bin=rail.locator('[data-shortcut="trash"]');
      const calls=()=>page.evaluate(()=>window.__supabaseMockCalls.filter(c=>c.type==="rpc" &&
        ["wish_trash_available","list_wish_trash"].includes(c.name)).map(c=>c.name));
      // Desktop onboarding has restored focus to Replay: this is not an archive intent.
      expect(await calls()).toEqual([]);
      await expect(bin).toHaveCount(0);
      if(width===320) await page.locator("#sidebarToggle").click();
      else await rail.locator('[data-view="connection"]').hover();
      await expect(bin).toBeVisible();
      expect(await calls()).toEqual(["wish_trash_available"]);
      await bin.click();
      await expect(page.locator("dialog.wish-trash-dialog")).toBeVisible();
      expect(await calls()).toEqual(["wish_trash_available","list_wish_trash"]);
    });
  }
  test("mobile drawer keeps final actions reachable during Telegram viewport changes", async ({ browser, browserName, baseURL }, info) => {
    const context = await browser.newContext({baseURL, viewport:{width:320,height:700}, hasTouch:true,
      isMobile:browserName !== "firefox", reducedMotion:"reduce", colorScheme:"dark"});
    try {
      const page = await context.newPage();
      await installSafeAppMocks(page);
      const shell = page.locator("#appShell"), drawer = page.locator("#appSidebar");
      const toggle = page.locator("#sidebarToggle"), support = drawer.locator('[data-view="support"]');
      await toggle.tap();
      await expect(shell).toHaveClass(/sidebar-open/);
      // Telegram's stable height can lag the visible host during a sheet drag or IME transition.
      // Keep it large while shrinking the browser viewport and Telegram's current height separately.
      await page.evaluate(() => {
        const s = document.documentElement.style;
        s.setProperty("--tg-viewport-stable-height","700px");
        s.setProperty("--tg-viewport-height","308px");
        s.setProperty("--tg-content-safe-area-inset-top","20px");
        s.setProperty("--tg-content-safe-area-inset-bottom","18px");
      });
      await page.setViewportSize({width:320,height:360});
      await support.focus();
      await support.evaluate(el => el.scrollIntoView({block:"nearest",behavior:"instant"}));
      const geometry = await drawer.evaluate(d => {
        const button = d.querySelector('[data-view="support"]'), r = button.getBoundingClientRect();
        const b = d.getBoundingClientRect(), hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return {drawerTop:b.top,drawerBottom:b.bottom,supportTop:r.top,supportBottom:r.bottom,
          reachable:!!hit && button.contains(hit)};
      });
      console.log("drawer during unstable viewport:",JSON.stringify(geometry));
      await page.screenshot({path:info.outputPath("drawer-short-viewport.png")});
      expect(geometry.drawerTop).toBeGreaterThanOrEqual(19);
      expect(geometry.drawerBottom).toBeLessThanOrEqual(309);
      expect(geometry.supportTop).toBeGreaterThanOrEqual(20);
      expect(geometry.supportBottom).toBeLessThanOrEqual(308-18+1);
      expect(geometry.reachable).toBe(true);
      await support.tap(); await expect(page.locator("#supportHeading")).toBeFocused();
      await expect(shell).not.toHaveClass(/sidebar-open/);
      // With old SDKs the CSS variable may be absent; the short viewport still fits.
      await page.evaluate(()=>document.documentElement.style.removeProperty("--tg-viewport-height"));
      await toggle.tap();
      await expect.poll(()=>drawer.evaluate(d=>d.getBoundingClientRect().bottom)).toBeLessThanOrEqual(361);
      await page.keyboard.press("Escape"); await expect(toggle).toBeFocused();
    } finally { await context.close(); }
  });
  test("onboarding owns edge gestures until the first-run overlay closes", async ({browser,browserName})=>{
    test.skip(browserName!=="chromium","CDP delivers real browser touch input");
    const context=await browser.newContext({viewport:{width:390,height:700},hasTouch:true,isMobile:true,reducedMotion:"reduce"});
    try {
      const page=await context.newPage();
      await installSafeAppMocks(page,{dismissOnboarding:false});
      const next=page.locator("#onboardingNext"), shell=page.locator("#appShell");
      await expect(next).toBeFocused();
      const cdp=await context.newCDPSession(page);
      async function swipe(){
        const at=x=>[{x,y:200,id:1}];
        await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:at(6)});
        for(const x of [33,60,87,114,140])await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:at(x)});
        await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      }
      await swipe();
      await expect(shell).not.toHaveClass(/sidebar-open/);
      await expect(page.locator("#onboardingOverlay")).toBeVisible();
      await expect(next).toBeFocused();
      // The focused coach also owns Escape after a real edge gesture. Closing
      // via the keyboard lets this test verify focus restoration deterministically.
      await page.keyboard.press("Escape");
      await expect(page.locator("#onboardingOverlay")).toBeHidden();
      await expect(shell).not.toHaveAttribute("inert","");
      await swipe();
      await expect(shell).toHaveClass(/sidebar-open/);
    } finally {await context.close();}
  });

  test("navigation polish: onboarding counts four actual steps, never the welcome", async ({page},info) => {
    await page.setViewportSize({width:390,height:700});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page,{dismissOnboarding:false});
    const progress=page.locator("#onboardingProgress"), count=page.locator("#onboardingCounter"), next=page.locator("#onboardingNext");
    // The automatic coach opens on the next animation frame. Its progress
    // values already exist while hidden, so they cannot signal keyboard readiness.
    await expect(page.locator("#onboardingOverlay")).toBeVisible();
    await expect(next).toBeFocused();
    await expect(progress).toHaveAttribute("max","4"); await expect(progress).toHaveAttribute("value","0");
    await expect(count).toContainText("4 шага"); await page.keyboard.press("Enter");
    await expect(progress).toHaveAttribute("value","1"); await expect(count).toHaveText("Шаг 1 из 4");
    await expect(page.locator("#onboardingKicker")).not.toContainText(/шаг/i);
    await page.screenshot({path:info.outputPath("guide-390-light.png")});
    await next.press("Enter"); await expect(progress).toHaveAttribute("value","2");
    await page.locator("#onboardingBack").press("Enter"); await expect(progress).toHaveAttribute("value","1");
    await page.locator("#onboardingClose").press("Enter"); await expect(page.locator("#onboardingOverlay")).toBeHidden();
  });
}
