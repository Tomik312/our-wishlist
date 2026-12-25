const { chromium, webkit } = require(process.env.PW_LIB || 'playwright');
const http=require('node:http'), fs=require('node:fs'),path=require('node:path'), assert=require('node:assert/strict');
const root=__dirname, content=new Map(['index.html','duet-foundations.css','gate.css','fixture.mjs','gate.mjs'].map(x=>['/'+x,fs.readFileSync(path.join(root,x))]));content.set('/',content.get('/index.html'));
const host=http.createServer((req,res)=>{if(!content.has(req.url))return res.writeHead(404).end();res.writeHead(200,{'Content-Type':req.url.endsWith('.mjs')?'application/javascript':req.url.endsWith('.css')?'text/css':'text/html'}).end(content.get(req.url));});
(async()=>{await new Promise(r=>host.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+host.address().port;
for(const engine of (process.env.WEBKIT==='1'?['chromium','webkit']:['chromium'])){
let c=engine==='chromium'?await chromium.launch({executablePath:process.env.CHROMIUM || undefined}):await webkit.launch();
try{for(const [width,height] of [[320,740],[1280,800]])for(const theme of ['light','dark']){
 const ctx=await c.newContext({viewport:{width,height},reducedMotion:'reduce'}),p=await ctx.newPage();const external=[],errors=[];
 await ctx.route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){external.push(r.request().url());return r.abort();}return r.continue();});p.on('pageerror',e=>errors.push(String(e)));
 await p.clock.install();await p.goto(origin);await p.clock.runFor(400);
 const snap=()=>p.evaluate(()=>window.__fixture.snapshot());
 const closed=async(state)=>{
 assert.equal(await p.locator('#gate').getAttribute('data-status'),state);assert.equal(await p.locator('#app').isVisible(),false);assert.equal(await p.locator('#app').textContent(),'');assert.equal(await p.locator('#app').getAttribute('inert'),'');assert.equal((await snap()).cache,null);
 };
 const noOverflow=async()=>{const layout=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,small:[...document.querySelectorAll('a,button,summary,select,input')].filter(e=>e.getClientRects().length&&(e.getBoundingClientRect().height<44||e.getBoundingClientRect().width<44)).length,motion:getComputedStyle(document.querySelector('.status-mark')).animationName}));assert.deepEqual(layout,{overflow:false,small:0,motion:'none'});};
 await closed('not_member');assert.equal((await snap()).reads,0);assert.equal((await snap()).syncStarts,0);
 assert.equal(await p.locator('#open-channel').getAttribute('href'),'https://t.me/dsad865');assert.equal(await p.locator('#open-channel').getAttribute('target'),'_blank');assert.equal(await p.locator('#pending').isVisible(),true);assert.equal((await snap()).joinClicks,0);
 await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.id),'open-channel');await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.id),'retry');await p.keyboard.press('Enter');await closed('checking');await noOverflow();await p.clock.runFor(350);await closed('not_member');
 await p.locator('summary').click();await p.locator('#theme').selectOption(theme);await p.locator('summary').click();
 await p.screenshot({path:path.join(root,'evidence',engine+'-'+width+'-'+theme+'-gate.png')});await noOverflow();
 const setAnswer=async v=>{if(!await p.locator('#status').isVisible())await p.locator('summary').click();await p.locator('#status').selectOption(v);};
 await setAnswer('member');await p.locator('#retry').click();await closed('checking');assert.equal((await snap()).reads,0);
 await p.clock.runFor(600);assert.equal(await p.locator('#invite').inputValue(),'DEMOABC123');assert.match(await p.locator('#app').textContent(),/Демо-желание А: пикник/);assert.equal((await snap()).reads,1);assert.equal((await snap()).syncStarts,1);assert.equal((await snap()).joinClicks,0);await noOverflow();
 // Account change: no flash, no cache, no ongoing old sync; delayed response allowed only for new account.
 await setAnswer('unavailable');await p.locator('#account').selectOption('B');await closed('checking');assert.equal((await snap()).syncStops,1);assert.equal(await p.locator('#pending').isVisible(),false);await p.clock.runFor(350);await closed('unavailable');assert.equal((await snap()).reads,1);
 if(width===320){await p.locator('summary').click();await p.screenshot({path:path.join(root,'evidence',engine+'-'+width+'-'+theme+'-unavailable.png')});}
 await setAnswer('member');await p.locator('#retry').click();await p.clock.runFor(600);assert.equal(await p.locator('#invite').inputValue(),'');assert.match(await p.locator('#app').textContent(),/Демо-желание Б/);assert.doesNotMatch(await p.locator('#app').textContent(),/Демо-желание А/);
 // Expiry removes admitted content & aborts subscription. A disabled verdict still expires.
 await p.clock.runFor(60_000);await closed('expired');
 await setAnswer('disabled');await p.locator('#retry').click();await p.clock.runFor(600);assert.match(await p.locator('#app').textContent(),/отключена серверным ответом/);await p.evaluate(()=>window.__fixture.deny());await closed('not_member');assert.equal((await snap()).joinClicks,0);
 // Late check and late read from previous identity must both be discarded.
 await setAnswer('member');await p.locator('#account').selectOption('A');await p.clock.runFor(100);await setAnswer('unavailable');await p.locator('#account').selectOption('B');await p.clock.runFor(400);await closed('unavailable');
 await setAnswer('member');await p.locator('#account').selectOption('A');await p.clock.runFor(350);assert.equal(await p.locator('#app').isVisible(),true);await setAnswer('unavailable');await p.locator('#account').selectOption('B');await p.clock.runFor(400);await closed('unavailable');
 assert.equal(await p.evaluate(()=>localStorage.length+sessionStorage.length),0);
 await noOverflow();assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(engine,width+'x'+height,theme,': gate / scrub / expiry / denied / disabled / no auto-join / stale read / keypad / reduced motion / no storage / no external requests OK');await ctx.close();
}}finally{await c.close();}
}})().finally(()=>host.close()).catch(e=>{console.error(e);process.exitCode=1;});
