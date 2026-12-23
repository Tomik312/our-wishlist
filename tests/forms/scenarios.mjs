import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// Use the shipping form with local transport fixtures, never a production account.
export function runWishFormScenarios({ test, expect, installSafeAppMocks }) {
  for (const [width, theme] of [[320, "dark"], [390, "light"], [1280, "light"], [1280, "dark"]]) {
    test(`wish form layout and recovery ${width}px ${theme}`, async ({ browser, browserName, baseURL }) => {
      const context = await browser.newContext({
        baseURL, locale: "ru-RU", viewport: { width, height: 810 }, hasTouch: width < 600,
        isMobile: width < 600 && browserName !== "firefox", colorScheme: theme, reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        await page.addInitScript(t => localStorage.setItem("our-wishlist-theme-v1", t), theme);
        await installSafeAppMocks(page, { simulateSavedCurrentRoom: true, expectedConnected: true });
        async function capture(name, element) {
          const dir = process.env.OWL_FORM_EVIDENCE;
          if (!dir) return;
          await expect(page.locator("#toast")).not.toHaveClass(/\bshow\b/);
          await mkdir(dir, { recursive: true });
          await element.screenshot({path:join(dir, `${browserName}-${width}-${theme}-${name}.png`)});
        }

        const composer = page.locator("#addWishComposer");
        const title = page.locator("#wishInput");
        const save = page.locator("#addForm button[type=submit]");
        await page.locator("#addWishToggle").click();
        await expect(title).toBeFocused();
        await title.fill("Пикник у озера");
        await page.locator("#wishDescriptionInput").fill("Взять плед и термос.");
        await page.locator("#wishPriorityInput").selectOption("3");
        const [titleBox, formBox] = await Promise.all([title.boundingBox(), page.locator("#addForm").boundingBox()]);
        expect(titleBox.width / formBox.width, "The title should not compete with actions").toBeGreaterThan(.94);
        await expect(save).toContainText("Добавить");
        await capture("create", composer);

        // A collapsed invalid optional value must not disappear or fail silently.
        const summary = page.locator("#wishUrlToggle");
        const link = page.locator("#wishUrlInput");
        await summary.click();
        await link.fill("не ссылка");
        await summary.click();
        await save.click();
        await expect(link).toBeFocused();
        await expect(composer.getByRole("alert")).toContainText("ссылк");
        await link.fill("https://пример.рф/picnic basket?city=two towns");
        await page.locator("#wishPriceInput").fill("1250,50");
        await page.locator("#wishCategoryInput").selectOption("outdoors");
        await page.locator("#wishPlannedFor").fill("2028-07-12");
        await summary.click();
        await title.fill("   ");
        await save.click();
        await expect(title).toBeFocused();
        await expect(composer.getByRole("alert")).toContainText("название");

        await title.fill("Пикник у озера");
        await save.click();
        const row = page.locator("#wishList .wish").filter({hasText:"Пикник у озера"});
        await expect(row).toBeVisible();
        await row.locator(".wish-more-button").click();
        await row.getByRole("button", {name:"Изменить", exact:true}).click();
        const editor = page.locator(".wish.is-editing");
        const editSave = editor.getByRole("button", {name:"Сохранить желание"});
        const price = editor.getByLabel("Примерная цена, ₽");
        await expect(editor.getByLabel("Изменить текст желания")).toBeFocused();
        await expect(editor.getByLabel("Изменить ссылку желания")).toHaveValue("https://xn--e1afmkfd.xn--p1ai/picnic%20basket?city=two%20towns");
        await expect(editor.locator(".wish-category-field select")).toHaveValue("outdoors");
        await expect(editor.locator(".wish-plan-field input")).toHaveValue("2028-07-12");
        await expect(price).toBeVisible();
        await price.fill("12,345");
        await editSave.click();
        await expect(price).toBeFocused();
        await expect(editor.getByRole("alert")).toContainText("запятой");
        // Rechecking a collapsed invalid estimate must reopen the section,
        // keep the error accessible, and not swallow the next valid Save.
        await editor.locator(".wish-url-disclosure summary").click();
        await editSave.click();
        await expect(price).toBeFocused();
        await expect(price).toHaveAttribute("aria-invalid","true");
        await expect(price).toHaveAccessibleDescription(/запятой/);
        await price.fill("750");
        await expect(editor.getByRole("alert")).toHaveCount(0);
        await expect(editSave).toContainText("Сохранить");
        await capture("edit", editor);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
        if (width === 390) {
          // A shortened viewport approximates an open keyboard; this is not a native IME test.
          await page.setViewportSize({width, height:390});
          await price.focus();
          await price.scrollIntoViewIfNeeded();
          const box = await price.boundingBox();
          expect(box.y).toBeGreaterThanOrEqual(-1);
          expect(box.y + box.height).toBeLessThanOrEqual(391);
        }
        await editSave.click();
        await expect(page.locator("#wishList .wish-price-note").filter({hasText:"750"})).toHaveCount(1);
      } finally {
        await context.close();
      }
    });
  }

  test("a collapsed invalid price reopens on keyboard resubmission and one corrected click saves once", async ({page}) => {
    await page.setViewportSize({width:1280, height:810});
    await installSafeAppMocks(page, {simulateSavedCurrentRoom:true, expectedConnected:true});
    const title = page.locator("#wishInput");
    const toggle = page.locator("#wishUrlToggle");
    const disclosure = page.locator("#wishUrlDisclosure");
    const price = page.locator("#wishPriceInput");
    const save = page.locator("#addForm button[type=submit]");
    const alert = disclosure.getByRole("alert");
    const inserted = () => page.evaluate(() => window.__ourWishlistTestState.wishInsertCount);
    const assertInvalid = async () => {
      await expect(disclosure).toHaveJSProperty("open", true);
      await expect(price).toBeFocused();
      await expect(price).toHaveAttribute("aria-invalid", "true");
      await expect(alert).toContainText("запятой");
      await expect(price).toHaveAttribute("aria-describedby", await alert.getAttribute("id"));
      expect(await inserted()).toBe(0);
    };

    await page.locator("#addWishToggle").click();
    await title.fill("Проверить цену после исправления");
    await toggle.click();
    await price.fill("12,345");
    await toggle.click();
    await save.click();
    await assertInvalid();

    // The existing custom error causes native validation before React onSubmit.
    await toggle.click();
    await expect(price).toBeHidden();
    await title.press("Enter");
    await assertInvalid();

    await price.fill("750");
    await expect(alert).toHaveCount(0);
    await expect(price).not.toHaveAttribute("aria-invalid", "true");
    await save.click();
    const row = page.locator("#wishList .wish").filter({hasText:"Проверить цену после исправления"});
    await expect(row.locator(".wish-price-note")).toContainText("750");
    expect(await inserted()).toBe(1);
    expect(await page.evaluate(() => window.__ourWishlistTestState.items.find(wish => wish.text === "Проверить цену после исправления")?.estimated_price_kopecks)).toBe(75000);
  });
}
