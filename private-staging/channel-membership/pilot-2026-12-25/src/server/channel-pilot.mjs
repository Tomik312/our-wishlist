import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {checkTestBotChannel} from './bot-readiness.mjs';
import {createStagingMemberObserver} from './member-observation.mjs';
import {verifyTelegramProfile,profileProofFailureReason} from './verify-profile.mjs';
const origin='https://ourwishlist-private-staging.vercel.app',stage='https://sjdypwutolbovmjkmcas.supabase.co',project='prj_zE4w3PyeooyHupF81bMqxqhCf7Gl';
const cookieName='__Host-owl-channel-pilot',prefix='/api/channel-pilot/', botName='testwishlistbot', channel='@dsad865',generation=1;
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const opaque=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
const uid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const slots=s=>s==='subscribed'||s==='unsubscribed';
const int=s=>Number.isSafeInteger(s);
const epoch=()=>Math.floor(Date.now()/1000);
const channelNumber=s=>typeof s==='string'&&/^-[1-9][0-9]{0,15}$/.test(s)&&int(Number(s))&&String(Number(s))===s?Number(s):null;
const exact=(x,fields)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const safeEqual=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
function strictServiceCredential(s){
 if(typeof s!=='string'||s.length>8192)return false;
 if(/^sb_secret_[a-zA-Z0-9_-]{16,}$/.test(s))return true;
 try{const seg=s.split('.'),p=JSON.parse(Buffer.from(seg[1],'base64url').toString('utf8'));return seg.length===3&&seg.every(v=>/^[\w-]+$/.test(v))&&p.ref==='sjdypwutolbovmjkmcas'&&p.role==='service_role'}catch{return false}
}
export const pilotConfigFromEnv=env=>({appOrigin:origin,stageUrl:stage,platform:env.VERCEL_PROJECT_ID===project&&env.OWL_STAGE_PROTECTION_VERIFIED==='1',token:env.OWL_STAGING_TEST_BOT_TOKEN,clientId:env.OWL_PROOF_CLIENT_ID,serviceKey:env.OWL_STAGING_SERVICE_KEY});
function configured(c){
 return c?.appOrigin===origin&&c.stageUrl===stage&&c.platform===true&&typeof c.token==='string'&&/^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(c.token)&&typeof c.clientId==='string'&&/^[1-9][0-9]{0,15}$/.test(c.clientId)&&String(Number(c.clientId))===c.clientId&&int(Number(c.clientId))&&c.token.split(':')[0]===c.clientId&&strictServiceCredential(c.serviceKey);
}
function reply(status,body,cookie){
 const h={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, max-age=0','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'};
 if(cookie!==undefined)h['set-cookie']=cookieName+'='+cookie+'; Path=/; Max-Age='+(cookie?180:0)+'; Secure; HttpOnly; SameSite=Strict';
 return new Response(JSON.stringify(body),{status,headers:h});
}
const deny=()=>{throw Error('denied')};
function flowCookie(header){
 const found=(header??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
 if(found.length!==1)deny();
 const parts=found[0].slice(cookieName.length+1).split('.');
 if(parts.length!==2||!opaque(parts[0])||channelNumber(parts[1])===null)deny();
 return {binder:parts[0],channelId:channelNumber(parts[1])};
}
async function boundedBody(stream,headers,limit){
 const len=headers.get('content-length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>limit))deny();
 if(!stream)deny();const reader=stream.getReader(), chunks=[];let size=0,timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('body timeout')),2000)});
 try{for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.length;if(size>limit)deny();chunks.push(value)}}
 catch{void reader.cancel().catch(()=>{});deny()}finally{clearTimeout(timer);try{reader.releaseLock()}catch{}}
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
}
function input(raw,op){
 const x=JSON.parse(raw);
 // Never accept additional fields, escape spellings, or duplicate keys.
 const keys=[...raw.matchAll(/"([A-Za-z]+)"\s*:/g)];
 if(raw.includes('\\')||!slots(x?.slot))deny();
 if(op==='begin'){if(!exact(x,['slot'])||keys.length!==1)deny();return x}
 if(!exact(x,['slot','challengeId','nonce','token'])||keys.length!==4||!uid(x.challengeId)||!hex(x.nonce)||typeof x.token!=='string'||x.token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(x.token))deny();
 return x;
}
function servicePort(c,fetcher){
 return async(op,args)=>{
  if(!['begin','consume','claim'].includes(op))deny();
  const headers={'content-type':'application/json','accept':'application/json','apikey':c.serviceKey};
  if(!c.serviceKey.startsWith('sb_secret_'))headers.authorization='Bearer '+c.serviceKey;
  const r=await fetcher(stage+'/rest/v1/rpc/owl_stage_member_'+op,{method:'POST',headers,body:JSON.stringify(args),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.status!==200||r.redirected)deny();return JSON.parse(await boundedBody(r.body,r.headers,2048));
 };
}
export function createPilotHandler(config,{fetcher=globalThis.fetch,now=epoch,readiness=checkTestBotChannel,verify=verifyTelegramProfile,observe=createStagingMemberObserver,rpc,log=detail=>console.info('owl-channel-pilot-v1',JSON.stringify(detail))}={}){
 const c=Object.freeze({...config}),ready=configured(c),call=rpc??(ready?servicePort(c,fetcher):null);
 return async request=>{
  let op,slot;
  const report=(http,status,extra={},cookie)=>{const data={status,...extra};try{log({op:['begin','complete'].includes(op)?op:'invalid',slot:slots(slot)?slot:undefined,status,...(status==='identity_denied'&&extra.reason?{reason:extra.reason}:{})})}catch{}return reply(http,data,cookie)};
  try{
   const u=new URL(request.url);if(u.origin!==origin||u.search||u.hash||!u.pathname.startsWith(prefix))return report(404,'request_host');
   op=u.pathname.slice(prefix.length);if(!['begin','complete'].includes(op))return report(404,'request_host');
   if(request.method!=='POST')return report(405,'request_method');
   const h=request.headers;if(h.get('origin')!==origin||h.get('sec-fetch-site')!=='same-origin'||h.get('x-owl-request')!=='1'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h.get('content-type')??''))return report(403,'request_origin');
   if(!ready)return report(503,'not_configured');
   const p=input(await boundedBody(request.body,h,18000),op);slot=p.slot;
   if(op==='begin'){
     const observed=await readiness({token:c.token,expectedBot:botName,channel},fetcher);
     if(observed?.status!=='ready'||!int(observed.channelId)||observed.channelId>=0)return report(503,'bot_unavailable');
     const binder=randomBytes(32).toString('base64url'),nonce=randomBytes(32).toString('hex'),start=now();
     const t=await call('begin',{p_slot:slot,p_channel:observed.channelId,p_gen:generation,p_binder_sha256:sha(binder),p_nonce_sha256:sha(nonce)});
     if(!uid(t))return report(409,'pilot_unavailable');
     return report(200,'prepared',{clientId:Number(c.clientId),challengeId:t,nonce,expiresAt:start+175},binder+'.'+observed.channelId);
   }
   const flow=flowCookie(h.get('cookie'));
   const pins={p_slot:slot,p_channel:flow.channelId,p_gen:generation,p_ticket:p.challengeId};
   const a=await call('consume',{...pins,p_binder_sha256:sha(flow.binder)});
   if(!exact(a,['nonceHash','issuedAt','expiresAt','channel'])||!safeEqual(a.nonceHash,sha(p.nonce))||a.channel!==String(flow.channelId)||!int(a.issuedAt)||!int(a.expiresAt)||(a.expiresAt<=a.issuedAt||a.expiresAt-a.issuedAt>180)||a.issuedAt>now()+5||now()>=a.expiresAt)return report(403,'challenge_denied',{},'');
   let v;
   try{v=await verify(p.token,c.clientId,{nonce:p.nonce,issuedAt:a.issuedAt,expiresAt:a.expiresAt},{fetchImpl:fetcher,now})}catch(error){return report(403,'identity_denied',{reason:profileProofFailureReason(error)},'')}
   if(!int(v?.telegramUserId)||v.telegramUserId<=0||!int(v.expiresAt)||now()>=Math.min(v.expiresAt,a.expiresAt))return report(403,'identity_denied',{reason:'proof_metadata'},'');
   // Cross-slot exclusion and one-time claim must succeed before Telegram sees a user ID.
   const pilotKey=createHmac('sha256',c.token).update('owl-staging-member-pilot-key-v1').digest();
   const tag=createHmac('sha256',pilotKey).update(String(v.telegramUserId)).digest('hex');
   if(await call('claim',{...pins,p_subject_tag:tag})!==true)return report(403,'slot_denied',{},'');
   const bot=await readiness({token:c.token,expectedBot:botName,channel},fetcher);
   if(bot?.status!=='ready'||bot.channelId!==flow.channelId)return report(503,'bot_unavailable',{},'');
   const m=await observe({token:c.token,channelId:flow.channelId},fetcher)(v.telegramUserId);
   if(now()>=Math.min(v.expiresAt,a.expiresAt)||(m?.upstreamExpiryMs!==undefined&&Date.now()>=m.upstreamExpiryMs))return report(503,'membership_unavailable',{},'');
   if(m?.status==='member')return report(200,'member',{canary:'OWL-STAGING-ONLY'},'');
   if(m?.status==='not_member')return report(403,'not_member',{},'');
   return report(503,'membership_unavailable',{},'');
  }catch{return report(403,'denied',{},'')}
 };
}
