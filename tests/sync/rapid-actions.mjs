export function rapidActionScenarios({ test, expect, newMobilePage, createConnectedRoom }) {
  const card = (page, id) => page.locator('#wishList .wish[data-wish-id="' + id + '"]');
  const getRow = (page, id) => page.evaluate(id => window.__ourWishlistTestState.items.find(wish => wish.id === id), id);
  const notices = (page, event) => page.evaluate(event => window.__supabaseMockCalls.filter(c => c.options?.body?.action === "notify" && c.options.body.event === event).length, event);
  const openEdit = async row => {
    await row.locator(".wish-more-button").click();
    await row.locator(".wish-menu-item").filter({hasText: "Изменить"}).click();
  };
  async function twoSessions(browser, browserName, fn) {
    const sessions = await Promise.all([390,390].map(w => newMobilePage(browser, browserName, w)));
    try {
      await Promise.all(sessions.map(s => createConnectedRoom(s.page)));
      const [a,b] = sessions.map(s => s.page);
      const id = await a.locator("#wishList .wish").first().getAttribute("data-wish-id");
      await expect(card(b,id)).toBeVisible();
      await fn(a,b,id);
    } finally { await Promise.all(sessions.map(s => s.context.close())); }
  }
  test("rapid actions: duplicate in-flight add, edit, priority and complete clicks are ignored", async ({browser,browserName}) => {
    const {context,page} = await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const writes = () => page.evaluate(() => window.__ourWishlistTestState.wishWriteCount);
      const repeat = async button => {
        const before = await writes();
        await page.evaluate(() => {window.__ourWishlistTestState.holdNextWishWrite=true;});
        await button.evaluate(b => {b.click(); b.click();});
        await expect.poll(() => page.evaluate(() => !!window.__ourWishlistTestState.releaseWishWrite)).toBe(true);
        expect(await writes()).toBe(before+1);
        await page.evaluate(() => window.__ourWishlistTestState.releaseWishWrite());
      };
      await page.locator("#addWishToggle").click();
      await page.locator("#wishInput").fill("Двойное касание");
      await repeat(page.locator('#addForm button[type="submit"]'));
      const row = page.locator("#wishList .wish").filter({hasText:"Двойное касание"});
      await expect(row).toHaveCount(1);
      const id = await row.getAttribute("data-wish-id");
      const item = card(page,id);
      await openEdit(item);
      await item.locator(".wish-edit-input").fill("Одно сохранение");
      await repeat(item.locator(".wish-edit-action.save"));
      await expect(item.locator(".wish-text")).toHaveText("Одно сохранение");
      await item.locator(".wish-more-button").click();
      await repeat(item.locator(".wish-menu-priority-option").filter({hasText:"Очень хочется"}));
      await expect(item.locator(".wish-priority-badge")).toHaveAttribute("data-priority","3");
      await repeat(item.locator(".check-button"));
      await expect(item.locator(".check-button")).toHaveAttribute("aria-pressed","true");
      expect(await notices(page,"completed_wish")).toBe(1);
      expect(await notices(page,"new_wish")).toBe(1);
    } finally { await context.close(); }
  });
  test("completion recovery: a lost reply uses the verified state without resending the write or notification", async ({browser,browserName}) => {
    const {context,page}=await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id=await page.locator("#wishList .wish:not(.done)").first().getAttribute("data-wish-id");
      const check=card(page,id).locator(".check-button");
      await page.evaluate(()=>{
        window.__completionHaptics=[];
        window.Telegram.WebApp.HapticFeedback={notificationOccurred:kind=>window.__completionHaptics.push(kind)};
      });
      for(const [done,event,text] of [[true,"completed_wish","уже отмечено"],[false,"reopened_wish","уже снята"]]){
        const before=await page.evaluate(()=>{
          const s=window.__ourWishlistTestState;s.loseCompletionReplyOnce=true;return s.wishWriteCount;
        });
        await check.click();
        await expect(check).toHaveAttribute("aria-busy","false");
        await expect(check).toHaveAttribute("aria-pressed",String(done));
        await expect(page.locator("#toast")).toContainText(text);
        expect((await getRow(page,id)).done).toBe(done);
        expect(await page.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(before+1);
        expect(await notices(page,event)).toBe(0);
        expect(await page.evaluate(()=>window.__completionHaptics)).toEqual([]);
      }
    } finally {await context.close();}
  });
  test("completion recovery: no reply and no snapshot is unknown until reconnection", async ({browser,browserName}) => {
    const {context,page}=await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id=await page.locator("#wishList .wish:not(.done)").first().getAttribute("data-wish-id");
      const check=card(page,id).locator(".check-button");
      const before=await page.evaluate(()=>{
        const s=window.__ourWishlistTestState;s.loseCompletionReplyOnce=true;s.failNextFullRead=true;return s.wishWriteCount;
      });
      await check.click();
      await expect(page.locator("#toast")).toContainText("Не удалось подтвердить отметку");
      await expect(check).toHaveAttribute("aria-pressed","false");
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(check).toHaveAttribute("aria-pressed","true");
      expect(await page.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(before+1);
      expect(await notices(page,"completed_wish")).toBe(0);
    } finally {await context.close();}
  });
  test("completion recovery: a failed read after ACK still needs a full snapshot on focus", async ({browser,browserName}) => {
    const {context,page}=await newMobilePage(browser,browserName,390);
    try {
      await createConnectedRoom(page);
      const id=await page.locator("#wishList .wish:not(.done)").first().getAttribute("data-wish-id");
      const check=card(page,id).locator(".check-button");
      await page.evaluate(()=>{
        const s=window.__ourWishlistTestState;
        // The partner reopens after our confirmed completion but its event is missed.
        s.undoNextCompletionBeforeRefresh=true;s.failNextFullRead=true;
      });
      await check.click();
      await expect(page.locator("#toast")).toContainText("Изменение сохранено");
      await expect(check).toHaveAttribute("aria-pressed","true");
      expect((await getRow(page,id)).done).toBe(false);
      await page.evaluate(()=>{
        window.__ourWishlistTestState.wishReads.length=0;
        window.dispatchEvent(new Event("focus"));
      });
      await expect(check).toHaveAttribute("aria-pressed","false",{timeout:3000});
      expect(await page.evaluate(()=>window.__ourWishlistTestState.wishReads)).toEqual(["full"]);
      expect(await notices(page,"completed_wish")).toBe(1);
    } finally {await context.close();}
  });
  test("rapid actions: two sessions confirming the same completion send only one notification", async ({browser,browserName}) => {
    await twoSessions(browser,browserName,async(a,b,id) => {
      const first=card(a,id).locator(".check-button"), second=card(b,id).locator(".check-button");
      await Promise.all([a,b].map(page => page.evaluate(() => {
        window.__completionHaptics=[];
        window.__completionMarks=0;
        new MutationObserver(records => {
          window.__completionMarks += records.filter(r=>r.oldValue===null).length;
        }).observe(document.querySelector("#wishList"),{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:["data-wish-confirmed"]});
        window.Telegram.WebApp.HapticFeedback={notificationOccurred: kind=>window.__completionHaptics.push(kind)};
      })));
      for (const [done,event] of [[true,"completed_wish"],[false,"reopened_wish"]]) {
        await expect(first).toHaveAttribute("aria-pressed",String(!done));
        await first.click();
        await expect(first).toHaveAttribute("aria-pressed",String(done));
        await expect(first).toHaveAttribute("aria-busy","false");
        // The second participant missed a Realtime event; only the authoritative row is current.
        const saved=await getRow(a,id);
        await b.evaluate(({id,done})=>{window.__ourWishlistTestState.items.find(w=>w.id===id).done=done;},saved);
        await expect(second).toHaveAttribute("aria-pressed",String(!done));
        await second.click();
        await expect(second).toHaveAttribute("aria-pressed",String(done));
        await expect(second).toHaveAttribute("aria-busy","false");
        expect(await notices(a,event) + await notices(b,event)).toBe(1);
        await expect(b.locator("#toast")).toContainText(done?"уже отмечено":"уже снята");
        expect(await b.evaluate(()=>window.__completionMarks)).toBe(0);
      }
      expect(await a.evaluate(()=>window.__completionHaptics)).toEqual(["success"]);
      expect(await b.evaluate(()=>window.__completionHaptics)).toEqual([]);
    });
  });
}
