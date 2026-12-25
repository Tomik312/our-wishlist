import {chromium,webkit} from 'playwright';
import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const origin='https://ourwishlist-private-staging.vercel.app';
const base=new URL('./src/public/channel-pilot/',import.meta.url);
const assets={html:await fs.readFile(new URL('index.html',base),'utf8'),js:await fs.readFile(new URL('ui.mjs',base),'utf8'),css:await fs.readFile(new URL('./tests/popup-fixture.css',import.meta.url),'utf8')};
for(const [name,engine,opts] of [['Chromium',chromium,{...(process.env.OWL_CHROMIUM_PATH?{executablePath:process.env.OWL_CHROMIUM_PATH}:{}),args:['--no-sandbox']}],['WebKit',webkit,{}]]){
 const browser=await engine.launch(opts);
 try{
 for(const [width,scheme] of [[320,'dark'],[1280,'light']]){
  const context=await browser.newContext({viewport:{width,height:800},colorScheme:scheme,reducedMotion:'reduce'});const page=await context.newPage();let calls=[],outside=0;
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.origin===origin&&p==='/channel-pilot/')return r.fulfill({contentType:'text/html',body:assets.html});
   if(u.origin===origin&&p==='/channel-pilot/ui.mjs')return r.fulfill({contentType:'application/javascript',body:assets.js});
   if(u.origin===origin&&p==='/owner-popup/style.css')return r.fulfill({contentType:'text/css',body:assets.css});
   if(u.origin==='https://oauth.telegram.org'&&p==='/js/telegram-login.js')return r.fulfill({contentType:'application/javascript',body:"window.Telegram={Login:{auth:(opts,callback)=>{window.__opts=opts;callback({id_token:'aaa.bbb.ccc'});},close(){}}};"});
   if(u.origin===origin&&p.startsWith('/api/channel-pilot/')){
    const body=r.request().postDataJSON();calls.push([p,body]);
    if(p.endsWith('/begin'))return r.fulfill({json:{status:'prepared',clientId:123456,challengeId:'12345678-0000-4000-8000-012345678901',nonce:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+175}});
    return r.fulfill({status:body.slot==='subscribed'?200:403,json:body.slot==='subscribed'?{status:'member',canary:'OWL-STAGING-ONLY'}:{status:'not_member'}});
   }
   outside++;return r.abort();
  });
  await page.goto(origin+'/channel-pilot/');
  await page.locator('#subscribed').click();await page.locator('#open').click();
  await page.waitForFunction(()=>document.querySelector('#marker').textContent==='OWL-STAGING-ONLY');
  assert.deepEqual(await page.evaluate(()=>window.__opts.scope),['profile']);
  await page.locator('#unsubscribed').click();await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('[not_member]'));
  assert.equal(await page.locator('#marker').isVisible(),false);assert.equal(calls.length,4);assert.equal(outside,0);assert.ok(calls.every(([,body])=>!('id' in body)&&!('user_id' in body)));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok((await page.locator('#subscribed').boundingBox()).height>=44);
  console.log(name,width,scheme,'member canary + denied other slot, profile only, no external traffic PASS');
  await context.close();
 }
 }finally{await browser.close();}
}
