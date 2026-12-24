import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createHmac,randomUUID,randomBytes} from 'node:crypto';
const require=createRequire((process.env.OWL_DB_TEST_DEPS||process.cwd()+'/tests/db')+'/package.json');
const {PGlite}=require('@electric-sql/pglite');
const app=await readFile(new URL('../candidate/index.ts',import.meta.url),'utf8').catch(()=> '');
const sql=await readFile(new URL('../candidate/schema.sql',import.meta.url),'utf8').catch(()=> '');
const stage='https://sjdypwutolbovmjkmcas.supabase.co';
const key=randomBytes(32).toString('hex'),owner=990001,outsider=990002;
const id=randomUUID(),other=randomUUID(),tokens=new Map([[randomUUID(),id],[randomUUID(),other]]),[t1,t2]=tokens.keys();
function signed(tg,age=0){const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)-age),user:JSON.stringify({id:tg})});const inner=createHmac('sha256','WebAppData').update(key).digest();p.set('hash',createHmac('sha256',inner).update([...p].map(([k,v])=>`${k}=${v}`).join('\n')).digest('hex'));return p.toString()}
test('closed owner workspace: genuine baseline auth, transactional revision and simulation RPC',async t=>{
 assert.ok(app.includes('validateTelegramInitData')&&sql.includes('owner_panel_stage_call'),'candidate absent');
 const {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');const root=process.env.OWL_APP_ROOT||process.cwd();
 const db=await PGlite.create({extensions:{pgcrypto}});t.after(()=>db.close());await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create publication supabase_realtime;`);
 await db.exec(await readFile(root+'/supabase_setup.sql','utf8'));const migrations=(await readdir(root+'/supabase/migrations')).filter(f=>f.endsWith('.sql')).sort();for(const f of migrations)await db.exec(await readFile(root+'/supabase/migrations/'+f,'utf8'));
 if(process.env.OWL_PRIOR_STAGE_SQL)await db.exec(await readFile(process.env.OWL_PRIOR_STAGE_SQL,'utf8'));
 t.diagnostic('PGlite: real bootstrap + '+migrations.length+' repository migrations'+(process.env.OWL_PRIOR_STAGE_SQL?' + prior isolated staging candidate':'')+'; no remote connection.');
 await db.query('insert into auth.users(id) values($1),($2)',[id,other]);await db.query('insert into public.wishlist_device_identities(user_id,telegram_id) values ($1,$2),($3,$4)',[id,owner,other,outsider]);await db.exec("set owl.owner_stage_target='isolated-owner-candidate'");await db.exec(sql);
 await db.query('insert into owl_owner_stage.enrollment(actor) values ($1)',[owner]);
 for(const role of ['anon','authenticated']){await db.exec(`set role ${role}`);assert.equal((await db.query("select has_function_privilege(current_user,'public.owner_panel_stage_call(uuid,bigint,jsonb)','execute') ok")).rows[0].ok,false);assert.equal((await db.query("select has_schema_privilege(current_user,'owl_owner_stage','usage') ok")).rows[0].ok,false);await db.exec('reset role')}
 const env={SUPABASE_URL:stage,SUPABASE_SERVICE_ROLE_KEY:'offline-only',TELEGRAM_BOT_TOKEN:key,OWL_OWNER_STAGE_MODE:'private-rehearsal',OWL_OWNER_STAGE_UI_ORIGIN:'https://owner-fixture.invalid',OWL_OWNER_TELEGRAM_ID:String(owner)};
 let handler,rpcCount=0,net=0;
 let admin={auth:{getUser:async token=>({data:{user:tokens.has(token)?{id:tokens.get(token)}:null},error:null})},rpc:async(fn,args)=>{rpcCount++;assert.equal(fn,'owner_panel_stage_call');await db.exec('set role service_role');try{return {data:(await db.query('select public.owner_panel_stage_call($1,$2,$3) r',[args.p_uid,args.p_actor,args.p])).rows[0].r,error:null}}finally{await db.exec('reset role')}}};
 runInNewContext(stripTypeScriptTypes(app.replace(/^import .+;$/gm,'')),{Deno:{serve:f=>handler=f,env:{get:k=>env[k]}},createClient:()=>admin,URLSearchParams,URL,Request,Response,TextEncoder,TextDecoder,crypto:globalThis.crypto,fetch:()=>{net++;throw Error('network prohibited')},console:{error(){},warn(){}}});
 const call=async(body,token=t1,initData=signed(owner))=>{const r=await handler(new Request('https://local.invalid/',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({...body,initData})}));return {status:r.status,...await r.json()}};
 const access={action:'draft.access'};
 assert.equal((await call(access)).editor,'draft-only');assert.equal((await call(access,'bad')).status,401);assert.equal((await call(access,t1,signed(owner,4000))).status,401);assert.equal((await call(access,t2,signed(outsider))).status,403);assert.equal((await call(access,t2,signed(owner))).status,403);
 for (const [k,v] of [['OWL_OWNER_STAGE_UI_ORIGIN',''],['OWL_OWNER_STAGE_UI_ORIGIN','https://tomik312.github.io'],['OWL_OWNER_TELEGRAM_ID',''],['SUPABASE_URL','https://other.invalid'],['OWL_OWNER_STAGE_MODE','off']]) {const old=env[k];env[k]=v;assert.notEqual((await call(access)).status,200);env[k]=old;}
 assert.equal((await call({action:'draft.save',actor:owner})).status,400);
 const save={action:'draft.save',requestId:randomUUID(),draft:{title:'Идеи',text:'Завтрак у воды',url:null}},s=await call(save);assert.equal(s.status,200);assert.equal(s.version,1);assert.deepEqual(await call(save),s);assert.equal((await call({...save,draft:{...save.draft,text:'Другое'}})).status,409);
 assert.equal((await call({action:'draft.resume'})).draft.title,'Идеи');const ref={draftId:s.draftId,version:1};assert.match((await call({action:'draft.preview',...ref})).plainText,/Завтрак у воды/);
 const prep=await call({action:'editor.test.prepare',...ref});assert.equal(prep.scope,'owner-only');assert.equal(prep.delivery,'simulation-only');const confirm={action:'editor.test.confirm',...ref,previewId:prep.previewId,intent:'mock-to-self-only'};assert.equal((await call(confirm)).status,200);assert.equal((await call(confirm)).status,200);
 const ticket=await call({action:'editor.test.prepare',...ref});assert.equal((await call({action:'editor.test.cancel',previewId:ticket.previewId})).cancelled,true);assert.equal((await call({...confirm,previewId:ticket.previewId})).status,409);
 const ticket2=await call({action:'editor.test.prepare',...ref});const v2={...save,draftId:s.draftId,expectedVersion:1,requestId:randomUUID()};assert.equal((await call(v2)).version,2);assert.equal((await call({...confirm,previewId:ticket2.previewId})).status,409);assert.equal((await call({...v2,requestId:randomUUID()})).status,409);assert.equal((await call({action:'draft.preview',...ref})).status,409);
 const journal={action:'simulation.history',limit:10};const history=await call(journal);
 assert.deepEqual(history.items,[]);assert.equal(history.rehearsals.length,1);const receipt=history.rehearsals[0];
 assert.deepEqual(Object.keys(receipt).sort(),['confirmedAt','version']);assert.equal(receipt.version,1);assert.ok(Number.isSafeInteger(receipt.confirmedAt));
 assert.deepEqual((await call(journal)).rehearsals,[receipt]);assert.equal((await call(journal,t2,signed(outsider))).status,403);
 assert.equal((await call({action:'send'})).status,400);
 const expired=await call({action:'editor.test.prepare',draftId:s.draftId,version:2});assert.equal(expired.optedInCount,null);assert.equal(expired.audienceSource,'unconfigured');
 await db.query("update owl_owner_stage.ticket set expires=now()-interval '1 minute' where id=$1",[expired.previewId]);
 assert.equal((await call({action:'editor.test.confirm',draftId:s.draftId,version:2,previewId:expired.previewId,intent:'mock-to-self-only'})).status,409);
 assert.equal((await db.query("select count(*)::int n from owl_owner_stage.ticket where state='confirmed'")).rows[0].n,1);
 await t.test('latest owner UI on 390×844: current draft, honest missing audience, confirmed rehearsal, no dispatch, revocation',async t=>{
  const {chromium}=createRequire((process.env.OWL_BROWSER_DEPS||process.cwd())+'/package.json')('playwright');
  const browser=await chromium.launch({executablePath:process.env.OWL_CHROMIUM_PATH||undefined,headless:true,args:['--disable-dev-shm-usage']});t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});const pg=await ctx.newPage();pg.setDefaultTimeout(5000);
  const {makePrivateHostPackage}=await import('../host/package.mjs'),assets=await makePrivateHostPackage();
  const host='https://owner-fixture.invalid/';const unknown=[],errors=[];pg.on('pageerror',e=>errors.push(String(e)));pg.on('websocket',s=>unknown.push(s.url()));let token=t1,telegram=owner;
  await pg.exposeFunction('testProof',()=>({token,uid:tokens.get(token),initData:signed(telegram)}));
  const entry=`import{mountPrivateStageOwner}from"./owner-host.mjs";const p=await window.testProof();window.Telegram={WebApp:{initData:p.initData}};
   const client={supabaseUrl:"https://sjdypwutolbovmjkmcas.supabase.co",auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{user:{id:p.uid},access_token:p.token,expires_at:Math.floor(Date.now()/1000)+600}},error:null})}};
   mountPrivateStageOwner(document.querySelector('main'),{stageClient:client,permittedHostOrigin:"https://owner-fixture.invalid",publishableKey:"sb_publishable_fixture"});`;
  await ctx.route('**/*',async r=>{
    const url=r.request().url();
    if(url===stage+'/functions/v1/ourwishlist-owner-staging'){
      const req=r.request(),headers={...req.headers(),origin:host.slice(0,-1)};
      const res=await handler(new Request(url,{method:req.method(),headers,...(req.method()==='POST'?{body:req.postData()}: {})}));
      return r.fulfill({status:res.status,body:await res.text(),headers:Object.fromEntries(res.headers)});
    }
    if(url===host)return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"><body><main></main><script type=module src="/entry.mjs"></script>'});
    if(url===host+'entry.mjs')return r.fulfill({contentType:'text/javascript',body:entry});
    if(url.startsWith(host)&&assets.has(url.slice(host.length)))return r.fulfill({contentType:url.endsWith('.css')?'text/css':'text/javascript',body:assets.get(url.slice(host.length))});
    unknown.push(url);return r.abort()
  });
  await pg.goto(host);const btn=n=>pg.getByRole('button',{name:n,exact:true});await btn('Открыть последнюю версию').click();await pg.getByText('Открыта версия 2.',{exact:true}).waitFor();await btn('Проверить предпросмотр').click();await pg.getByText('Предпросмотр подтверждён сервером. Отправки не было.',{exact:true}).waitFor();
  await btn('Подготовить репетицию').click();await pg.getByText('Список подписчиков не подключён. Репетиция ничего не отправит.',{exact:true}).waitFor();
  if(process.env.OWL_SCREEN_PATH)await pg.screenshot({path:process.env.OWL_SCREEN_PATH,fullPage:true});
  await btn('Подтвердить имитацию себе').click();await pg.getByText('Репетиция завершена. В Telegram ничего не отправлено.',{exact:true}).waitFor();await pg.getByRole('tab',{name:'Журнал'}).click();await pg.getByText('Пробных кампаний пока нет.',{exact:true}).waitFor();const log=pg.getByRole('list',{name:'Репетиции на этом устройстве'});await log.getByText('Версия 2',{exact:true}).waitFor();assert.equal(await log.getByRole('listitem').count(),2);if(process.env.OWL_JOURNAL_SCREEN_PATH)await pg.screenshot({path:process.env.OWL_JOURNAL_SCREEN_PATH,fullPage:true});
  token=t2;telegram=outsider;await pg.reload();await pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.equal(await pg.getByRole('tab').count(),0);assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
 });
 // The read window is enforced independently of opportunistic ticket cleanup.
 await db.query("update owl_owner_stage.ticket set confirmed_at=now()-interval '16 minutes' where id=$1",[prep.previewId]);
 assert.ok(!(await call(journal)).rehearsals.some(x=>x.version===1));
 // Use test fixtures with a different device and more rows than the page; no external delivery.
 const received=await call(journal);assert.equal(received.rehearsals.length,1);
 await db.query("insert into owl_owner_stage.ticket(actor,uid,draft_id,version,expires,state,confirmed_at) values ($1,$2,$3,1,now()+interval '1 minute','confirmed',now())",[owner,other,s.draftId]);
 assert.deepEqual((await call(journal)).rehearsals,received.rehearsals);
 for(let i=0;i<11;i++){const ref2={draftId:s.draftId,version:2};const t=await call({action:'editor.test.prepare',...ref2});
   assert.equal((await call({...confirm,...ref2,previewId:t.previewId})).status,200)}
 const page=(await call(journal)).rehearsals;assert.equal(page.length,10);
 assert.ok(page.every((r,i)=>r.version===2&&(!i||r.confirmedAt<=page[i-1].confirmedAt)));
 await db.query('delete from owl_owner_stage.enrollment where actor=$1',[owner]);assert.equal((await call(access)).status,403);assert.equal((await db.query('select count(*)::int n from owl_owner_stage.revision')).rows[0].n,2);assert.equal(net,0);assert.ok(rpcCount>5);
});
