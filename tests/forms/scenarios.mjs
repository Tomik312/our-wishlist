import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// Use the shipping form with local transport fixtures, never a production account.
export function runWishFormScenarios({ test, expect, installSafeAppMocks }) {
  test("phone sheet protects its draft on backdrop, Escape and Telegram Back, inline on desktop", async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page);
    await page.evaluate(() => {
      const callbacks = new Set();
      window.Telegram.WebApp.BackButton = {
        isVisible:false, show(){this.isVisible=true;}, hide(){this.isVisible=false;},
        onClick(fn){callbacks.add(fn);}, offClick(fn){callbacks.delete(fn);},
        press(){for (const fn of callbacks) fn();}, count(){return callbacks.size;}
      };
    });
    const trigger=page.locator("#addWishToggle"), sheet=page.locator("#addWishComposer");
    const title=page.locator("#wishInput");
    for (const [i,close] of ["backdrop","escape","telegram"].entries()) {
      await trigger.click();
      await expect(sheet).toBeVisible();
      await expect(title).toBeFocused();
      await expect.poll(()=>sheet.evaluate(el=>el.matches(":modal"))).toBe(true);
      await expect.poll(()=>page.evaluate(()=>window.Telegram.WebApp.BackButton.count())).toBe(1);
      if (!i) await title.fill("Наше воскресенье");
      else await expect(title).toHaveValue("Наше воскресенье");
      if (close==="backdrop") {
        const box=await sheet.boundingBox();
        expect(box.y).toBeGreaterThan(2);
        await page.mouse.click(10,box.y/2);
      } else if (close==="escape") await title.press("Escape");
      else await page.evaluate(()=>window.Telegram.WebApp.BackButton.press());
      await expect(sheet).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect.poll(()=>page.evaluate(()=>window.Telegram.WebApp.BackButton.count())).toBe(0);
    }
    await trigger.click();
    await page.setViewportSize({width:1200,height:840});
    await expect.poll(()=>sheet.evaluate(el=>el.matches(":modal"))).toBe(false);
    await expect(sheet).toBeVisible(); await expect(title).toHaveValue("Наше воскресенье");
    await expect.poll(()=>page.evaluate(()=>window.Telegram.WebApp.BackButton.isVisible)).toBe(false);
  });

  for (const nativeDialog of [true,false]) {
    test(`older phone without :modal selector and ${nativeDialog ? "with native dialog" : "with inline fallback"}`, async ({page}) => {
      await page.setViewportSize({width:390,height:844});
      await page.emulateMedia({reducedMotion:"reduce"});
      const errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.addInitScript(native => {
        for (const name of ["matches","closest"]) {
          const method=Element.prototype[name];
          Element.prototype[name]=function(selector,...args) {
            if (selector.includes(":modal")) throw new DOMException("Unsupported selector","SyntaxError");
            return method.call(this,selector,...args);
          };
        }
        const supports=CSS.supports.bind(CSS);
        CSS.supports=(...args)=>args.join("").includes(":modal") ? false : supports(...args);
        if (!native) {
          for (const method of ["showModal","show","close"]) Object.defineProperty(HTMLDialogElement.prototype,method,{value:undefined,configurable:true});
        }
      },nativeDialog);
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      const add=page.locator("#addWishToggle"), sheet=page.locator("#addWishComposer"), title=page.locator("#wishInput");
      await add.click();
      await expect(sheet).toBeVisible();
      await expect(title).toBeFocused();
      await expect.poll(()=>sheet.evaluate(el=>el.hasAttribute("data-sheet-modal"))).toBe(nativeDialog);
      await title.fill("Старый WebView");
      await page.locator("#wishUrlToggle").click();
      const url=page.locator("#wishUrlInput");
      await url.fill("https://example.com");
      await page.setViewportSize({width:390,height:420});
      await expect(url).toBeFocused();
      if (nativeDialog) await expect.poll(()=>url.evaluate(el=>el.getBoundingClientRect().bottom<=window.innerHeight)).toBe(true);
      await page.locator("#closeAddWishComposer").click();
      await expect(sheet).toBeHidden();
      await expect(add).toBeFocused();
      expect(await sheet.getAttribute("data-sheet-modal")).toBeNull();
      expect(await page.locator("html").getAttribute("data-wish-sheet-modal")).toBeNull();
      await page.setViewportSize({width:390,height:844});
      await add.click();
      await expect(title).toHaveValue("Старый WebView");
      await expect(url).toHaveValue("https://example.com");
      await page.locator("#addForm button[type=submit]").click();
      await expect(sheet).toBeHidden();
      await expect(page.locator("#wishList .wish").filter({hasText:"Старый WebView"})).toHaveCount(1);
      expect(errors).toEqual([]);
    });
  }

  test("short composer: optional rows stay compact and populated link details return with the draft", async ({page}) => {
    await page.setViewportSize({width:320,height:740});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    const composer=page.locator("#addWishComposer"), toggle=page.locator("#addWishToggle");
    await toggle.click();
    const link=page.locator("#wishUrlInput"),price=page.locator("#wishPriceInput");
    await page.locator("#wishInput").fill("Керамическая чашка");
    await page.locator("#wishUrlToggle").click();
    await link.fill("https://example.com/cup");
    await price.fill("420");
    await page.locator("#wishUrlToggle").click();
    await expect(price).toBeHidden();
    await page.locator("#closeAddWishComposer").click();
    await toggle.click();
    await expect(price).toBeVisible();
    await expect(link).toHaveValue("https://example.com/cup");
    await expect(price).toHaveValue("420");
    await expect(page.locator("#wishInput")).toBeFocused();
    for(const id of ["wishCategoryInput","wishPlannedFor"]){
      const shape=await composer.locator("#"+id).evaluate(el=>{
        const label=el.labels[0].getBoundingClientRect(),field=el.getBoundingClientRect();
        return {inline:label.right<=field.left+1 && label.bottom>field.top && label.top<field.bottom, height:field.height};
      });
      expect(shape.inline,id+" current value belongs on its label row").toBe(true);
      expect(shape.height).toBeGreaterThanOrEqual(44);
    }
    const formBox=await page.locator("#addForm").boundingBox();
    const save=composer.getByRole("button",{name:"Добавить желание",exact:true});
    expect((await save.boundingBox()).width/formBox.width).toBeGreaterThan(.94);
    await save.click();
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(link).toBeHidden();
    await expect(page.locator("#wishInput")).toHaveValue("");
    await page.locator("#wishInput").fill("Прогулка без деталей");
    await expect(toggle).toBeHidden();
    // Two rapid submit events must result in one insert, even with no optional values.
    await page.locator("#addForm").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
    await expect(toggle).toBeVisible();
    const rows = await page.evaluate(() => window.__ourWishlistTestState.items.filter(w => w.text === "Прогулка без деталей"));
    expect(rows).toHaveLength(1);
  });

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

        // Measure the actual painted field, not just a declared design token.
        async function expectFieldBoundaries(area) {
          const fields=await area.locator("input,textarea,select").evaluateAll(nodes=>{
            const canvas=document.createElement("canvas");
            canvas.width=canvas.height=1;
            const ctx=canvas.getContext("2d",{willReadFrequently:true});
            const rgba=css=>{
              ctx.clearRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);
              return Array.from(ctx.getImageData(0,0,1,1).data);
            };
            const lum=rgb=>rgb.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
              .reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
            const contrast=(a,b)=>{const [low,high]=[lum(a),lum(b)].sort((x,y)=>x-y);return (high+.05)/(low+.05);};
            return nodes.filter(el=>el.getClientRects().length&&!el.closest("[hidden]")).map(el=>{
              const style=getComputedStyle(el), box=el.getBoundingClientRect();
              let surround=el.parentElement;
              while(surround&&rgba(getComputedStyle(surround).backgroundColor)[3]!==255)surround=surround.parentElement;
              const background=surround?getComputedStyle(surround).backgroundColor:style.getPropertyValue("--duet-bg");
              const border=rgba(style.borderTopColor), fill=rgba(style.backgroundColor), behind=rgba(background);
              return {label:el.id||el.className, height:box.height, size:parseFloat(style.fontSize),
                solid:style.borderTopStyle==="solid" && parseFloat(style.borderTopWidth)>=1 && border[3]===255 && fill[3]===255 && behind[3]===255,
                fillRatio:contrast(border,fill), canvasRatio:contrast(border,behind)};
            });
          });
          expect(fields.length).toBeGreaterThanOrEqual(5);
          for(const field of fields) {
            expect(field.solid, field.label+" visible perimeter").toBe(true);
            expect(field.fillRatio, field.label+" border/field contrast").toBeGreaterThanOrEqual(3);
            expect(field.canvasRatio, field.label+" border/canvas contrast").toBeGreaterThanOrEqual(3);
            expect(field.height, field.label+" height").toBeGreaterThanOrEqual(44);
            expect(field.size, field.label+" font size").toBeGreaterThanOrEqual(16);
          }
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
        await expectFieldBoundaries(composer);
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
        await expectFieldBoundaries(editor);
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
  for (const [label, selector, forceInline] of [["title", "#wishInput"], ["price", "#wishPriceInput"], ["support", "#supportMessage"],
    ["title","#wishInput",true],["price","#wishPriceInput",true]]) {
    test(`visible toast does not obscure focused ${label} in a short viewport${forceInline?" (legacy inline)":""}`, async ({browser,browserName,baseURL}, testInfo) => {
      const context=await browser.newContext({baseURL,viewport:{width:320,height:390},hasTouch:true,
        isMobile:browserName!=="firefox",reducedMotion:"reduce"});
      try {
        const page=await context.newPage();
        if (forceInline) await page.addInitScript(()=>Object.defineProperty(HTMLDialogElement.prototype,"showModal",{value:undefined}));
        await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
        // Exercise the nonzero Telegram top/bottom insets too.
        if(label==="price") await page.evaluate(()=>{
          document.documentElement.style.setProperty("--tg-content-safe-area-inset-top","24px");
          document.documentElement.style.setProperty("--tg-content-safe-area-inset-bottom","24px");
        });
        if(label==="support"){
          await page.locator("#sidebarToggle").click();
          await page.locator('#appSidebar [data-view="support"]').click();
        } else {
          await page.locator("#addWishToggle").click();
          if(label==="price") await page.locator("#wishUrlToggle").click();
        }
        const field=page.locator(selector);
        const sheet=page.locator("#addWishComposer[data-sheet-modal]");
        // A native sheet has a top-layer status; the ordinary document toast
        // is not painted over the sheet. Test the notification users see.
        const inSheet=label!=="support" && await sheet.count()===1;
        const toastSelector=inSheet?".wish-sheet-status":"#toast";
        const toast=page.locator(toastSelector);
        await field.focus();
        if (forceInline) expect(inSheet).toBe(false);
        if (inSheet) await expect.poll(()=>field.evaluate(el=>{
          const f=el.getBoundingClientRect(),header=el.closest("#addWishComposer[data-sheet-modal]")?.querySelector(".wish-sheet-header");
          return f.top>=(header?.getBoundingClientRect().bottom ?? 0) && f.bottom<=innerHeight+1;
        })).toBe(true);
        await field.evaluate(el=>{
          // Leave the bottom edge fully visible in the actual scrolling
          // context. A status that appears later must not move it off screen.
          const scroller=el.closest("#addWishComposer[data-sheet-modal]") || window;
          scroller.scrollBy({top:el.getBoundingClientRect().bottom-(innerHeight-8),behavior:"instant"});
          window.dispatchEvent(new Event("offline"));
        });
        await expect(toast).toBeVisible();
        if (!inSheet) await expect(toast).toHaveClass(/\bshow\b/);
        await expect(toast).toHaveText("Нет подключения. Проверь интернет.");
        await expect(toast).toHaveAttribute("aria-live","polite");
        await expect(field).toBeFocused();
        const geometry=()=>field.evaluate((el,{toastSelector,inSheet})=>{
          const toast=document.querySelector(toastSelector);
          const f=el.getBoundingClientRect(),t=toast.getBoundingClientRect();
          const hit=document.elementFromPoint(t.left+t.width/2,t.top+t.height/2);
          return {field:[f.top,f.bottom],toast:[t.top,t.bottom],overlap:Math.max(0,Math.min(f.bottom,t.bottom)-Math.max(f.top,t.top)),height:innerHeight,
            visible: (inSheet ? toast.contains(hit) : toast.classList.contains("show")) && Number(getComputedStyle(toast).opacity)>0,
            focused:document.activeElement===el};
        },{toastSelector,inSheet});
        let observed;
        await expect.poll(async()=>{const g=observed=await geometry();return g.visible&&g.focused&&g.overlap<=0.5
          && g.field[0]>=0 && g.field[1]<=g.height+1 && g.toast[0]>=(label==="price"?24:0)
          && g.toast[1]<=g.height+1;
        },{timeout:1000}).toBe(true);
        // Log the exact passing sample, not the hidden toast after its timeout.
        console.log(label,JSON.stringify(observed));
        if((await geometry()).visible) await page.screenshot({path:testInfo.outputPath(label+".png")});
        await field.evaluate(el=>{
          el.blur();
          window.dispatchEvent(new Event("offline"));
        });
        // While still visible (and after focus has ended), return to the
        // normal bottom inset without changing its announcement or duration.
        if (inSheet) {
          await expect.poll(async()=>{const g=await geometry();return g.visible&&g.toast[0]>=(label==="price"?24:0)&&g.toast[1]<=g.height+1;},{timeout:1000}).toBe(true);
          await expect(toast).toHaveText("Нет подключения. Проверь интернет.");
          await expect(toast).toBeHidden();
        } else {
          await expect.poll(()=>toast.evaluate(el=>Math.abs(el.getBoundingClientRect().bottom-
            (document.documentElement.clientHeight-parseFloat(getComputedStyle(el).bottom)))),{timeout:1000}).toBeLessThan(1.1);
          await expect(toast).toHaveClass(/\bshow\b/);
          await expect(toast).not.toHaveClass(/\bshow\b/);
        }
      }finally{await context.close();}
    });
  }

}
