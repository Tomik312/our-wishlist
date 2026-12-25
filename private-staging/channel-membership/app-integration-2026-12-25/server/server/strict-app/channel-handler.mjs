// Canonical, protected strict Staging only. No imports from old pilot, no live
// credentials in source, no service-role app data endpoints or outbound sends.
import {verifyCurrentSupabaseSession,verifyMiniAppLaunch} from './verified-miniapp-session.mjs';
import {createStagingLeaseRefresher} from './lease-refresh.mjs';

const origin='https://ourwishlist-private-staging.vercel.app';
const stageRef='sjdypwutolbovmjkmcas',stage='https://'+stageRef+'.supabase.co';
const project='prj_zE4w3PyeooyHupF81bMqxqhCf7Gl';
const publishable='sb_publishable_n4czaxsHrWAVu33xQ5bYdw_X8KwcwHF'; // non-secret Stage key
const route='/api/strict-app/channel',maxBody=24*1024;
const integer=Number.isSafeInteger;
const positive=x=>integer(x)&&x>0;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,fields)=>record(x)&&Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const number=x=>typeof x==='string'&&/^-?[1-9][0-9]{0,15}$/.test(x)&&integer(Number(x))&&String(Number(x))===x?Number(x):null;
const deny=()=>{throw Error('strict stage denied')};

function jwtPayload(token){
  if(typeof token!=='string'||token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token))deny();
  const encoded=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))));
}
function serviceCredential(value){
  if(typeof value!=='string'||value.length>8192)return false;
  if(/^sb_secret_[A-Za-z0-9_-]{16,}$/.test(value))return true;
  try {const claims=jwtPayload(value);return claims?.ref===stageRef&&claims.role==='service_role'}catch{return false}
}
export function strictAppConfigFromEnv(env){
  return {
    appOrigin:origin,stageUrl:stage,platform:env.VERCEL_PROJECT_ID===project&&env.OWL_STAGE_PROTECTION_VERIFIED==='1',
    botId:env.OWL_PROOF_CLIENT_ID,token:env.OWL_STAGING_TEST_BOT_TOKEN,serviceKey:env.OWL_STAGING_SERVICE_KEY,
    publishableKey:env.OWL_STAGING_PUBLISHABLE_KEY??publishable,
    mode:env.OWL_STRICT_STAGE_MODE??'locked',channelId:number(env.OWL_STRICT_STAGE_CHANNEL_ID),
    generation:number(env.OWL_STRICT_STAGE_GENERATION),freshnessMs:number(env.OWL_STRICT_STAGE_FRESHNESS_MS??'300000')
  };
}
function configured(c){
  return c?.appOrigin===origin&&c.stageUrl===stage&&c.platform===true&&c.publishableKey===publishable&&
    positive(number(c.botId))&&typeof c.token==='string'&&c.token.startsWith(c.botId+':')&&/^[1-9][0-9]{0,15}:[A-Za-z0-9_-]{20,128}$/.test(c.token)&&
    serviceCredential(c.serviceKey)&&
    (c.mode==='locked'||(c.mode==='required'&&integer(c.channelId)&&c.channelId<0&&positive(c.generation)&&positive(c.freshnessMs)&&c.freshnessMs<=300000));
}
async function boundedBody(stream,headers,limit,timeoutMs){
  const length=headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit))deny();
  if(!stream)deny();
  const reader=stream.getReader(),chunks=[];let size=0,timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('body timeout')),timeoutMs);});
  try {
    for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.byteLength;if(size>limit)deny();chunks.push(value)}
  } catch {void reader.cancel().catch(()=>{});deny()}
  finally {clearTimeout(timer);try{reader.releaseLock()}catch{}}
  const out=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength}
  return new TextDecoder('utf-8',{fatal:true}).decode(out);
}
async function requestJson(fetcher,url,options,limit=32768,timeoutMs=4000){
  const controller=new AbortController();let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('request timeout'))},timeoutMs)});
  try {
    const read=async()=>{
      const res=await fetcher(url,{...options,redirect:'error',cache:'no-store',signal:controller.signal});
      if(res?.status!==200||res.redirected){if(typeof res?.body?.cancel==='function')void res.body.cancel().catch(()=>{});deny()}
      return JSON.parse(await boundedBody(res.body,res.headers,limit,timeoutMs));
    };
    return await Promise.race([read(),deadline]);
  } finally {clearTimeout(timer);controller.abort()}
}
function servicePort(c,fetcher){
  const names={bind:'owl_app_gate_bind',reserve:'owl_app_gate_reserve',finish:'owl_app_gate_finish',status:'owl_app_gate_status'};
  return async(operation,args)=>{
    const name=names[operation];if(!Object.hasOwn(names,operation))deny();
    const headers={'content-type':'application/json','accept':'application/json','apikey':c.serviceKey};
    if(!c.serviceKey.startsWith('sb_secret_'))headers.authorization='Bearer '+c.serviceKey;
    return requestJson(fetcher,stage+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args)},4096);
  };
}
function authPort(c,fetcher,accessToken){
  // The actual Auth server verifies the **same exact bearer** on /auth/v1/user.
  // Never trust a locally decoded token before that response, or pass service
  // credentials to the user Auth endpoint. Per-request memo only; no shared auth cache.
  let checked;
  const remoteUser=()=>{
    checked??=requestJson(fetcher,stage+'/auth/v1/user',{method:'GET',headers:{
      apikey:c.publishableKey,authorization:'Bearer '+accessToken,accept:'application/json'
    }});
    return checked;
  };
  return {
    getClaims:async supplied=>{if(supplied!==accessToken)deny();await remoteUser();return {data:{claims:jwtPayload(supplied)}};},
    getUser:async supplied=>{if(supplied!==accessToken)deny();return {data:{user:await remoteUser()}};}
  };
}
function scopeArgs(scope){
  return {p_session_id:scope.sessionId,p_actor_key:scope.actorKey,p_binding_version:scope.bindingVersion,
    p_channel_id:scope.channelId,p_generation:scope.generation,p_freshness_ms:scope.freshnessMs};
}
const unavailable=()=>({status:'unavailable'});
function normalizedStatus(raw,stamp){
  if(exact(raw,['status'])&&['not_member','unavailable'].includes(raw.status))return {status:raw.status};
  if(exact(raw,['status','expiresAtMs'])&&raw.status==='member'&&positive(raw.expiresAtMs)&&raw.expiresAtMs>stamp&&
      raw.expiresAtMs-stamp<=300000)return {status:'member',expiresAtMs:raw.expiresAtMs};
  return unavailable();
}
const responseHeaders={
  'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, max-age=0',
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'
};

