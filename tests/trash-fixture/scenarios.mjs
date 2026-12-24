import {mkdir} from "node:fs/promises";
import {join} from "node:path";
const ROOM="phone-selected-room",ITEM="00000000-0000-4000-8000-000000000001";
const original={id:ITEM,room_id:ROOM,text:"Ночной пикник у озера",description:"Тёплый плед и термос",url:"https://example.test/night-picnic",priority:3,done:false,category_id:"travel",planned_for:"2027-07-14",estimated_price_kopecks:0,created_at:"2026-01-02T03:04:05.123456Z"};
const project=row=>({text:row.text,description:row.description||null,url:row.url||null,done:row.done,priority:row.priority,category_id:row.category_id??null,planned_for:row.planned_for??null,estimated_price_kopecks:row.estimated_price_kopecks??null});
function fixture(opt={}){
  const active=new Map([[ITEM,{...original}]]),archive=new Map(),restored=new Set(),calls=[],clients=[];
  let drop=!!opt.drop;
  async function notify(eventType,row){await Promise.all(clients.map(p=>p.evaluate(({eventType,row})=>{
    const st=window.__ourWishlistTestState;if(!st)return;
    st.items=st.items.filter(r=>r.id!==row.id);if(eventType!=="DELETE")st.items.push(row);
    st.emitDatabaseChange(eventType,row);
  },{eventType,row})));}
  async function handle(name,args){
    calls.push({name,args});
    if(opt.missing)return {error:{code:"PGRST202"}};
    if(name==="wish_trash_available")return {data:args.p_room===ROOM};
    if(name==="list_wish_trash")return {data:Array.from(archive,([entry_id,r])=>({entry_id,deleted_at:"2026-12-22T13:40:00.654321Z",title:r.text})).reverse()};
    if(name==="move_wish_to_trash"){
      if(opt.moveRevoked)return {error:{code:"42501",message:"Move disabled"}};
      if(restored.has(args.p_entry))return {data:"restored"};
      if(archive.has(args.p_entry))return {data:"moved"};
      const r=active.get(args.p_item);
      if(!r)return {data:"unavailable"};
      const expected=project(r);
      if(Object.keys(expected).some(k=>args.p_expected[k]!==expected[k]))return {data:"conflict"};
      archive.set(args.p_entry,r);active.delete(r.id);await notify("DELETE",r);
      if(drop){drop=false;return {error:{message:"Lost ACK after commit"}};}
      return {data:"moved"};
    }
    const r=archive.get(args.p_entry);
    if(!r)return {data:restored.has(args.p_entry)?"restored":"unavailable"};
    if(active.has(r.id))return {data:"conflict"};
    active.set(r.id,r);archive.delete(args.p_entry);restored.add(args.p_entry);await notify("INSERT",r);return {data:"restored"};
  }
  return {calls,active,archive,clients,notify,handle};
}
export function runTrashScenarios(test,expect,install){
 const row=p=>p.locator('#wishList article[data-wish-id="'+ITEM+'"]');
 const dialog=p=>p.getByRole("dialog");
 const openRow=async(p)=>{await row(p).locator("summary").click();};
 const openArchive=async(p)=>{const tools=p.locator("#wishlistTools");await tools.locator("summary").click();await tools.getByRole("button",{name:"Корзина",exact:true}).click();};
 async function setup(browser,fx,width,theme="dark",disabled=false,legacyDialog=false){
  const ctx=await browser.newContext({baseURL:"http://127.0.0.1:"+(disabled==="recovery"?"4396":disabled?"4395":"4394"),viewport:{width,height:800},colorScheme:theme,hasTouch:width<600,serviceWorkers:"block"});
  await ctx.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
  await ctx.addInitScript(theme=>{localStorage.setItem("our-wishlist-theme-v1",theme);},theme);
  if(legacyDialog)await ctx.addInitScript(()=>{
    for(const method of ["showModal","show","close"]) Object.defineProperty(HTMLDialogElement.prototype,method,{value:undefined,configurable:true});
  });
  const p=await ctx.newPage();await p.exposeFunction("__trashFixtureRpc",fx.handle);
  await install(p,{simulateSavedCurrentRoom:true,expectedConnected:true});fx.clients.push(p);
  await p.evaluate(rows=>{const s=window.__ourWishlistTestState;for(const r of rows){s.items.push(r);s.emitDatabaseChange("INSERT",r);}},Array.from(fx.active.values()));
  return {p,ctx};
 }
 test.describe("wish trash rollout",()=>{
  for(const [width,theme] of [[320,"dark"],[390,"light"],[1280,"light"]]){
   test("confirmed move and restore exact data "+width+" "+theme,async({browser})=>{
    const fx=fixture(),{p,ctx}=await setup(browser,fx,width,theme);
    try{
     expect(fx.calls.length).toBe(0);
     await openRow(p);await p.getByRole("button",{name:"В корзину",exact:true}).click();
     await expect(dialog(p)).toContainText("Оба участника");
     await expect(dialog(p)).toHaveAttribute("data-trash-modal","");expect(fx.active.size).toBe(1);
     await dialog(p).getByRole("button",{name:"Отмена",exact:true}).click();
     await expect(p.locator(".wish-trash-dialog")).not.toHaveAttribute("data-trash-modal","");expect(fx.archive.size).toBe(0);
     await openRow(p);await p.getByRole("button",{name:"В корзину",exact:true}).click();
     await dialog(p).getByRole("button",{name:"Переместить",exact:true}).click();
     await expect(row(p)).toHaveCount(0);await expect(p.getByRole("button",{name:"Отменить",exact:true})).toBeVisible();
     expect(fx.calls.filter(c=>c.name==="list_wish_trash")).toHaveLength(0);
     await openArchive(p);await expect(dialog(p)).toContainText(original.text);
     expect(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
     // A page-wide h2 rule previously made the dark sheet heading nearly invisible.
     const colors=await dialog(p).evaluate(d=>[getComputedStyle(d).color,getComputedStyle(d.querySelector("h2")).color]);
     expect(colors[1]).toBe(colors[0]);
     if(width<600){const dir=process.env.OWL_TRASH_SHOTS||"test-results/trash-captures";await mkdir(dir,{recursive:true});
       await p.screenshot({path:join(dir,"trash-"+width+"-"+theme+".png")});}
     await dialog(p).getByRole("button",{name:"Восстановить: "+original.text}).click();
     await expect(dialog(p)).toContainText("Корзина пуста");await p.keyboard.press("Escape");
     await expect(row(p)).toContainText("0 ₽");expect(fx.active.get(ITEM)).toEqual(original);
     await openRow(p);await row(p).getByRole("button",{name:"Изменить",exact:true}).click();
     const link=row(p).getByLabel("Изменить ссылку желания"), price=row(p).getByLabel("Примерная цена, ₽");
     await expect(link).toHaveValue(original.url);await expect(price).toHaveValue("0");
     await link.press("Tab");await expect(price).toBeFocused();
     await expect(row(p).locator('input[type=date]')).toHaveValue(original.planned_for);
     await expect(row(p).getByLabel("Категория (необязательно)")).toHaveValue(original.category_id);
     expect(await p.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(0);
    }finally{await ctx.close();}
   });
  }
  test("old WebView without native dialogs keeps explicit archive confirmation and exact restore",async({browser})=>{
    const fx=fixture(),{p,ctx}=await setup(browser,fx,320,"dark",false,true);
    const errors=[];p.on("pageerror",error=>errors.push(error.message));
    try{
      await openRow(p);await p.getByRole("button",{name:"В корзину",exact:true}).click();
      const bin=dialog(p);
      await expect(bin).toBeVisible();
      await expect(bin).toHaveAttribute("data-trash-inline","");
      await expect(bin).not.toHaveAttribute("data-trash-modal","");
      await expect(bin).toContainText(original.text);
      const close=bin.getByRole("button",{name:"Закрыть",exact:true});
      await expect(close).toBeFocused();await expect(close).toBeInViewport({ratio:1});
      expect(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
      expect(fx.calls.filter(c=>c.name==="move_wish_to_trash")).toHaveLength(0);
      await p.keyboard.press("Escape");await expect(bin).toBeHidden();
      await expect(row(p).locator("summary")).toBeFocused();
      expect(fx.active.get(ITEM)).toEqual(original);
      await openRow(p);await p.getByRole("button",{name:"В корзину",exact:true}).click();
      await bin.getByRole("button",{name:"Переместить",exact:true}).click();
      await expect(row(p)).toHaveCount(0);expect(fx.archive.size).toBe(1);
      expect(fx.calls.filter(c=>c.name==="move_wish_to_trash")).toHaveLength(1);
      await openArchive(p);await expect(bin.getByRole("button",{name:"Восстановить: "+original.text})).toBeVisible();
      await bin.getByRole("button",{name:"Восстановить: "+original.text}).click();
      await expect(bin).toContainText("Корзина пуста");
      await bin.getByRole("button",{name:"Закрыть",exact:true}).click();
      await expect(bin).toBeHidden();await expect(row(p)).toContainText(original.text);
      expect(fx.archive.size).toBe(0);expect(fx.active.get(ITEM)).toEqual(original);
      expect(await p.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(0);
      expect(errors).toEqual([]);
    } finally {await ctx.close();}
  });
  for (const recovery of ["healthy ID check", "network recovery snapshot"]) {
   test("open trash follows a partner move and restore after missed events via "+recovery,async({browser})=>{
    const fx=fixture(),a=await setup(browser,fx,390),b=await setup(browser,fx,1280);
    const signal=recovery==="healthy ID check"?"focus":"online";
    try{
     await openArchive(a.p);await expect(dialog(a.p)).toContainText("Корзина пуста");
     // The server-side rows keep changing, but this client misses both change messages.
     await a.p.evaluate(()=>{window.__ourWishlistTestState.emitDatabaseChange=()=>{};});
     await openRow(b.p);await b.p.getByRole("button",{name:"В корзину",exact:true}).click();
     await dialog(b.p).getByRole("button",{name:"Переместить",exact:true}).click();
     const undo=b.p.getByRole("button",{name:"Отменить",exact:true});await expect(undo).toBeVisible();
     await a.p.evaluate(type=>window.dispatchEvent(new Event(type)),signal);
     await expect(row(a.p)).toHaveCount(0);
     await expect(dialog(a.p)).toContainText(original.text);
     await undo.click();await expect(row(b.p)).toHaveCount(1);
     await a.p.evaluate(type=>window.dispatchEvent(new Event(type)),signal);
     await expect(row(a.p)).toHaveCount(1);
     await expect(dialog(a.p)).toContainText("Корзина пуста");
    }finally{await a.ctx.close();await b.ctx.close();}
   });
  }
  test("returning focus refreshes an open trash after a partner restores and rearchives the same wish",async({browser})=>{
   const fx=fixture(),oldEntry="00000000-0000-4000-8000-000000000033";
   fx.active.delete(ITEM);fx.archive.set(oldEntry,{...original});
   const a=await setup(browser,fx,390),b=await setup(browser,fx,1280);
   try{
    await openArchive(a.p);await expect(dialog(a.p)).toContainText(original.text);
    // Keep the first device's socket marked healthy while all partner events are missed.
    // Its mock active table correctly remains empty before and after the full cycle.
    fx.clients.splice(fx.clients.indexOf(a.p),1);
    await openArchive(b.p);await dialog(b.p).getByRole("button",{name:"Восстановить: "+original.text}).click();
    await expect(dialog(b.p)).toContainText("Корзина пуста");await b.p.keyboard.press("Escape");
    const renamed={...original,text:"Ночной пикник с друзьями"};fx.active.set(ITEM,renamed);await fx.notify("UPDATE",renamed);
    await expect(row(b.p)).toContainText(renamed.text);await openRow(b.p);
    await b.p.getByRole("button",{name:"В корзину",exact:true}).click();
    await dialog(b.p).getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(row(b.p)).toHaveCount(0);expect(fx.archive.size).toBe(1);expect(fx.archive.has(oldEntry)).toBe(false);
    await a.p.evaluate(()=>window.dispatchEvent(new Event("focus")));
    const restore=dialog(a.p).getByRole("button",{name:"Восстановить: "+renamed.text});
    await expect(restore).toBeVisible();await expect(dialog(a.p)).not.toContainText(original.text);
    // It must be possible to restore the new archive entry, not a stale receipt.
    fx.clients.push(a.p);await restore.click();await expect(row(a.p)).toContainText(renamed.text);
    expect(fx.archive.size).toBe(0);expect(fx.active.get(ITEM)).toEqual(renamed);
    for(const device of [a,b])expect(await device.p.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(0);
   }finally{await a.ctx.close();await b.ctx.close();}
  });
  test("lost ACK, other participant restores before first retry",async({browser})=>{
   const fx=fixture({drop:true}),a=await setup(browser,fx,390),b=await setup(browser,fx,1280);
   try{
    await openRow(a.p);await a.p.getByRole("button",{name:"В корзину",exact:true}).click();
    await dialog(a.p).getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(dialog(a.p).getByRole("alert")).toBeVisible();await expect(row(b.p)).toHaveCount(0);
    await openArchive(b.p);await dialog(b.p).getByRole("button",{name:"Восстановить: "+original.text}).click();
    await expect(row(a.p)).toHaveCount(1);await dialog(a.p).getByRole("button",{name:"Проверить перемещение"}).click();
    await expect(a.p.getByRole("status").filter({hasText:"уже восстановлено"})).toBeVisible();
    const moves=fx.calls.filter(c=>c.name==="move_wish_to_trash");expect(moves).toHaveLength(2);expect(moves[1].args).toEqual(moves[0].args);
    expect(fx.archive.size).toBe(0);expect(fx.active.size).toBe(1);
   }finally{await a.ctx.close();await b.ctx.close();}
  });
  test("partner edit after confirmation opens blocks stale move",async({browser})=>{
   const fx=fixture(),a=await setup(browser,fx,390);
   try{await openRow(a.p);await a.p.getByRole("button",{name:"В корзину",exact:true}).click();
    const edit={...original,estimated_price_kopecks:1999};fx.active.set(ITEM,edit);await fx.notify("UPDATE",edit);
    await dialog(a.p).getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(a.p.getByRole("status").filter({hasText:"изменилось"})).toBeVisible();
    expect(fx.archive.size).toBe(0);expect(fx.active.get(ITEM)).toEqual(edit);
   }finally{await a.ctx.close();}
  });
  test("only a confirmed move fades the original title during reconciliation, without a ghost or delayed removal",async({browser})=>{
   const fx=fixture(),a=await setup(browser,fx,390);
   try{
    await a.p.emulateMedia({reducedMotion:"no-preference"});
    // Delay the read after a silent server change (no Realtime message). In a
    // normal race an earlier Realtime DELETE is already painted and needs no ghost.
    await a.p.evaluate(()=>{
      const state=window.__ourWishlistTestState,emit=state.emitDatabaseChange.bind(state);
      state.emitDatabaseChange=(type,row)=>{if(type!=="DELETE")emit(type,row);};
      window.__leavingTitles=[];
      const original=Element.prototype.setAttribute;
      Element.prototype.setAttribute=function(name,value){
        if(name==="data-duet-leaving")window.__leavingTitles.push(this.closest("article")?.dataset.wishId);
        return original.call(this,name,value);
      };
    });
    await openRow(a.p);await a.p.getByRole("button",{name:"В корзину",exact:true}).click();
    await dialog(a.p).getByRole("button",{name:"Отмена",exact:true}).click();
    expect(await a.p.evaluate(()=>window.__leavingTitles)).toEqual([]);
    await openRow(a.p);await a.p.getByRole("button",{name:"В корзину",exact:true}).click();
    await a.p.evaluate(()=>{window.__ourWishlistTestState.holdWishRead="full";});
    await dialog(a.p).getByRole("button",{name:"Переместить",exact:true}).click();
    const label=row(a.p).locator(".wish-text");
    await expect(label).toHaveAttribute("data-duet-leaving","");
    await expect.poll(()=>a.p.evaluate(()=>Boolean(window.__ourWishlistTestState.releaseWishRead))).toBe(true);
    await expect(label).toHaveCSS("opacity","0.35");
    await expect(a.p.getByRole("button",{name:"Отменить",exact:true})).toBeVisible();
    await a.p.evaluate(()=>window.__ourWishlistTestState.releaseWishRead());
    await expect(row(a.p)).toHaveCount(0);
    await expect(a.p.locator("[data-duet-leaving]")).toHaveCount(0);
    expect(await a.p.evaluate(()=>window.__leavingTitles)).toEqual([ITEM]);
   }finally{await a.ctx.close();}
  });
  test("Undo restores the exact entry without opening the trash",async({browser})=>{
   const fx=fixture(),a=await setup(browser,fx,390);
   try{await openRow(a.p);await a.p.getByRole("button",{name:"В корзину",exact:true}).click();
    await dialog(a.p).getByRole("button",{name:"Переместить",exact:true}).click();
    await a.p.getByRole("button",{name:"Отменить",exact:true}).click();await expect(row(a.p)).toHaveCount(1);
    expect(fx.calls.find(c=>c.name==="restore_trashed_wish").args.p_entry).toBe(fx.calls.find(c=>c.name==="move_wish_to_trash").args.p_entry);
    await expect(a.p.getByRole("button",{name:"Отменить",exact:true})).toHaveCount(0);expect(fx.archive.size).toBe(0);
   }finally{await a.ctx.close();}
  });
  test("old schema never silently substitutes irreversible delete",async({browser})=>{
   const fx=fixture({missing:true}),a=await setup(browser,fx,320);
   try{await openRow(a.p);await expect.poll(()=>fx.calls.length).toBe(1);
    await expect(a.p.getByRole("button",{name:"В корзину",exact:true})).toHaveCount(0);
    await expect(a.p.getByRole("button",{name:"Удалить",exact:true})).toHaveCount(0);
    await a.p.locator("#wishlistTools summary").click();await expect(a.p.getByRole("button",{name:"Корзина",exact:true})).toHaveCount(0);
    expect(fx.calls.map(x=>x.name)).toEqual(["wish_trash_available"]);expect(fx.active.size).toBe(1);
   }finally{await a.ctx.close();}
  });
  test("cached active client after move revocation cannot hard-delete and can still recover older wishes",async({browser})=>{
   const server={moveRevoked:false},fx=fixture(server);
   const archiveEntry="00000000-0000-4000-8000-000000000033";
   const archivedWish={...original,id:"00000000-0000-4000-8000-000000000044",text:"Ранее отложенная прогулка"};
   fx.archive.set(archiveEntry,archivedWish);
   const {p,ctx}=await setup(browser,fx,390);
   try{
    // The enabled bundle and its positive capability check both predate the server change.
    await openRow(p);await p.getByRole("button",{name:"В корзину",exact:true}).click();
    server.moveRevoked=true;
    await dialog(p).getByRole("button",{name:"Переместить",exact:true}).click();
    await expect(dialog(p).getByRole("alert")).toBeVisible();
    await dialog(p).getByRole("button",{name:"Отмена",exact:true}).click();
    await expect(row(p)).toBeVisible();await openRow(p);
    await expect(row(p).getByRole("button",{name:"Удалить",exact:true})).toHaveCount(0);
    await row(p).locator("summary").click();
    await openArchive(p);
    await dialog(p).getByRole("button",{name:"Восстановить: "+archivedWish.text}).click();
    await expect(dialog(p)).toContainText("Корзина пуста");await p.keyboard.press("Escape");
    await expect(row(p)).toBeVisible();
    await expect(p.locator('#wishList article[data-wish-id="'+archivedWish.id+'"]')).toContainText(archivedWish.text);
    expect(fx.calls.filter(c=>c.name==="move_wish_to_trash")).toHaveLength(1);
    expect(fx.calls.filter(c=>c.name==="restore_trashed_wish").map(c=>c.args.p_entry)).toEqual([archiveEntry]);
    expect(fx.active.get(ITEM)).toEqual(original);expect(fx.active.get(archivedWish.id)).toEqual(archivedWish);
    // The separate mocked table client counts even unsuccessful hard DELETE attempts.
    expect(await p.evaluate(()=>window.__ourWishlistTestState.wishWriteCount)).toBe(0);
   }finally{await ctx.close();}
  });
  test("recovery rollback can restore existing archived content but has no move or legacy delete",async({browser})=>{
   const fx=fixture(),entry="00000000-0000-4000-8000-000000000022";
   fx.active.delete(ITEM);fx.archive.set(entry,{...original});
   const a=await setup(browser,fx,390,"light","recovery");
   try{await openArchive(a.p);await dialog(a.p).getByRole("button",{name:"Восстановить: "+original.text}).click();
    await expect(row(a.p)).toHaveCount(1);await a.p.keyboard.press("Escape");await openRow(a.p);
    await expect(a.p.getByRole("button",{name:"В корзину",exact:true})).toHaveCount(0);
    await expect(a.p.getByRole("button",{name:"Удалить",exact:true})).toHaveCount(0);
    expect(fx.calls.some(c=>c.name==="move_wish_to_trash")).toBe(false);expect(fx.active.get(ITEM)).toEqual(original);
   }finally{await a.ctx.close();}
  });
  test("build disabled preserves previous client path and sends no trash RPCs",async({browser})=>{
   const fx=fixture(),a=await setup(browser,fx,390,"light",true);
   try{await openRow(a.p);await expect(a.p.getByRole("button",{name:"Удалить",exact:true})).toBeVisible();
    await expect(a.p.getByRole("button",{name:"В корзину",exact:true})).toHaveCount(0);
    await a.p.evaluate(()=>{window.__ourWishlistTestState.returnEmptyDeleteOnce=true;});
    await a.p.getByRole("button",{name:"Удалить",exact:true}).click();
    await expect(a.p.locator("#toast")).toContainText("Не удалось удалить желание");await expect(row(a.p)).toBeVisible();
    await openRow(a.p);await a.p.getByRole("button",{name:"Удалить",exact:true}).click();
    await expect(row(a.p)).toHaveCount(0);expect(fx.calls).toHaveLength(0);
   }finally{await a.ctx.close();}
  });
 });
}
