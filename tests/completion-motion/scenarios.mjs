export function completionMotionScenarios({test,expect,installSafeAppMocks}){
  for(const width of [390,1280])test(`confirmed motion belongs to its check, not a stale screen coordinate at ${width}px`,async({browser,browserName})=>{
    const context=await browser.newContext({viewport:{width,height:844},hasTouch:width<600,isMobile:width<600 && browserName!=='firefox',serviceWorkers:'block'});
    try{
      const page=await context.newPage();await page.emulateMedia({reducedMotion:'no-preference'});
      await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
      const ids=await page.evaluate(()=>{
        const state=window.__ourWishlistTestState;
        const ids=['Рассвет на набережной','Чай с пирогом','Наш вечер в кино','Прогулка вдвоём'].map(text=>{const row=state.addRemoteWish({text});state.emitDatabaseChange('INSERT',row);return row.id;});
        const proof=window.__completionProof={haptic:[],particles:0,marks:[]};
        window.Telegram.WebApp.HapticFeedback={notificationOccurred:kind=>proof.haptic.push(kind)};
        new MutationObserver(records=>{
          for(const r of records){
            if(r.type==='childList') for(const node of r.addedNodes)if(node.nodeType===1&&node.matches('.celebration-particle'))proof.particles++;
            if(r.type==='attributes'&&r.target.hasAttribute('data-wish-confirmed')){
              const b=r.target,rect=b.getBoundingClientRect();
              proof.marks.push({id:b.closest('.wish').dataset.wishId,check:getComputedStyle(b.querySelector('.wish-check-mark')).animationName,
                halo:getComputedStyle(b,'::after').animationName,petals:getComputedStyle(b,'::before').animationName,width:rect.width,height:rect.height});
            }
          }
        }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-wish-confirmed'],childList:true});
        return ids;
      });
      const row=id=>page.locator(`#wishList .wish[data-wish-id="${id}"]`),check=id=>row(id).locator('.check-button');
      // Hold the real pointer on the control: visual feedback must never shrink its hit area.
      await check(ids[0]).scrollIntoViewIfNeeded();
      const bounds=await check(ids[0]).boundingBox();
      await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
      await page.mouse.down();
      try {
        await expect.poll(()=>check(ids[0]).evaluate(button=>button.matches(':active'))).toBe(true);
        // Wait for the browser to finish any press transition before measuring.
        await check(ids[0]).evaluate(async button=>{await Promise.all(button.getAnimations().map(a=>a.finished.catch(()=>{})));});
        const held=await check(ids[0]).boundingBox();
        expect(held.width).toBeGreaterThanOrEqual(44);expect(held.height).toBeGreaterThanOrEqual(44);
      }finally{await page.mouse.up();}
      await expect(check(ids[0])).toHaveAttribute('aria-pressed','true');
      await expect.poll(()=>page.evaluate(()=>window.__completionProof.haptic.length)).toBe(1);
      const proof=await page.evaluate(()=>window.__completionProof);
      console.log('actual completion: '+JSON.stringify(proof));
      expect(proof.particles,'no detached particles over unrelated wishes').toBe(0);
      expect(proof.marks).toHaveLength(1);
      expect(proof.marks[0]).toMatchObject({id:ids[0],check:'wish-seal-mark',halo:'wish-seal-halo',petals:'wish-seal-petals'});
      expect(proof.marks[0].width).toBeGreaterThanOrEqual(44);expect(proof.marks[0].height).toBeGreaterThanOrEqual(44);
      await expect(page.locator('[data-wish-confirmed]')).toHaveCount(0);
      if(process.env.OWL_SEAL_SHOTS && browserName==='chromium' && width===390){
        // Presentation sample of the actual controlled UI at a known animation phase, not a timing/FPS measurement.
        const {mkdir}=await import('node:fs/promises');await mkdir(process.env.OWL_SEAL_SHOTS,{recursive:true});
        await check(ids[0]).evaluate(button=>{button.setAttribute('data-wish-confirmed','');
          const tracks=button.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('wish-seal-'));
          tracks.forEach(a=>{a.pause();a.currentTime=115;});
        });
        await row(ids[0]).screenshot({path:process.env.OWL_SEAL_SHOTS+'/confirmed-115ms-mobile.png'});
        await check(ids[0]).evaluate(button=>button.removeAttribute('data-wish-confirmed'));
        // Ignore the manually replayed presentation sample in functional counts.
        await page.evaluate(()=>window.__completionProof.marks.splice(1));
      }
      // The exact wish disappears under this filter. No effect substitutes a neighbour or the old screen coordinate.
      await page.locator('#homeActiveFilter').click();await check(ids[1]).click();await expect(row(ids[1])).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>window.__completionProof.haptic.length)).toBe(2);
      expect(await page.evaluate(()=>[window.__completionProof.particles,window.__completionProof.marks.length])).toEqual([0,1]);
      // Reduced motion still conveys the state and preserves the user's native haptic preference.
      await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#homeWishAction').click();await check(ids[2]).click();
      await expect(check(ids[2])).toHaveAttribute('aria-pressed','true');
      await expect.poll(()=>page.evaluate(()=>window.__completionProof.haptic.length)).toBe(3);
      expect(await page.evaluate(()=>[window.__completionProof.particles,window.__completionProof.marks.length])).toEqual([0,1]);
      // A late save should not celebrate over a different screen.
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.evaluate(()=>{window.__ourWishlistTestState.holdWishRead='full';});
      await check(ids[3]).click();
      await expect.poll(()=>page.evaluate(()=>typeof window.__ourWishlistTestState.releaseWishRead)).toBe('function');
      const memories=page.locator('#appSidebar [data-view="memories"]');
      if(await memories.evaluate(el=>Boolean(el.closest('[inert]'))) || !await memories.isVisible())await page.locator('#sidebarToggle').click();
      await memories.click();await expect(page.locator('#viewMemories')).toBeVisible();
      await page.evaluate(()=>window.__ourWishlistTestState.releaseWishRead());await expect(check(ids[3])).toHaveAttribute('aria-busy','false');
      expect(await page.evaluate(()=>[window.__completionProof.particles,window.__completionProof.marks.length,window.__completionProof.haptic.length])).toEqual([0,1,3]);
    }finally{await context.close();}
  });

  test('a held completion returns to its own check only while the user keeps that focus', async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await page.evaluate(()=>{
      const s=window.__ourWishlistTestState;
      for(const [id,text] of [['focus-kept','Вечер вдвоём'],['focus-moved','Прогулка'],['focus-returned','Чай']])
        s.emitDatabaseChange('INSERT',s.addRemoteWish({id,text}));
    });
    const search=page.locator('#wishSearch');
    for(const id of ['focus-kept','focus-moved','focus-returned']) {
      const row=page.locator(`#wishList [data-wish-id="${id}"]`), check=row.locator('.check-button');
      await page.evaluate(()=>{window.__ourWishlistTestState.holdWishRead='full';});
      await check.press('Enter');
      await expect.poll(()=>page.evaluate(()=>typeof window.__ourWishlistTestState.releaseWishRead)).toBe('function');
      await expect(check).toBeDisabled();
      if(id!=='focus-kept') {
        await search.focus(); await expect(search).toBeFocused();
        if(id==='focus-returned') { await row.focus(); await expect(row).toBeFocused(); }
      }
      await page.evaluate(()=>window.__ourWishlistTestState.releaseWishRead());
      await expect(check).toBeEnabled(); await expect(check).toHaveAttribute('aria-pressed','true');
      await expect(id==='focus-kept'?check:id==='focus-moved'?search:row).toBeFocused();
    }
  });

  test('changing motion preference mid-confirmation never replays the old ring', async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    const id=await page.evaluate(()=>{
      const state=window.__ourWishlistTestState;
      const wish=state.addRemoteWish({text:'Вечер вдвоём'});
      state.emitDatabaseChange('INSERT',wish);
      window.__motionHaptics=[];
      window.Telegram.WebApp.HapticFeedback={notificationOccurred:kind=>window.__motionHaptics.push(kind)};
      return wish.id;
    });
    const check=page.locator(`#wishList [data-wish-id="${id}"] > .check-button`);
    await expect(check).toBeVisible();
    // Hold page timers: a suspended WebView may deliver its cleanup timeout late.
    // The test changes the real browser media preference, not the listener or CSS.
    const now=new Date('2026-01-01T10:00:00Z');
    await page.clock.install({time:now});await page.clock.pauseAt(new Date(+now+1000));
    await check.evaluate(button=>{button.focus();button.click();});
    await page.clock.runFor(64);
    const snapshot=()=>check.evaluate(button=>({
      halo:getComputedStyle(button,'::after').animationName,checked:button.getAttribute('aria-pressed'),
      focused:document.activeElement===button,haptics:window.__motionHaptics.slice()
    }));
    const steady={checked:'true',focused:true,haptics:['success']};
    expect(await snapshot()).toEqual({...steady,halo:'wish-seal-halo'});
    // Wait for delivery of the native change, not merely an updated matches value.
    async function preference(value) {
      await page.evaluate(()=>{window.__preferenceDelivered=new Promise(resolve=>{
        const media=window.matchMedia('(prefers-reduced-motion: reduce)');
        media.addEventListener('change',()=>resolve(),{once:true});
      });});
      await page.emulateMedia({reducedMotion:value});
      await page.clock.runFor(32);
      await page.evaluate(()=>window.__preferenceDelivered);
    }
    await preference('reduce');
    expect(await snapshot()).toEqual({...steady,halo:'none'});
    await preference('no-preference');
    expect(await snapshot()).toEqual({...steady,halo:'none'});
  });
  test("priority motion moves only the affected title and never reruns for a reduced-motion user", async ({page}) => {
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:"no-preference"});
    await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
    await expect.poll(()=>page.evaluate(()=>window.__ourWishlistTestState.channelStatus)).toBe("SUBSCRIBED");
    await page.evaluate(()=>{
      const s=window.__ourWishlistTestState;
      for (const [id,priority] of [["p-low",1],["p-normal",2]]) s.emitDatabaseChange("INSERT",s.addRemoteWish({id,text:id,priority}));
      const animate=Element.prototype.animate;
      window.__rowMoves=[];
      Element.prototype.animate=function(...args){
        const result=animate.apply(this,args);
        if(this.matches("#wishList .wish-text")) window.__rowMoves.push([this.closest("article").dataset.wishId,args[0][0].transform]);
        return result;
      };
    });
    const row=page.locator('#wishList [data-wish-id="p-low"]');
    await row.locator("summary").click();
    await row.getByRole("button",{name:"Очень хочется",exact:true}).click();
    await expect(row).toHaveAttribute("data-priority","3");
    await expect(page.locator("#wishList .wish").first()).toHaveAttribute("data-wish-id","p-low");
    expect(await page.evaluate(()=>window.__rowMoves)).toEqual([["p-low","translateY(18px)"]]);
    await page.emulateMedia({reducedMotion:"reduce"});
    await row.locator("summary").click();
    await row.getByRole("button",{name:"Когда-нибудь",exact:true}).click();
    await expect(row).toHaveAttribute("data-priority","1");
    await expect(page.locator("#wishList .wish").last()).toHaveAttribute("data-wish-id","p-low");
    expect(await page.evaluate(()=>window.__rowMoves.length)).toBe(1);
  });

}