export function createStrictAppChannelHandler(config,{fetcher=globalThis.fetch,now=Date.now}={}){
  const c=Object.freeze({...config}),ready=configured(c)&&typeof fetcher==='function',call=ready?servicePort(c,fetcher):null;
  return async request=>{
    const reply=(status,body=unavailable())=>new Response(JSON.stringify({...body,serverTimeMs:now()}),
      {status,headers:responseHeaders});
    if(!ready||c.mode!=='required')return reply(503);
    try {
      const url=new URL(request.url);
      if(url.origin!==origin||url.pathname!==route||url.search||url.hash)return reply(404);
      if(request.method!=='POST')return reply(405);
      const h=request.headers,site=h.get('sec-fetch-site');
      if(h.get('origin')!==origin||(site!==null&&site!=='same-origin')||
          !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h.get('content-type')??''))return reply(403);
      const bearer=h.get('authorization')??'';
      if(bearer.length>16391||!/^Bearer [-\w]+\.[-\w]+\.[-\w]+$/.test(bearer))return reply(401);
      const input=JSON.parse(await boundedBody(request.body,h,maxBody,2000));
      if(!exact(input,['action','initData'])||typeof input.initData!=='string'||!input.initData.length)return reply(400);
      // Closure, not a check-then-service-write. None of the privileged original
      // Edge register/profile/active-room/support/notify actions is implemented.
      if(input.action!=='channel_check'&&input.action!=='channel_status')return reply(403);
      const accessToken=bearer.slice(7), timestamp=Math.floor(now()/1000);
      // Same verifier contract as source-reviewed helper; Supabase Auth HTTP
      // adapter replaces SDK getClaims/getUser only after remote exact-token validation.
      const session=await verifyCurrentSupabaseSession(accessToken,{auth:authPort(c,fetcher,accessToken),issuer:stage+'/auth/v1',now:timestamp});
      const launch=await verifyMiniAppLaunch(input.initData,{botToken:c.token,botId:c.botId,now:timestamp});
      const sessionScope={p_uid:session.uid,p_session_id:session.sid};
      const proofUntilMs=Math.min(session.expiresAt*1000,(launch.authDate+86400)*1000);
      if(!positive(proofUntilMs)||proofUntilMs<=now())return reply(503);
      const current=()=>call('status',{...sessionScope,p_channel_id:c.channelId,
        p_generation:c.generation,p_freshness_ms:c.freshnessMs}).then(x=>normalizedStatus(x,now()));
      const before=await current();
      const binding=await call('bind',{...sessionScope,p_telegram_id:launch.telegramId,
        p_receipt_digest:launch.receiptDigest,p_auth_date:launch.authDate});
      if(!exact(binding,['sessionId','actorKey','bindingVersion','telegramId'])||
          binding.sessionId!==session.sid||binding.telegramId!==launch.telegramId||!positive(binding.bindingVersion)||
          typeof binding.actorKey!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(binding.actorKey))return reply(403);
      if(input.action==='channel_status'){
        const state=await current();
        if(state.status==='member'){
          const expiry=Math.min(state.expiresAtMs,proofUntilMs);
          return reply(200,expiry>now()?{status:'member',expiresAtMs:expiry}:unavailable());
        }
        return reply(200,state);
      }
      // The single lease writer. It runs only after verified launch, current
      // credential and bound SQL response. No raw fields passed from the request.
      let explicitNegative=false;
      const refresh=createStagingLeaseRefresher({ mode:'required',channelId:c.channelId,generation:c.generation,
        freshnessMs:c.freshnessMs,token:c.token }, {
        now,fetcher,
        onVerifiedNegative:()=>{explicitNegative=true;},
        resolveAuthenticatedIdentity:async()=>binding,
        reserve:(scope,timeoutMs)=>proofUntilMs>now()?call('reserve',{...scopeArgs(scope),p_timeout_ms:timeoutMs}):null,
        complete:(scope,ticket,observation)=>{
          const expiry=Math.min(observation.upstreamExpiryMs??Infinity,proofUntilMs);
          // The trusted bound represents both any upstream membership time
          // and current credential/launch bounds. Expired proof cannot write
          // a positive lease; still consume the exact reserved ticket safely.
          const outcome=observation.status==='member'&&expiry<=now()?'unavailable':observation.status;
          return call('finish',{...scopeArgs(scope),p_ticket_id:ticket.id,
            p_started_at_ms:ticket.startedAtMs,p_deadline_at_ms:ticket.deadlineAtMs,p_outcome:outcome,
            p_upstream_expiry_ms:outcome==='member'?expiry:null});
        }
      });
      const observed=await refresh(undefined);
      if(observed.status==='unavailable'){
        // A temporary failure or probe cooldown may retain ONLY the same
        // earlier DB-confirmed lease. Scoped status verifies exact current
        // policy/channel/generation and bound active session on both reads.
        // Never reinterpret an explicit negative or a later/new grant.
        if(!explicitNegative&&before.status==='member'){
          const after=await current();
          if(after.status==='member'&&after.expiresAtMs<=before.expiresAtMs){
            const expiry=Math.min(before.expiresAtMs,after.expiresAtMs,proofUntilMs);
            if(expiry>now())return reply(200,{status:'member',expiresAtMs:expiry});
          }
        }
        return reply(200);
      }
      const state=await current(); // independently reconfirm active binding/current policy after CAS
      if(observed.status==='not_member'&&state.status==='not_member')return reply(200,{status:'not_member'});
      if(observed.status==='member'&&state.status==='member'){
        const expiry=Math.min(observed.expiresAtMs,state.expiresAtMs,proofUntilMs);
        if(expiry>now())return reply(200,{status:'member',expiresAtMs:expiry});
      }
      return reply(200);
    } catch {return reply(503)} // Never emit raw JWT/initData/IDs/token/error details.
  };
}
