// Drive the actual navigation controls. Animation instrumentation observes the
// native object created; it does not replace timing, visibility or focus.
export function runSectionMotion({test, expect, installSafeAppMocks}) {
  for (const width of [390, 1280]) {
    test(`section turn: bounded directional motion and immediate navigation at ${width}px`, async ({browser, browserName}) => {
      const touch = width < 600;
      const context = await browser.newContext({viewport:{width,height:844},hasTouch:touch,isMobile:touch && browserName!=="firefox",serviceWorkers:"block"});
      try {
        const page = await context.newPage();
        await page.emulateMedia({reducedMotion:"no-preference"});
        await page.addInitScript(() => {
          window.__turnCalls = [];
          const original = Element.prototype.animate;
          Element.prototype.animate = function(frames, opts) {
            const anim = original.call(this,frames,opts);
            window.__turnCalls.push({node:this,anim});
            if (window.__holdTurn && this.matches("[data-app-view] h1, [data-app-view] h1 ~ p, [data-app-view] p:has(+ h1)")) anim.pause();
            return anim;
          };
        });
        await installSafeAppMocks(page);
        const snapshot = () => page.evaluate(() => {
          const view = document.querySelector("[data-app-view]:not([hidden])");
          return {
            view:view.dataset.appView,
            current:document.querySelector('.sidebar-link[aria-current="page"]').dataset.view,
            focus:document.activeElement?.id,
            inert:[...document.querySelectorAll("[data-app-view]")].every(node => node.inert === node.hidden),
            turns:window.__turnCalls.filter(x => x.anim.id.startsWith("duet-section-")).map(({node,anim}) => ({
              view:node.closest("[data-app-view]").dataset.appView,tag:node.tagName,id:anim.id,
              start:anim.effect.getKeyframes()[0].transform,duration:anim.effect.getTiming().duration
            })),
            live:document.getAnimations().filter(a => a.id.startsWith("duet-section-")).map(a=>a.effect.target.closest("[data-app-view]").dataset.appView)
          };
        });
        const link = view => page.locator(`#appSidebar [data-view="${view}"]`);
        async function open(view) {
          if(touch) await page.locator("#sidebarToggle").click();
          await link(view).click();
        }
        expect((await snapshot()).turns).toEqual([]); // cold render: no showpiece
        await open("memories");
        const arrival = await snapshot();
        console.log("first actual section turn:",JSON.stringify(arrival.turns));
        expect(arrival).toMatchObject({view:"memories",current:"memories",focus:"memoriesHeading",inert:true});
        expect(arrival.turns.map(x => [x.view,x.tag,x.start])).toEqual([
          ["memories","H1","translateX(12px)"],["memories","P","translateX(5px)"]
        ]);
        expect(arrival.turns.every(x=>x.duration <= 240)).toBe(true);
        // Keep a frame for design review; not a physical-phone measurement.
        if(process.env.OWL_TURN_SHOTS && browserName==="chromium" && touch) {
          await page.evaluate(() => window.__turnCalls.filter(({anim})=>anim.id.startsWith("duet-section-")).forEach(({anim})=>{anim.pause();anim.currentTime=70;}));
          const {mkdir}=await import("node:fs/promises");await mkdir(process.env.OWL_TURN_SHOTS,{recursive:true});
          await page.locator("#viewMemories .memory-heading").screenshot({path:process.env.OWL_TURN_SHOTS+"/memories-70ms.png"});
          await page.evaluate(() => window.__turnCalls.filter(({anim})=>anim.id.startsWith("duet-section-")).forEach(({anim})=>anim.play()));
        }
        // Every intent is followed by another before a frame can elapse. Invoke
        // real button handlers in the same task and check immediate semantics.
        const switches = await page.evaluate((touch) => {
          return ["connection","support","wishes"].map(key => {
            if(touch) document.querySelector("#sidebarToggle").click();
            document.querySelector('#appSidebar [data-view="'+key+'"]').click();
            return {key,shown:document.querySelector("[data-app-view]:not([hidden])").dataset.appView,focus:document.activeElement.id,
              live:document.getAnimations().filter(a=>a.id.startsWith("duet-section-")).map(a=>a.effect.target.closest("[data-app-view]").dataset.appView)};
          });
        },touch);
        expect(switches.map(item=>[item.key,item.shown,item.focus,item.live])).toEqual([
          ["connection","connection","connectionHeading",["connection"]], // Title only; no caption in shared access.
          ["support","support","supportHeading",["support","support"]],
          ["wishes","wishes","premiumHeroTitle",["wishes"]] // The new home has only the title; no redundant kicker.
        ]);
        const last=await snapshot();
        const wishTurns = last.turns.filter(x=>x.view==="wishes");
        expect(wishTurns.map(x=>[x.tag,x.start])).toEqual([["H1","translateX(-12px)"]]);
        expect(wishTurns.every(x=>x.duration <= 240)).toBe(true);
        await expect.poll(async()=> (await snapshot()).live.length).toBe(0);
        const turnsBefore=last.turns.length;
        await open("wishes"); // same destination does not replay
        expect((await snapshot()).turns).toHaveLength(turnsBefore);
        await page.emulateMedia({reducedMotion:"reduce"});
        await open("support");
        const still=await snapshot();
        expect(still).toMatchObject({view:"support",focus:"supportHeading",current:"support",inert:true,live:[]});
        expect(still.turns).toHaveLength(turnsBefore);
        await expect(page.locator("#viewSupport > .page-heading")).toHaveCSS("animation-name","none");
        // Preference change on an active page cannot replay the previous turn.
        await page.emulateMedia({reducedMotion:"no-preference"});
        expect((await snapshot()).turns).toHaveLength(turnsBefore);
        // Freeze the animation clock: clearing now must be a real cancellation, not natural expiry.
        await page.evaluate(() => {window.__holdTurn=true;});
        await open("memories");
        expect((await snapshot()).live).toEqual(["memories","memories"]);
        await page.emulateMedia({reducedMotion:"reduce"});
        await expect.poll(async()=> (await snapshot()).live.length).toBe(0);
        await expect(page.locator("#memoriesHeading")).toBeFocused();
        // On an old WebView with no WAAPI the destination and focus still update.
        await page.evaluate(() => {Element.prototype.animate=undefined;});
        await page.emulateMedia({reducedMotion:"no-preference"});
        await open("connection");
        expect(await snapshot()).toMatchObject({view:"connection",focus:"connectionHeading",current:"connection",inert:true,live:[]});
      } finally { await context.close(); }
    });
  }
}
