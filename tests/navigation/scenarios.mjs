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
        async function expectPlainSettings() {
          const painted = await drawer.locator("#themeToggle, #onboardingReplay").evaluateAll(buttons =>
            buttons.flatMap(button => {
              const layers = [];
              for (let el = button; el && el.id !== "appSidebar"; el = el.parentElement) {
                if (getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)") layers.push(el.id || el.className);
              }
              return layers;
            })
          );
          expect(painted).toEqual([]);
          await expect(drawer.locator('button[aria-current="page"]')).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        }
        // A voice command can use the on-screen label in both states.
        const theme = drawer.getByRole("button",{name:"Тема оформления: тёмная тема", exact:true});
        await expect(theme).toHaveAttribute("aria-pressed","false");
        for (const button of await drawer.getByRole("button").all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await expect(drawer.locator('button[aria-current="page"]')).toHaveAttribute("data-view","wishes");
        await expectPlainSettings();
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
        await expectPlainSettings();
        await page.screenshot({path:info.outputPath(`nav-${width}-dark.png`)});
        if(touch) { await page.keyboard.press("Escape"); await expect(toggle).toBeFocused(); }
        await noHorizontalOverflow(page);
        await page.screenshot({path:info.outputPath(`support-${width}-dark.png`)});
        expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>c.options?.body?.action==="support"))).toBe(false);
      } finally { await context.close(); }
    });
  }
  test("navigation polish: onboarding counts four actual steps, never the welcome", async ({page},info) => {
    await page.setViewportSize({width:390,height:700});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page,{dismissOnboarding:false});
    const progress=page.locator("#onboardingProgress"), count=page.locator("#onboardingCounter"), next=page.locator("#onboardingNext");
    await expect(progress).toHaveAttribute("max","4"); await expect(progress).toHaveAttribute("value","0");
    await expect(count).toContainText("4 шага"); await next.press("Enter");
    await expect(progress).toHaveAttribute("value","1"); await expect(count).toHaveText("Шаг 1 из 4");
    await expect(page.locator("#onboardingKicker")).not.toContainText(/шаг/i);
    await page.screenshot({path:info.outputPath("guide-390-light.png")});
    await next.press("Enter"); await expect(progress).toHaveAttribute("value","2");
    await page.locator("#onboardingBack").press("Enter"); await expect(progress).toHaveAttribute("value","1");
    await page.locator("#onboardingClose").press("Enter"); await expect(page.locator("#onboardingOverlay")).toBeHidden();
  });
}
