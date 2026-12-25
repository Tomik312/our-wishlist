const {chromium,webkit}=require(process.env.PW_LIB||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const stage='https://ourwishlist-private-staging.vercel.app',dir=path.join(__dirname,'react-preview/dist-strict'),sdkOrigin='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1',telegramOrigin='https://telegram.org/js/telegram-web-app.js';
const stageSupabase='https://sjdypwutolbovmjkmcas.supabase.co';
const makeTelegram=(raw)=>`window.Telegram={WebApp:{initData:${JSON.stringify(raw)},ready(){},expand(){},openTelegramLink(){window.__probe.openedChannel=true}}};`;
const makeSDK=(rooms,denySnapshot)=>`window.__probe={calls:[],auth:[],openedChannel:false};window.supabase={createClient(url,key,opts){window.__probe.auth.push([url,key,opts.auth.storageKey]);window.__probe.authOptions=opts.auth;const session={access_token:'synthetic-jwt-A',user:{id:'synthetic-uid-A'}};window.__probe.session=session;
 const q=(name,data)=>{const query={select(){return this},eq(){return this},maybeSingle(){return this},abortSignal(){return this},order(){return this},then(resolve,reject){window.__probe.calls.push(name);Promise.resolve({data,error:null,status:200}).then(resolve,reject)}};return query};
 return {supabaseUrl:url,from(name){if(name==='wishlist_members')return q(name,${rooms}?[{room_id:'demo-room'}]:[]);if(name==='wishlist_rooms')return q(name,{invite_code:'DEMOCODE'});throw Error('unexpected synthetic from: '+name);},rpc(name,args){if(name==='owl_app_gate_snapshot')return q(name,${denySnapshot}?{status:'denied'}:{status:'allowed',roomId:args.p_room_id,items:[{id:'demo-row',room_id:'demo-room',text:'Синтетическое желание',done:false,priority:2,description:'',created_at:'2026-12-25T00:00:00Z'}]});throw Error('unexpected synthetic rpc: '+name);},
 auth:{getSession:async()=>({data:{session:window.__probe.session}}),signInAnonymously:async()=>({data:{session}}),onAuthStateChange(cb){window.__probe.authCB=cb;return{data:{subscription:{unsubscribe(){}}}}}}};}};`;

const config=`window.__OWL_STRICT_STAGE__=Object.freeze({environment:'staging',supabaseUrl:${JSON.stringify(stageSupabase)},gateEndpoint:'/api/strict-app/channel',publishableKey:'sb_publishable_SYNTHETIC'});`;
const replyScript=(status,now,ttl)=>({status,serverTimeMs:now,expiresAtMs:now+ttl});
(async()=>{
 for(const engine of (process.env.WEBKIT==='1'?['chromium','webkit']:['chromium'])){
 const browser=engine==='chromium'?await chromium.launch({executablePath:process.env.CHROMIUM||undefined}):await webkit.launch();
 try{for(const [width,height] of [[320,740],[1280,800]])for(const theme of ['light','dark']){
 if(process.env.FOCUSED==='1'&&(width!==320||theme!=='dark'))continue;
 const ctx=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'}),p=await ctx.newPage();let current='not_member',raw='user=%7B%22id%22%3A123%7D&hash=synthetic&start_param=invite_DEMOABC123',cfg=config,rooms=false,denySnapshot=false,ttl=30_000;const requested=[],blocked=[],errors=[];
 await ctx.addInitScript(theme=>{localStorage.setItem('our-wishlist-theme-v1',theme);},theme);
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(r.request().url()===telegramOrigin)return r.fulfill({contentType:'text/javascript',body:makeTelegram(raw)});
  if(r.request().url()===sdkOrigin)return r.fulfill({contentType:'text/javascript',body:makeSDK(rooms,denySnapshot)});
  if(u.origin===stage&&u.pathname==='/api/strict-app/channel'){
   requested.push({url:u.href,headers:r.request().headers(),body:r.request().postDataJSON()});
   return r.fulfill({json:replyScript(current,Date.now(),ttl)});
  }
  if(u.origin===stage&&u.pathname==='/strict-app/strict-config.js')return r.fulfill({contentType:'text/javascript',body:cfg});
  if(u.origin===stage&&u.pathname.startsWith('/strict-app/')){
   const rel=u.pathname.slice('/strict-app/'.length)||'index.html',file=path.join(dir,rel);
   if(file.startsWith(dir)&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({body:fs.readFileSync(file),contentType:rel.endsWith('.html')?'text/html':rel.endsWith('.css')?'text/css':'text/javascript'});
  }
  blocked.push(r.request().url());return r.abort();
 });
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(stage+'/strict-app/');await p.locator('.owl-channel-gate[data-status=not_member]').waitFor();
 assert.equal(await p.locator('#appShell').count(),0);assert.equal(await p.evaluate(()=>window.__probe.calls.length),0);assert.equal(await p.locator('.owl-channel-gate a').getAttribute('href'),'https://t.me/dsad865');assert.match(await p.locator('.owl-channel-note').innerText(),/Приглашение сохранено/);
 assert.equal(requested.length,1);assert.deepEqual(requested[0].body,{action:'channel_check',initData:raw});assert.equal(requested[0].headers.authorization,'Bearer synthetic-jwt-A');
 assert.deepEqual(await p.evaluate(()=>window.__probe.auth),[[stageSupabase,'sb_publishable_SYNTHETIC','ourwishlist-strict-stage-auth-v1-123']]);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await p.evaluate(()=>[...document.querySelectorAll('.owl-channel-action')].every(e=>e.getBoundingClientRect().height>=44)),true);
 await p.screenshot({path:path.join(__dirname,'evidence',engine+'-'+width+'-'+theme+'-gate.png')});
 current='unavailable';await p.getByRole('button',{name:'Проверить ещё раз'}).click();await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.locator('#appShell').count(),0);assert.equal(await p.evaluate(()=>window.__probe.calls.length),0);assert.equal(await p.locator('.owl-channel-gate a').count(),0);
 if(width===320)await p.screenshot({path:path.join(__dirname,'evidence',engine+'-'+width+'-'+theme+'-unavailable.png')});
 // Changed launch before allowance must not carry old invitation to new identity.
 current='not_member';await p.evaluate(()=>window.Telegram.WebApp.initData='user=%7B%22id%22%3A123%7D&hash=syntheticB');await p.locator('.owl-channel-gate[data-status=not_member]').waitFor();assert.equal(await p.locator('.owl-channel-note').count(),0);assert.equal(await p.locator('#appShell').count(),0);
 assert.equal(requested.at(-1).body.initData,'user=%7B%22id%22%3A123%7D&hash=syntheticB');
 // A different local account namespace closes, no request using old bearer/namespace.
 const checksBefore=requested.length;await p.evaluate(()=>window.Telegram.WebApp.initData='user=%7B%22id%22%3A456%7D&hash=syntheticC');await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(requested.length,checksBefore);
 // Wrong Stage URL and no launch cannot even initialize SDK or membership check.
 cfg=config.replace(stageSupabase,'https://not-stage.invalid');await p.reload();await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.evaluate(()=>window.__probe.auth.length),0);assert.equal(await p.locator('#appShell').count(),0);
 cfg=config;raw='';await p.reload();await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.locator('#appShell').count(),0);
 if(width===320&&theme==='dark'){
   cfg=config;raw='user=%7B%22id%22%3A123%7D&hash=actual-fixture&start_param=invite_DEMOABC123';current='member';await p.reload();
   await p.locator('#appShell').waitFor({state:'attached'});await p.waitForFunction(()=>window.__probe.calls.includes('wishlist_members'));
   assert.equal(await p.locator('#inviteInput').inputValue(),'DEMOABC123');assert.deepEqual(await p.evaluate(()=>window.__probe.calls),['wishlist_members']);
   await p.evaluate(()=>window.Telegram.WebApp.initData='user=%7B%22id%22%3A456%7D&hash=switched');await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.locator('#appShell').count(),0);
   rooms=true;ttl=4000;await p.reload();await p.getByText('Синтетическое желание',{exact:true}).first().waitFor();assert.ok((await p.evaluate(()=>window.__probe.calls)).includes('owl_app_gate_snapshot'));assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('owl-stage-room-v1')??'{}').inviteCode??null),null);
   await p.screenshot({path:path.join(__dirname,'evidence',engine+'-320-dark-allowed.png')});
   await p.locator('.owl-channel-gate[data-status=expired]').waitFor({timeout:8000});assert.equal(await p.locator('#appShell').count(),0);assert.equal(await p.getByText('Синтетическое желание',{exact:true}).count(),0);
   ttl=30_000;denySnapshot=true;await p.reload();await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.locator('#appShell').count(),0);
   current='disabled';rooms=false;denySnapshot=false;await p.reload();await p.locator('#appShell').waitFor({state:'attached'});await p.waitForFunction(()=>window.__probe.calls.includes('wishlist_members'));assert.equal(await p.locator('#inviteInput').inputValue(),'DEMOABC123');
   await p.evaluate(()=>{window.__probe.session={access_token:'synthetic-jwt-changed',user:{id:'synthetic-uid-changed'}};window.__probe.authCB('TOKEN_REFRESHED',window.__probe.session);});await p.locator('.owl-channel-gate[data-status=unavailable]').waitFor();assert.equal(await p.locator('#appShell').count(),0);
   console.log(engine,'integrated actual controller: member/manual invite/no auto-join, synthetic room snapshot and deny/account/expiry DOM scrub, authoritative disabled and auth change OK');
 }
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log(engine,width+'x'+height,theme,'actual strict route: hidden App, check wire, denial/error, invite context, identity change, bad config/no launch, no external traffic OK');
 await ctx.close();
 }}finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
