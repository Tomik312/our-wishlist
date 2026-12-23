import {mkdir} from "node:fs/promises";
export function discussionScenarios({test,expect,installSafeAppMocks}){
test("local SQL discussion: integrated wish menu, lost acknowledgement, two members, revoked read, outsider, mobile and desktop",async({browser,browserName})=>{
 test.setTimeout(110_000);
 test.skip(["off","bad"].includes(process.env.OWL_DISCUSSION_TARGET),"Feature disabled");
 const {makeDb,wishId}=await import("./database.mjs"),db=await makeDb();const ctxs=[];
 try{
 async function device(subject,width,theme){
  const c=await browser.newContext({viewport:{width,height:820},hasTouch:width<600,serviceWorkers:"block"});ctxs.push(c);
  const page=await c.newPage();await c.route("https://**/*",route=>route.abort());await page.addInitScript(t=>localStorage.setItem("our-wishlist-theme-v1",t),theme);
  await page.addInitScript(()=>{
    window.__discussionRpcNames=[];
    window.__discussionFixtureRpc=(name,args)=>({
      async abortSignal(signal){
        window.__discussionRpcNames.push(name);
        try{
          const response=await fetch("/__owl_local_discussion/"+name,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(args),signal});
          return {data:response.ok?await response.json():null,status:response.status,error:response.ok?null:{code:"fixture"}};
        }catch{return {data:null,status:0,error:{code:"fixture_transport"}};}
      }
    });
  });
  let lose=false,revoked=false;
  await page.route("**/__owl_local_discussion/*",async route=>{
   const request=route.request(),u=new URL(request.url());expect(request.method()).toBe("POST");expect(u.search).toBe("");expect(u.hostname).toBe("127.0.0.1");
   const name=u.pathname.split("/").pop(),result=await db.rpc(revoked?"X":subject,name,request.postDataJSON());
   if(lose&&name==="save_wish_comment"){lose=false;return route.abort("failed");}
   await route.fulfill({status:200,contentType:"application/json",headers:{"Cache-Control":"no-store"},body:JSON.stringify(result)});
  });
  await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
  const target=await page.evaluate(()=>window.__supabaseMockCalls.find(c=>c.type==="createClient")?.url);
  const expectedTarget=process.env.OWL_DISCUSSION_TARGET==="staging"?"https://sjdypwutolbovmjkmcas.supabase.co":new URL(page.url()).origin;
  expect(target).toBe(expectedTarget);
  expect(await page.evaluate(()=>window.__discussionRpcNames)).toEqual([]);
  await page.evaluate(id=>{const s=window.__ourWishlistTestState,row=s.addRemoteWish({id,room_id:"phone-selected-room",text:"Встретить рассвет у воды",description:"Взять термос и выбрать тихое место на берегу.",priority:3,category_id:"outdoors",done:false});s.emitDatabaseChange("INSERT",row);},wishId);
  const menu=page.locator(`#wishList [data-wish-id="${wishId}"] .wish-more-button`);await menu.click();
  expect(await page.evaluate(()=>window.__discussionRpcNames)).toEqual([]);
  await page.getByRole("button",{name:"Обсудить желание"}).click();const modal=page.getByRole("dialog",{name:"Встретить рассвет у воды"});await expect(modal).toBeVisible();
  return {page,modal,menu,lose(){lose=true;},revoke(){revoked=true;}};
 }
 const a=await device("A",390,"light"),b=await device("B",320,"dark");
 await expect(a.modal.getByText("Здесь пока тихо.",{exact:false})).toBeVisible();
 a.lose();const draft=a.modal.getByLabel("Комментарий",{exact:true});await draft.fill("Возьмём плед?");await a.modal.getByRole("button",{name:"Отправить комментарий"}).click();
 await expect(a.modal.getByRole("alert")).toContainText("Не удалось подтвердить");await expect(draft).toHaveValue("Возьмём плед?");await a.modal.getByRole("button",{name:"Повторить"}).click();
 await expect(a.modal.getByText("Возьмём плед?",{exact:true})).toHaveCount(1);await expect(draft).toHaveValue("");
 await b.modal.getByRole("button",{name:"Обновить обсуждение"}).click();await expect(b.modal.locator(".comment-by").first()).toContainText("Партнёр");
 await b.modal.getByLabel("Комментарий",{exact:true}).fill("Да, и чай с мятой.");await b.modal.getByRole("button",{name:"Отправить комментарий"}).click();await expect(b.modal.locator(".comments li")).toHaveCount(2);
 await b.modal.getByRole("button",{name:"Нравится, 0"}).click();await expect(b.modal.getByRole("button",{name:"Нравится, 1"})).toHaveAttribute("aria-pressed","true");
 await a.modal.getByRole("button",{name:"Обновить обсуждение"}).click();await expect(a.modal.locator(".comments li")).toHaveCount(2);await expect(a.modal.getByRole("button",{name:"Нравится, 1"})).toHaveAttribute("aria-pressed","false");
 await b.modal.getByRole("button",{name:"Мечта, 0"}).click();await expect(b.modal.getByRole("button",{name:"Мечта, 1"})).toHaveAttribute("aria-pressed","true");await expect(b.modal.getByRole("button",{name:"Нравится, 0"})).toBeVisible();
 async function capture(d,width,theme){await d.page.setViewportSize({width,height:820});await expect(d.page.locator("html")).toHaveAttribute("data-theme",theme);
 const contrast=await d.modal.evaluate(el=>{const rgb=v=>v.match(/[\d.]+/g).slice(0,3).map(Number);const lum=v=>rgb(v).map(i=>{i/=255;return i<=.04045?i/12.92:((i+.055)/1.055)**2.4}).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);const a=lum(getComputedStyle(el.querySelector("h2")).color),b=lum(getComputedStyle(el).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});expect(contrast).toBeGreaterThanOrEqual(4.5);
 const metrics=await d.modal.evaluate(el=>[el.scrollWidth,el.clientWidth,el.querySelector(".send").getBoundingClientRect().width,el.querySelector(".send").getBoundingClientRect().height]);expect(metrics[0]).toBeLessThanOrEqual(metrics[1]+1);expect(Math.min(...metrics.slice(2))).toBeGreaterThanOrEqual(44);
 if(process.env.OWL_DISCUSSION_SHOTS){await expect(d.page.locator("#toast.show")).toHaveCount(0);await expect(d.page.locator("#toast")).toHaveCSS("opacity","0");await mkdir(process.env.OWL_DISCUSSION_SHOTS,{recursive:true});await d.page.screenshot({path:process.env.OWL_DISCUSSION_SHOTS+"/"+browserName+"-"+width+"-"+theme+".png",animations:"disabled"});}}
 await capture(a,390,"light");await capture(b,320,"dark");await capture(a,1280,"light");
 await b.page.locator("html").evaluate(el=>el.style.fontSize="200%");expect(await b.modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);await b.page.locator("html").evaluate(el=>el.style.fontSize="");
 await b.modal.getByRole("button",{name:"Мечта, 1"}).click();await expect(b.modal.getByRole("button",{name:"Мечта, 0"})).toHaveAttribute("aria-pressed","false");
 b.revoke();await b.modal.getByRole("button",{name:"Обновить обсуждение"}).click();await expect(b.modal.getByRole("alert")).toHaveText("Это обсуждение больше недоступно.");await expect(b.modal.locator(".comments li")).toHaveCount(0);
 const x=await device("X",390,"dark");await expect(x.modal.getByRole("alert")).toHaveText("Это обсуждение больше недоступно.");await expect(x.modal.getByLabel("Комментарий",{exact:true})).toHaveCount(0);
 await a.page.keyboard.press("Escape");await expect(a.modal).toHaveCount(0);await expect(a.menu).toBeFocused();
 }finally{for(const c of ctxs)await c.close();await db.close();}
});
test("local SQL discussion: default backend cannot activate discussion by flag alone",async({page})=>{
 test.skip(process.env.OWL_DISCUSSION_TARGET!=="off","Feature active");
 await installSafeAppMocks(page,{simulateSavedCurrentRoom:true,expectedConnected:true});
 const target=await page.evaluate(()=>window.__supabaseMockCalls.find(c=>c.type==="createClient")?.url);
 expect(target).toBe("https://ehfwenpvztiqcvojkzun.supabase.co");
 await page.evaluate(()=>{const s=window.__ourWishlistTestState,row=s.addRemoteWish({text:"Synthetic wish"});s.emitDatabaseChange("INSERT",row);});
 await page.locator("#wishList .wish-more-button").first().click();
 await expect(page.getByRole("button",{name:"Обсудить желание"})).toHaveCount(0);
 expect(await page.evaluate(()=>window.__supabaseMockCalls.some(c=>["wish_discussion_page","open_wish_discussion","save_wish_comment","set_wish_reaction"].includes(c.name)))).toBe(false);
});
test("local SQL discussion: invalid staging config never falls back to production",async({page})=>{
 test.skip(process.env.OWL_DISCUSSION_TARGET!=="bad","Only misconfiguration build");
 await installSafeAppMocks(page,{startupProbe:"backend-config-error"});
 const creation=await page.evaluate(()=>window.__supabaseMockCalls.filter(c=>c.type==="createClient"));
 expect(creation).toEqual([]);
});
}
