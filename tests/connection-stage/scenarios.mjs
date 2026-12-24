import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export function runAccessScenarios({test,expect,installSafeAppMocks}){
  test("first setup offers an explicit invite and a first custom wish without hidden writes", async ({page},info)=>{
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:"reduce"});
    await installSafeAppMocks(page,{dismissOnboarding:false});
    const next=page.locator("#onboardingNext");
    await expect(next).toBeFocused();
    for(let i=0;i<4;i++) await next.click();
    await expect(next).toHaveText("Подключить список");
    await page.screenshot({path:info.outputPath("first-tour-final.png")});
    await next.click();
    await expect(page.locator("#connectionHeading")).toBeFocused();
    const calls=name=>page.evaluate(n=>window.__supabaseMockCalls.filter(c=>c.type==="rpc"&&c.name===n).length,name);
    expect(await calls("create_wishlist_room")).toBe(0);
    expect(await calls("join_wishlist_room")).toBe(0);
    await page.locator("#createRoomButton").click();
    const status=page.locator("#connectionStatus");
    await expect(status).toHaveText("Подключено 💗");
    await expect(status).toHaveAttribute("data-state","connected");
    await expect(status).toHaveCSS("color",await page.locator("html").evaluate(el=>{
      const token=getComputedStyle(el).getPropertyValue("--duet-available").trim();
      return "rgb("+token.slice(1).match(/../g).map(pair=>parseInt(pair,16)).join(", ")+")";
    }));
    await expect(page.locator("#shareInviteButton")).toBeFocused();
    await page.screenshot({path:info.outputPath("first-room-invitation.png")});
    expect(await calls("create_wishlist_room")).toBe(1);
    expect(await calls("join_wishlist_room")).toBe(0);
    const writes=()=>page.evaluate(()=>window.__ourWishlistTestState.wishWriteCount);
    const before=await writes();
    await page.getByRole("button",{name:"Добавить своё желание",exact:true}).click();
    await expect(page.locator("#viewWishes")).toBeVisible();
    await expect(page.locator("#wishInput")).toBeFocused();
    expect(await writes()).toBe(before);
    await page.locator("#wishInput").fill("Наше первое собственное желание");
    await page.screenshot({path:info.outputPath("first-own-wish.png")});
    await page.locator("#addForm").getByRole("button",{name:"Добавить желание",exact:true}).click();
    await expect(page.locator("#wishList")).toContainText("Наше первое собственное желание");
    expect(await writes()).toBe(before+1);
  });

  test("first tour on a restored list offers wishes and does not reconnect",async ({page})=>{
    await page.setViewportSize({width:390,height:810});
    await installSafeAppMocks(page,{dismissOnboarding:false,simulateSavedCurrentRoom:true,expectedConnected:true});
    const next=page.locator("#onboardingNext");
    await expect(next).toBeFocused();
    for(let i=0;i<4;i++) await next.click();
    await expect(next).toHaveText("К желаниям");
    await next.click();
    await expect(page.locator("#onboardingOverlay")).toBeHidden();
    await expect(page.locator("#viewWishes")).toBeVisible();
    expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>c.type==="rpc" &&
      ["create_wishlist_room","join_wishlist_room"].includes(c.name)))).toBe(false);
  });

  for(const [width,theme] of [[320,"dark"],[390,"light"],[1280,"dark"]]){
    test(`shared access invitation workflow ${width} ${theme}`,async({browser,browserName,baseURL})=>{
      const context=await browser.newContext({baseURL,viewport:{width,height:810},colorScheme:theme,hasTouch:width<600,isMobile:width<600&&browserName!=="firefox",reducedMotion:"reduce"});
      try {
        const page=await context.newPage();
        await page.addInitScript(t=>localStorage.setItem("our-wishlist-theme-v1",t),theme);
        await installSafeAppMocks(page);
        if(width<600)await page.locator("#sidebarToggle").click();
        await page.locator('.sidebar-link[data-view="connection"]').click();
        async function capture(name) {
          const dir=process.env.OWL_ACCESS_SCREENS;
          if (!dir) return;
          await expect(page.locator("#toast")).not.toHaveClass(/\bshow\b/);
          await mkdir(dir,{recursive:true});
          await page.locator("#viewConnection").screenshot({path:join(dir,`${browserName}-${width}-${theme}-${name}.png`)});
        }
        await capture("start");
        const input=page.locator("#inviteInput"),joinButton=page.locator("#joinRoomButton");
        await joinButton.click();
        await expect(input).toBeFocused();
        await expect(input).toHaveAttribute("aria-invalid","true");
        await expect(page.locator("#joinFeedback")).toContainText("код");
        await expect(page.locator("#connectionParticipantList")).toContainText("участники");
        const create = page.locator("#createRoomButton");
        const fitCreate = await create.boundingBox(), screenBox = await page.locator("#viewConnection").boundingBox();
        expect(Math.abs(fitCreate.width-screenBox.width)).toBeLessThan(1);
        const heading = page.locator("#connectionHeading");
        await expect(heading).toHaveCSS("text-align", "center");
        expect(Math.abs((await heading.boundingBox()).width-screenBox.width)).toBeLessThan(1);
        await expect(page.locator(".duet-access-join-row")).toHaveCSS("background-color", theme === "dark" ? "rgb(39, 40, 41)" : "rgb(255, 253, 249)");
        const callCount = name => page.evaluate(n => window.__supabaseMockCalls.filter(c=>c.type === "rpc" && c.name === n).length, name);
        expect(await callCount("join_wishlist_room")).toBe(0);
        await input.fill("AB-12");
        await input.press("Enter");
        await expect(input).toHaveValue("AB-12");
        expect(await callCount("join_wishlist_room")).toBe(0);

        await input.fill("C0FFEE1234");
        await context.setOffline(true);
        await expect(page.locator("#connectionStatus")).toHaveText("Нет сети");
        await expect(create).toBeDisabled(); await expect(joinButton).toBeDisabled();
        await expect(input).toBeEditable(); await expect(input).toHaveValue("C0FFEE1234");
        await capture("offline");
        await context.setOffline(false);
        await expect(create).toBeEnabled(); await expect(joinButton).toBeEnabled();

        // Simulate handled RPC errors only inside the in-page fixture. Never contact an actual room.
        await page.evaluate(()=>window.__ourWishlistTestState.rejectNextRoomAction="create_wishlist_room");
        await create.click();
        await expect(page.locator("#connectionActions").getByRole("alert")).toContainText("Нет связи");
        await page.evaluate(()=>window.__ourWishlistTestState.rejectNextRoomAction="join_wishlist_room");
        await joinButton.click();
        await expect(page.locator("#joinFeedback")).toContainText("не найден");
        await expect(input).toHaveValue("C0FFEE1234");

        const code=width === 320 ? "ABCDEF0123456789".repeat(4) : "C0FFEE1234";
        await input.evaluate((field,text)=>{
          const event=new Event("paste",{bubbles:true,cancelable:true});
          Object.defineProperty(event,"clipboardData",{value:{getData:()=>text}});
          field.dispatchEvent(event);
        },"Код приглашения:\n"+code.toLowerCase()+"\n");
        await expect(input).toHaveValue(code);
        await input.press("Enter");
        await expect(page.locator("#connectionStatus")).toHaveText("Подключено 💗");
        await expect(page.locator("#inviteCodeText")).toHaveText(code);
        expect(await callCount("join_wishlist_room")).toBe(2);
        const openList = page.getByRole("button", {name:"Перейти к желаниям", exact:true});
        await expect(openList).toBeFocused();
        expect(Math.abs((await openList.boundingBox()).width-screenBox.width)).toBeLessThan(1);
        await expect(openList).toHaveCSS("background-color", await page.locator("html").evaluate(el => {
          const token = getComputedStyle(el).getPropertyValue("--duet-pink").trim();
          return "rgb(" + token.slice(1).match(/../g).map(pair => parseInt(pair,16)).join(", ") + ")";
        }));
        await expect(page.locator(".duet-invite-group")).toHaveCSS("background-color", theme === "dark" ? "rgb(39, 40, 41)" : "rgb(255, 253, 249)");

        await page.evaluate(()=>{
          window.__accessClipboard=[];
          Object.defineProperty(navigator,"share",{configurable:true,value:undefined});
          Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>window.__accessClipboard.push(t)}});
        });
        const copy=page.locator("#copyInviteButton"), share=page.locator("#shareInviteButton"), notice=page.locator("#inviteCodeWrap [role=status]");
        for(const target of [copy,share,page.locator("#exitRoomButton")]) expect((await target.boundingBox()).height).toBeGreaterThanOrEqual(44);
        const [codeBox,copyBox]=await Promise.all([page.locator("#inviteCodeText").boundingBox(),copy.boundingBox()]);
        expect(codeBox.x+codeBox.width <= copyBox.x+1 || codeBox.y+codeBox.height <= copyBox.y+1).toBe(true);
        const tileBox=await page.locator(".duet-code-line").boundingBox(), shareBox=await share.boundingBox();
        expect(shareBox.y).toBeGreaterThanOrEqual(tileBox.y+tileBox.height-1);
        expect(shareBox.width).toBeGreaterThan(140);
        expect(shareBox.height).toBeLessThanOrEqual(60);
        await capture(width===320 ? "invite-long-code" : "invite");
        await copy.click(); await expect(notice).toHaveText("Код скопирован.");
        expect(await page.evaluate(()=>window.__accessClipboard.at(-1))).toBe(code);
        await share.click(); await expect(notice).toContainText("Приглашение скопировано");
        const invitation=await page.evaluate(()=>window.__accessClipboard.at(-1));
        expect(invitation).toContain("https://t.me/OurWishlist812Bot"); expect(invitation).toContain("\n"+code+"\n");

        // A dismissed local share-sheet stub must not fall through to a clipboard write.
        await page.evaluate(()=>Object.defineProperty(navigator,"share",{configurable:true,value:async()=>{throw new DOMException("cancel","AbortError");}}));
        await share.click(); await expect(notice).toHaveText("");
        expect(await page.evaluate(()=>window.__accessClipboard.length)).toBe(2);
        await page.evaluate(()=>{
          Object.defineProperty(navigator,"share",{configurable:true,value:undefined});
          Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("denied")}}});
        });
        await share.click();
        const manual=page.getByRole("textbox",{name:"Текст приглашения"});
        await expect(manual).toBeVisible(); await expect(manual).toHaveValue(invitation);
        await manual.focus();
        expect(await manual.evaluate(e=>e.selectionEnd-e.selectionStart)).toBe(invitation.length);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
        await capture("manual-copy");
        if(width === 320) {
          const zoom = await page.addStyleTag({content:"html[data-theme]{font-size:200% !important}"});
          await expect.poll(()=>page.locator("#connectionHeading").evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(43);
          expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
          const code = page.locator("#inviteCodeText");
          expect(await code.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
          await zoom.evaluate(e=>e.remove());
        }
        const leave=page.locator("#exitRoomButton"), stay=page.locator("#cancelExitRoomButton");
        await leave.click(); await expect(stay).toBeFocused();
        await stay.press("Escape"); await expect(leave).toBeFocused();
        await leave.click(); await stay.click(); await expect(leave).toBeFocused();
        await leave.click(); await page.locator("#confirmExitRoomButton").click();
        await expect(create).toBeFocused(); await expect(page.locator("#connectionStatus")).toHaveText("Не подключено");
        await expect(manual).toHaveCount(0);
        await expect(input).toHaveValue("");
        expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>c.type==="delete"))).toBe(false);
      } finally {await context.close();}
    });
  }
}
