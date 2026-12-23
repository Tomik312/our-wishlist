export function runPrioritySyncScenarios({ test, expect, newMobilePage, createConnectedRoom }) {
  const card = (page, id) => page.locator('#wishList .wish[data-wish-id="' + id + '"]');
  const serverPriority = (page, id) => page.evaluate(id => window.__ourWishlistTestState.items.find(wish => wish.id === id)?.priority, id);
  async function pick(page, id, label) {
    const row = card(page, id);
    await row.locator(".wish-more-button").click();
    await row.locator(".wish-menu-priority-option").filter({ hasText: label }).click();
  }
  test("priority sync: an unobserved partner write survives a stale choice in a second session", async ({ browser, browserName }) => {
    const first = await newMobilePage(browser, browserName, 390);
    const second = await newMobilePage(browser, browserName, 390);
    try {
      await Promise.all([createConnectedRoom(first.page), createConnectedRoom(second.page)]);
      const id = await first.page.locator("#wishList .wish").first().getAttribute("data-wish-id");
      await expect(card(second.page,id)).toBeVisible();
      await pick(second.page, id, "Очень хочется");
      await expect.poll(() => serverPriority(second.page, id)).toBe(3);
      // Mirror the acknowledged partner row to A's simulated server, not A's UI:
      // devices share the authoritative row while A has missed its Realtime event.
      const prior = await serverPriority(second.page, id);
      await first.page.evaluate(({id,prior}) => {
        window.__ourWishlistTestState.items.find(wish => wish.id === id).priority = prior;
      }, {id,prior});
      await expect(card(first.page,id).locator(".wish-priority-badge")).toHaveAttribute("data-priority","2");
      await pick(first.page,id,"Когда-нибудь");
      await expect.poll(() => serverPriority(first.page, id)).toBe(3);
      await expect(card(first.page,id).locator(".wish-priority-badge")).toHaveAttribute("data-priority","3");
      await expect(first.page.locator("#toast")).toContainText("Приоритет уже изменился");
    } finally { await Promise.all([first.context.close(),second.context.close()]); }
  });
  test("priority sync: an older recovery snapshot cannot revert an acknowledged priority after a lost echo", async ({ browser, browserName }) => {
    const {context,page} = await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      await page.evaluate(() => {
        const s=window.__ourWishlistTestState;
        s.holdWishRead="full";
        window.__setTelegramMockActive(false); window.__setTelegramMockActive(true);
      });
      await expect.poll(() => page.evaluate(() => Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
      await page.evaluate(() => {
        // Keep the mock channel state subscribed, but withhold this UPDATE echo.
        for(const c of window.__ourWishlistTestState.channels.filter(c=>c.active)) c.handlers=c.handlers.filter(h=>h.filter?.event!=="UPDATE");
      });
      await pick(page,id,"Когда-нибудь");
      await expect(page.locator("#toast")).toContainText("Приоритет изменён");
      await expect.poll(() => serverPriority(page,id)).toBe(1);
      await page.evaluate(async () => { window.__ourWishlistTestState.releaseWishRead(); await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); });
      await expect(card(page,id).locator(".wish-priority-badge")).toHaveAttribute("data-priority","1");
    } finally { await context.close(); }
  });
  test("priority sync: a legacy empty priority is writable without accepting a differing partner value", async ({ browser, browserName }) => {
    const {context,page} = await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
      await page.evaluate(id => {
        const s=window.__ourWishlistTestState, row=s.items.find(wish=>wish.id===id);
        row.priority = null; s.emitDatabaseChange("UPDATE",row); s.wishReads.length=0;
      },id);
      await expect(card(page,id).locator(".wish-priority-badge")).toHaveAttribute("data-priority","2");
      await pick(page,id,"Очень хочется");
      await expect.poll(() => serverPriority(page,id)).toBe(3);
      await pick(page,id,"Когда-нибудь");
      await expect.poll(() => serverPriority(page,id)).toBe(1);
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).not.toContain("full");
    } finally { await context.close(); }
  });
  test("priority sync: retry full reconciliation after a conflict recovery read fails", async ({ browser, browserName }) => {
    const {context,page} = await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id = await page.locator("#wishList .wish").first().getAttribute("data-wish-id");
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
      await page.evaluate(id => {
        const s=window.__ourWishlistTestState;
        s.items.find(wish=>wish.id===id).priority=3;
        s.failNextFullRead=true;
        s.wishReads.length=0;
      },id);
      await pick(page,id,"Когда-нибудь");
      await expect(page.locator("#toast")).toContainText("Приоритет уже изменился");
      await expect.poll(() => page.evaluate(() => window.__ourWishlistTestState.failNextFullRead)).toBe(false);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(card(page,id).locator(".wish-priority-badge")).toHaveAttribute("data-priority","3");
      expect(await page.evaluate(() => window.__ourWishlistTestState.wishReads)).toEqual(["full","full"]);
    } finally { await context.close(); }
  });
}
