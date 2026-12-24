import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
const {chromium,firefox,webkit}=createRequire((process.env.OWL_BROWSER_DEPS||process.cwd())+'/package.json')('playwright');
const engine=({chromium,firefox,webkit})[process.env.OWL_OWNER_ENGINE||'chromium'];
if(!engine)throw Error('Unknown browser engine');
const origin='https://owner-fixture.invalid/';
const id='8617a703-d285-4b76-992c-00a03e735a01', sid='63701954-bebe-47cc-a115-3d04f37e4941';
const shell='<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}</style><link rel="stylesheet" href="/panel.css"><body><main id="panel"></main><script type="module">import {mountOwnerPanel} from "./panel.mjs"; window.closePanel=mountOwnerPanel(document.querySelector("main"),window.requestOwner);</script></body></html>';
const js=await readFile(new URL('../candidate/panel-stage.mjs',import.meta.url),'utf8'),css=await readFile(new URL('../candidate/panel.css',import.meta.url),'utf8');
test('owner workspace: closed gate, drafts, simulation receipt, actual history pages and revocation',async t=>{
 const browser=await engine.launch({executablePath:process.env.OWL_OWNER_EXECUTABLE||(engine===chromium?process.env.OWL_CHROMIUM_PATH:undefined),headless:true,...(engine===chromium?{args:['--disable-dev-shm-usage']}:{})});t.after(()=>browser.close());
 const host=async(width,scheme,handler)=>{
  const ctx=await browser.newContext({viewport:{width,height:820},colorScheme:scheme,serviceWorkers:'block'});const pg=await ctx.newPage();pg.setDefaultTimeout(2500);const network=[],errors=[],calls=[];
  pg.on('pageerror',e=>errors.push(String(e)));await pg.exposeFunction('requestOwner',async req=>{calls.push(req);return handler(req);});
  await ctx.route('**/*',r=>{const url=r.request().url();if(url===origin)return r.fulfill({contentType:'text/html',body:shell});if(url===origin+'panel.mjs')return r.fulfill({contentType:'text/javascript',body:js});if(url===origin+'panel.css')return r.fulfill({contentType:'text/css',body:css});network.push(url);return r.abort()});
  await pg.goto(origin);return {ctx,pg,calls,network,errors};
 };
 await t.test('server denial never shows editor or requests any data',async()=>{const {ctx,pg,calls}=await host(320,'dark',()=>({status:403}));try{await pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.deepEqual(calls.map(x=>x.action),['draft.access']);assert.equal(await pg.getByLabel('Заголовок',{exact:true}).count(),0)}finally{await ctx.close()}});
 await t.test('uncertain save reuses id, clean draft may be replaced locally; mock records are not delivered messages',async()=>{
  let original=null,saveCalls=0;const {ctx,pg,calls}=await host(390,'light',req=>{
   if(req.action==='draft.access')return {status:200,data:{editor:'draft-only'}};
   if(req.action==='draft.save'){saveCalls++;if(!original)original=req.requestId;assert.equal(req.requestId,original);return saveCalls===1?{status:503}:{status:200,data:{draftId:id,version:1}}}
   if(req.action==='draft.resume')return {status:403};
   if(req.action==='simulation.history')return {status:200,data:{delivery:'live',items:[],next:null}};
   throw Error('unexpected');
  });
  const click=n=>pg.getByRole('button',{name:n,exact:true}).click();
  try{await pg.getByLabel('Заголовок',{exact:true}).fill('Прогулка');await pg.getByLabel('Текст объявления',{exact:true}).fill('Решим вдвоём.');await click('Сохранить версию');await click('Уточнить сохранение');await pg.getByText('Сохранена версия 1.',{exact:true}).waitFor();await click('Новый черновик');
   assert.equal(await pg.getByLabel('Заголовок',{exact:true}).inputValue(),'');assert.equal(saveCalls,2);
   await pg.getByRole('tab',{name:'Журнал'}).click();await pg.getByText('Не удалось загрузить журнал.',{exact:true}).waitFor();assert.equal(await pg.locator('.owner-log li').count(),0);
   await pg.getByRole('tab',{name:'Черновик'}).click();await click('Открыть последнюю версию');await pg.getByText('Доступ закрыт.',{exact:true}).waitFor();
   assert.deepEqual(calls.map(x=>x.action),['draft.access','draft.save','draft.save','simulation.history','draft.resume']);
  }finally{await ctx.close()}
 });
 await t.test('stale saved version keeps local edits and allows an explicit separate draft without overwriting',async()=>{
  let writes=[];const {ctx,pg,network,errors}=await host(320,'dark',req=>{
   if(req.action==='draft.access')return {status:200,data:{editor:'draft-only'}};
   if(req.action==='draft.resume')return {status:200,data:{draft:{draftId:id,version:1,title:'Планы',text:'Исходный текст',url:null}}};
   if(req.action==='draft.save'){writes.push(req);return writes.length===1?{status:409}:{status:200,data:{draftId:sid,version:1}}}
   throw Error('unexpected');
  });
  const click=n=>pg.getByRole('button',{name:n,exact:true}).click();
  try{await pg.getByText('Тестовый режим · Отправка отключена',{exact:true}).waitFor();await click('Открыть последнюю версию');await pg.getByLabel('Текст объявления',{exact:true}).fill('Мои несохранённые правки');await click('Сохранить версию');
   await pg.getByText('Версия устарела. Ваш текст сохранён в форме; чужие изменения не затронуты.',{exact:true}).waitFor();
   assert.equal(await pg.getByLabel('Текст объявления',{exact:true}).inputValue(),'Мои несохранённые правки');assert.equal(writes.length,1);
   assert.equal(await pg.getByRole('button',{name:'Сохранить версию',exact:true}).isDisabled(),true);
   await click('Сохранить отдельным черновиком');await pg.getByText('Сохранена версия 1.',{exact:true}).waitFor();assert.equal(writes.length,2);
   assert.equal(writes[0].draftId,id);assert.equal(writes[0].expectedVersion,1);assert.equal(Object.hasOwn(writes[1],'draftId'),false);assert.equal(Object.hasOwn(writes[1],'expectedVersion'),false);assert.equal(writes[1].draft.text,'Мои несохранённые правки');assert.notEqual(writes[0].requestId,writes[1].requestId);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  }finally{await ctx.close()}
 });
 for(const [width,scheme] of [[320,'dark'],[390,'light'],[1280,'dark']])await t.test(width+'px '+scheme,async()=>{
  let rev=0,accepted,late,notify;let stale=false,denied=false;const entered=new Promise(r=>notify=r);
  const {ctx,pg,calls,network,errors}=await host(width,scheme,async req=>{
   if(denied)return {status:403};let data={};
   if(req.action==='draft.access')data={editor:'draft-only'};
   else if(req.action==='draft.resume')data={draft:null};
   else if(req.action==='draft.save'){assert.equal(req.draftId||null,rev?id:null);assert.equal(req.expectedVersion||0,rev);rev++;accepted=req.draft;data={draftId:id,version:rev};}
   else if(req.action==='draft.preview')data={draftId:id,version:rev,delivery:'disabled',plainText:[accepted.title,accepted.text,accepted.url,'Отписаться от новостей: /stop_news'].filter(Boolean).join('\n\n')};
   else if(req.action==='editor.test.prepare')data={draftId:id,version:rev,delivery:'simulation-only',scope:'owner-only',previewId:sid,plainText:'Проверенный текст',optedInCount:4};
   else if(req.action==='editor.test.confirm')data={version:rev,delivery:'simulation-only',scope:'owner-only'};
   else if(req.action==='simulation.history'){
    if(stale){notify();await new Promise(r=>late=r);}
    const next=!req.before, time=1765814400000;data={delivery:'simulation-only',rehearsals:[{version:3,confirmedAt:time}],items:[{campaignId:next?sid:id,version:next?2:1,confirmedAt:time,accepted:3,skipped:1,unknown:0,failed:0,total:4}],next:next?sid:null};
   }else throw Error('Unexpected '+req.action);return {status:200,data};
  });
  const button=n=>pg.getByRole('button',{name:n,exact:true}),choose=n=>pg.getByRole('tab',{name:n,exact:true});try{
   await pg.getByRole('heading',{name:'Панель разработчика'}).waitFor();assert.deepEqual(calls.map(x=>x.action),['draft.access']);
   await pg.getByLabel('Заголовок',{exact:true}).fill('Планы на выходные');await pg.getByLabel('Текст объявления',{exact:true}).fill('Сохраним маршрут для прогулки.');await button('Сохранить версию').click();await pg.getByText('Сохранена версия 1.',{exact:true}).waitFor();
   await button('Проверить предпросмотр').click();await pg.getByText('Предпросмотр подтверждён сервером. Отправки не было.',{exact:true}).waitFor();
   await button('Подготовить репетицию').click();await button('Подтвердить имитацию себе').click();await pg.getByText('Репетиция завершена. В Telegram ничего не отправлено.',{exact:true}).waitFor();
   await choose('Журнал').click();await pg.getByRole('list',{name:'Репетиции на этом устройстве'}).getByText('Версия 3',{exact:true}).waitFor();await pg.getByText('Версия 2',{exact:true}).waitFor();assert.equal(await pg.getByText('Доставлено',{exact:true}).count(),0);await button('Показать ещё').click();await pg.getByRole('tabpanel',{name:'Журнал'}).getByText('Версия 1',{exact:true}).waitFor();assert.equal(await button('Показать ещё').count(),0);
   assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(process.env.OWL_SCREEN_DIR){await mkdir(process.env.OWL_SCREEN_DIR,{recursive:true});await pg.screenshot({path:resolve(process.env.OWL_SCREEN_DIR,'journal-'+width+'-'+scheme+'.png')});}
   await choose('Черновик').click();assert.equal(await pg.getByLabel('Заголовок',{exact:true}).inputValue(),'Планы на выходные');
   if(process.env.OWL_SCREEN_DIR)await pg.screenshot({path:resolve(process.env.OWL_SCREEN_DIR,'draft-'+width+'-'+scheme+'.png')});
   stale=true;await choose('Журнал').click();await entered;await pg.evaluate(()=>window.dispatchEvent(new Event('owl-owner-session-ended')));late();await pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.equal(await pg.locator('#panel').innerText().then(x=>x.includes('Версия 2')),false);
   assert.equal(await pg.getByRole('tab').count(),0);assert.deepEqual(await pg.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  }finally{await ctx.close()}
 });
});
