import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makePrivateHostPackage} from '../host/package.mjs';
const require=createRequire((process.env.OWL_BROWSER_DEPS||process.cwd())+'/package.json');
const {chromium,firefox,webkit}=require('playwright');
const engine=({chromium,firefox,webkit})[process.env.OWL_OWNER_ENGINE||'chromium'];
const origin='https://owner-fixture.invalid', stage='https://sjdypwutolbovmjkmcas.supabase.co';
const html='<!doctype html><html lang="ru"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"><body><main id="panel" aria-live="polite">Доступ закрыт.</main><script type=module src="/entry.mjs"></script>';
const entry=`import {mountPrivateStageOwner} from './owner-host.mjs';
window.cleanup=mountPrivateStageOwner(document.querySelector('main'),{stageClient:window.authClient,permittedHostOrigin:window.siteConfig,publishableKey:'sb_publishable_fakeOnly'});
window.hostReady=true;`;
test('private host: real packaged imports, preflight, loss of session and closed source files',async t=>{
 const assets=await makePrivateHostPackage();
 assert.deepEqual([...assets.keys()].sort(),['owner-host.mjs','panel-stage.mjs','panel.css','transport.mjs']);
 const browser=await engine.launch({executablePath:process.env.OWL_OWNER_EXECUTABLE||(engine===chromium?process.env.OWL_CHROMIUM_PATH:undefined),headless:true,...(engine===chromium?{args:['--disable-dev-shm-usage']}:{})});t.after(()=>browser.close());
 async function scene({kind='owner',waitSession=false,wrongHost=false,wrongClient=false,missingTelegram=false,holdEdge=false,width=390}={}){
  const ctx=await browser.newContext({viewport:{width,height:780},serviceWorkers:'block'});const pg=await ctx.newPage();pg.setDefaultTimeout(5000);const api=[],unexpected=[],errors=[];let release,notifyApi;const firstApi=new Promise(r=>notifyApi=r);
  const gate=new Promise(r=>release=r);
  pg.on('pageerror',e=>errors.push(String(e)));
  await pg.addInitScript(({kind,waitSession,wrongHost,wrongClient,missingTelegram,origin,stage})=>{
    const tokens={owner:'fixture-owner',outsider:'fixture-outsider'};
    const sessions={owner:{user:{id:'b83d0f58-f14b-4000-abdf-b93bb2a970e9'},access_token:tokens.owner,expires_at:Math.floor(Date.now()/1000)+300},outsider:{user:{id:'92bfe6d6-2a56-4fc6-941c-79548bb92608'},access_token:tokens.outsider,expires_at:Math.floor(Date.now()/1000)+300}};
    window.siteConfig=wrongHost?'https://other.invalid':origin;
    if(!missingTelegram)window.Telegram={WebApp:{initData:'fixture-'+kind+'-launch'}};
    let current=sessions[kind]||null, cb;window.unsubscribed=0;window.sessionReads=0;window.accountWrites=0;
    let resolve;const first=waitSession?new Promise(r=>resolve=r):Promise.resolve();window.releaseSession=()=>resolve?.();
    window.authClient={supabaseUrl:wrongClient?'https://another-project.supabase.co':stage,auth:{
      onAuthStateChange(f){cb=f;queueMicrotask(()=>cb?.('INITIAL_SESSION',current));return {data:{subscription:{unsubscribe(){cb=null;window.unsubscribed++}}}}},
      async getSession(){window.sessionReads++;const captured=current;await first;return {data:{session:captured},error:null}},
      signInAnonymously(){window.accountWrites++;throw Error('must not provision')},
    }};
    window.changeAuth=(event,next)=>{current=next==='rotated'?{...sessions.owner,access_token:'fixture-owner-next'}:sessions[next]||null;cb?.(event,current)};
  },{kind,waitSession,wrongHost,wrongClient,missingTelegram,origin,stage});
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),path=u.pathname.slice(1);
    if(u.origin===origin&&path==='')return r.fulfill({contentType:'text/html',body:html});
    if(u.origin===origin&&(path==='entry.mjs'||assets.has(path)))return r.fulfill({contentType:path.endsWith('.css')?'text/css':'text/javascript',body:path==='entry.mjs'?entry:assets.get(path)});
    if(u.origin===stage&&path==='functions/v1/ourwishlist-owner-staging'){
      const req=r.request(),body=req.postDataJSON(),headers=req.headers();api.push(body.action);notifyApi();
      if(holdEdge)await gate;
      const owner=headers.authorization==='Bearer fixture-owner'&&body.initData==='fixture-owner-launch';
      try{return await r.fulfill({status:owner?200:403,headers:{'Access-Control-Allow-Origin':origin,'Content-Type':'application/json'},body:JSON.stringify(owner?{editor:'draft-only'}:{error:'Unavailable'})})}catch{return}
    }
    unexpected.push(r.request().url());return r.abort();
  });
  await pg.goto(origin);await pg.waitForFunction(()=>window.hostReady===true);
  return {pg,api,unexpected,errors,release,firstApi,close:async()=>{assert.equal(await pg.evaluate(()=>window.accountWrites),0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);release();await ctx.close()}};
 }
 for(const config of [{wrongHost:true},{wrongClient:true},{missingTelegram:true},{kind:'absent'}])await t.test('no privileged request '+JSON.stringify(config),async()=>{const s=await scene(config);try{await s.pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.deepEqual(s.api,[]);assert.equal(await s.pg.getByLabel('Заголовок',{exact:true}).count(),0)}finally{await s.close()}});
 await t.test('ordinary member gets no editor on narrow device',async()=>{const s=await scene({kind:'outsider',width:320});try{await s.pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.deepEqual(s.api,['draft.access']);assert.equal(await s.pg.getByLabel('Заголовок',{exact:true}).count(),0)}finally{await s.close()}});
 for(const [event,next] of [['SIGNED_OUT','none'],['SIGNED_IN','outsider'],['TOKEN_REFRESHED','rotated']])await t.test('owner editor is cleared immediately on '+event,async()=>{const s=await scene();try{await s.pg.getByLabel('Заголовок',{exact:true}).fill('Локальный черновик');await s.pg.evaluate(([ev,n])=>changeAuth(ev,n),[event,next]);await s.pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.equal(await s.pg.getByLabel('Заголовок',{exact:true}).count(),0);assert.equal(await s.pg.evaluate(()=>window.unsubscribed),1);await s.pg.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));assert.deepEqual(s.api,['draft.access'])}finally{await s.close()}});
 await t.test('sign-out during initial session read cannot reopen',async()=>{const s=await scene({waitSession:true});try{await s.pg.waitForFunction(()=>window.sessionReads>0);await s.pg.evaluate(()=>{changeAuth('SIGNED_OUT','none');releaseSession()});await s.pg.getByText('Доступ закрыт.',{exact:true}).waitFor();assert.deepEqual(s.api,[])}finally{await s.close()}});
 await t.test('late authorization after host teardown cannot remount',{timeout:8000},async()=>{const s=await scene({holdEdge:true});try{await s.firstApi;assert.deepEqual(s.api,['draft.access']);await s.pg.evaluate(()=>window.cleanup());s.release();await s.pg.getByText('Доступ закрыт.',{exact:true}).waitFor();await s.pg.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));assert.equal(await s.pg.getByLabel('Заголовок',{exact:true}).count(),0);assert.deepEqual(s.api,['draft.access'])}finally{await s.close()}});
});
