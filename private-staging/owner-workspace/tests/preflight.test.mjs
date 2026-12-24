import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {buildPreflight,probeAnonymous,routePaths} from '../host/preflight.mjs';

test('preflight artifact exposes only inert static diagnostics, not the owner panel or credentials',async t=>{
 const dir=await buildPreflight();t.after(()=>rm(dir,{recursive:true,force:true}));
 assert.deepEqual((await readdir(dir)).sort(),['public','vercel.json']);
 assert.deepEqual((await readdir(join(dir,'public'))).sort(),['index.html','owner-preflight.css','owner-preflight.mjs','robots.txt']);
 const cfg=JSON.parse(await readFile(join(dir,'vercel.json'),'utf8'));
 assert.equal(cfg.outputDirectory,'public');assert.equal(cfg.framework,null);assert.equal(cfg.buildCommand,'');
 const headers=Object.fromEntries(cfg.headers[0].headers.map(x=>[x.key.toLowerCase(),x.value]));
 assert.equal(cfg.headers[0].source,'/(.*)');assert.match(headers['cache-control'],/private, no-store/);
 assert.equal(headers['referrer-policy'],'no-referrer');assert.equal(headers['x-content-type-options'],'nosniff');
 assert.match(headers['x-robots-tag'],/noindex/);assert.match(headers['content-security-policy'],/connect-src 'none'/);
 assert.match(headers['content-security-policy'],/frame-ancestors 'none'/);
 const body=await Promise.all((await readdir(join(dir,'public'))).map(f=>readFile(join(dir,'public',f),'utf8')));
 assert.ok(body.every(s=>!/supabase\.co|sb_secret_|TELEGRAM_BOT_TOKEN|owner_panel_stage_call|mountPrivateStageOwner|sessionStorage|localStorage|sendData\(|fetch\(/.test(s)));
});

test('anonymous gate diagnostic probes every static path with no credentials or redirects and fails on public content',async()=>{
 const origin='https://owner-preflight-fixture.vercel.app',seen=[];
 const allBlocked=await probeAnonymous(origin,async(url,o)=>{
  seen.push(new URL(url).pathname);assert.equal(o.redirect,'manual');assert.equal(o.credentials,'omit');
  assert.equal(o.method,'GET');assert.ok(!o.headers?.Authorization&&!o.headers?.Cookie);
  return new Response('blocked',{status:401});
 });
 assert.deepEqual(seen,routePaths);assert.ok(allBlocked.every(r=>r.blocked));
 const leaking=await probeAnonymous(origin,async url=>new Response('diagnostic',{status:new URL(url).pathname==='/owner-preflight.mjs'?200:403}));
 assert.equal(leaking.filter(r=>!r.blocked).length,1);assert.equal(leaking.find(r=>!r.blocked).path,'/owner-preflight.mjs');
 for(const [status,location,expected] of [
  [302,'https://vercel.com/sso-api?url=fixture&token=PRIVATE',true],[307,'https://attacker.invalid/login',false],
  [302,'https://vercel.com/unknown',false],[404,null,false],[500,null,false]
 ]){
  const res=await probeAnonymous(origin,async()=>new Response(null,{status,headers:location?{location}:{}}));
  assert.ok(res.every(r=>r.blocked===expected));assert.ok(!JSON.stringify(res).includes('PRIVATE'));
 }
 for(const url of ['https://tomik312.github.io','https://fixture.vercel.app/?secret=x','http://fixture.vercel.app','https://user:pw@fixture.vercel.app','https://fixture.vercel.app/path','https://fixture.vercel.app:8443']){
  await assert.rejects(()=>probeAnonymous(url,()=>{throw Error('must not fetch')}));
 }
});
const {chromium}=createRequire((process.env.OWL_BROWSER_DEPS||process.cwd())+'/package.json')('playwright');
test('real Chromium preflight entry point reports launch presence only; no network or private editor',async t=>{
 const dir=await buildPreflight();t.after(()=>rm(dir,{recursive:true,force:true}));
 const files=Object.fromEntries(await Promise.all((await readdir(join(dir,'public'))).map(async p=>[p,await readFile(join(dir,'public',p),'utf8')])));
 const cfg=JSON.parse(await readFile(join(dir,'vercel.json'),'utf8')),headers=Object.fromEntries(cfg.headers[0].headers.map(x=>[x.key,x.value]));
 const origin='https://owner-preflight-fixture.vercel.app';
 const browser=await chromium.launch({executablePath:process.env.OWL_CHROMIUM_PATH||undefined,headless:true,args:['--disable-dev-shm-usage']});t.after(()=>browser.close());
 for(const launch of ['absent','synthetic','sdk-error'])await t.test(launch,async()=>{
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});try{
   const pg=await ctx.newPage(),unexpected=[],logs=[];
   pg.on('console',m=>logs.push(m.text()));pg.on('pageerror',e=>logs.push(String(e)));
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname.slice(1)||'index.html';
    if(url.origin===origin&&Object.hasOwn(files,p))return r.fulfill({body:files[p],contentType:p.endsWith('.html')?'text/html':p.endsWith('.mjs')?'text/javascript':p.endsWith('.css')?'text/css':'text/plain',headers});
    if(url.href==='https://telegram.org/js/telegram-web-app.js?65')return launch==='sdk-error'?r.abort():r.fulfill({contentType:'text/javascript',body:'window.Telegram={WebApp:{initData:'+ JSON.stringify(launch==='synthetic'?'fixture-private-proof':'')+',ready(){window.readyCalled=true}}}'});
    unexpected.push(url.href);return r.abort();
   });
   await pg.goto(origin);
   await pg.getByText('Панель закрыта.',{exact:true}).waitFor();
   const status=pg.getByRole('status');await status.getByText(launch==='synthetic'?'Данные запуска присутствуют. Подпись не проверялась.':launch==='absent'?'Данные запуска отсутствуют. Откройте через тестового бота.':'Telegram SDK недоступен.',{exact:true}).waitFor();
   assert.ok(!(await pg.locator('body').innerText()).includes('fixture-private-proof'));
   assert.ok(!logs.some(x=>x.includes('fixture-private-proof')));
   assert.equal(await pg.getByRole('button').count(),0);
   assert.deepEqual(await pg.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
   assert.deepEqual(unexpected,[]);
   assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }finally{await ctx.close()}
 });
});
