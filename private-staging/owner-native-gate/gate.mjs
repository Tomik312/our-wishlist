/** Server-only Staging diagnostic. Deliberately no draft action, session creation, enrollment or delivery endpoint. */
import {createHash} from 'node:crypto';
const ORIGIN='https://ourwishlist-private-staging.vercel.app', STAGE='https://sjdypwutolbovmjkmcas.supabase.co', PROJECT='prj_zE4w3PyeooyHupF81bMqxqhCf7Gl';
const PROVIDER='custom:telegram-owner', ISSUER=STAGE+'/auth/v1', PREFIX='/api/owner-native-gate/';
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const actorUuid=s=>uuid(s)&&s[14]==='4'&&/[89ab]/.test(s[19]);
const epoch=s=>Number.isSafeInteger(s)&&s>0;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
function deny(){throw new Error('native gate denied')}
function claimsPart(segment){
 if(typeof segment!=='string'||!segment||!/^[-\w]+$/.test(segment))deny();
 const bytes=Buffer.from(segment,'base64url');if(bytes.toString('base64url')!==segment)deny();
 const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!record(payload))deny();return payload;
}
function bearer(header,c,t){
 if(typeof header!=='string'||header.length>16390||!/^Bearer [-\w]+\.[-\w]+\.[-\w]+$/.test(header))deny();
 const token=header.slice(7),[h,p]=token.split('.');const head=claimsPart(h),claims=claimsPart(p);
 if(!['HS256','ES256','RS256'].includes(head.alg)||(head.typ!==undefined&&head.typ!=='JWT')||
  claims.iss!==ISSUER||claims.aud!=='authenticated'||claims.role!=='authenticated'||claims.is_anonymous!==false||
  claims.sub!==c.candidateUid||!uuid(claims.session_id)||claims.session_id===c.actor||Object.hasOwn(claims,'client_id')||!nativeMethod(claims,t)||
  !validTime(claims,t)||(claims.nbf!==undefined&&(!epoch(claims.nbf)||claims.nbf>t)))deny();
 // These are prefilters, NOT a signature check. Do not trust any claim until exact bearer /auth/v1/user succeeds.
 return {token,claims};
}
function nativeMethod(claims,t){
 // A native OAuth session, not a password/OTP token or delegated OAuth-server client token.
 const amr=claims.amr;
 return Array.isArray(amr)&&amr.length>=1&&amr.length<=4&&amr.filter(x=>x?.method==='oauth').length===1&&
  amr.every(x=>record(x)&&['oauth','totp'].includes(x.method)&&epoch(x.timestamp)&&x.timestamp<=t+5&&x.timestamp>=t-600);
}
function validTime(claims,t){return epoch(t)&&epoch(claims.iat)&&epoch(claims.exp)&&claims.iat>=t-600&&claims.iat<=t+5&&claims.exp>t&&claims.exp>claims.iat&&claims.exp<=claims.iat+3600}
export function nativeGateConfigFromEnv(env={}){
 return {stageOrigin:ORIGIN,stageUrl:STAGE,enabled:env.OWL_NATIVE_GATE_ENABLED==='1',platformProtectionVerified:env.OWL_STAGE_PROTECTION_VERIFIED==='1'&&env.VERCEL_PROJECT_ID===PROJECT,
 candidateUid:env.OWL_PROOF_CANDIDATE_UID,candidateIdentityId:env.OWL_PROOF_CANDIDATE_IDENTITY_ID,audience:env.OWL_PROOF_CLIENT_ID,
 actor:env.OWL_NATIVE_GATE_ACTOR,serviceKey:env.OWL_STAGING_SERVICE_KEY,publishableKey:env.OWL_STAGING_PUBLISHABLE_KEY};
}
function configured(c){
 return c?.stageOrigin===ORIGIN&&c.stageUrl===STAGE&&c.enabled===true&&c.platformProtectionVerified===true&&
 uuid(c.candidateUid)&&uuid(c.candidateIdentityId)&&actorUuid(c.actor)&&c.actor!==c.candidateUid&&c.actor!==c.candidateIdentityId&&
 typeof c.audience==='string'&&/^[1-9][0-9]{0,15}$/.test(c.audience)&&Number.isSafeInteger(Number(c.audience))&&String(Number(c.audience))===c.audience&&
 typeof c.serviceKey==='string'&&/^sb_secret_[a-zA-Z0-9_-]{16,512}$/.test(c.serviceKey)&&
 typeof c.publishableKey==='string'&&/^sb_publishable_[a-zA-Z0-9_-]{16,512}$/.test(c.publishableKey);
}
function reply(status,data){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, max-age=0','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}})}
async function boundedBody(stream,headers,limit){
 const len=headers.get('content-length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>limit))deny();
 if(!stream)deny();const reader=stream.getReader(), chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){void reader.cancel().catch(()=>{});deny()}chunks.push(value)}}finally{reader.releaseLock()}
 return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
}
async function limitedJson(fetchImpl,url,options,limit){
 const response=await fetchImpl(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
 if(!response.ok||response.redirected){if(response.body)void response.body.cancel().catch(()=>{});deny()}
 return JSON.parse(await boundedBody(response.body,response.headers,limit));
}
async function verifiedPins(c,header,now,fetchImpl){
 const t=now(),{token,claims}=bearer(header,c,t);
 // The Supabase Auth server verifies the exact access token over trusted TLS.
 const user=await limitedJson(fetchImpl,ISSUER+'/user',{method:'GET',headers:{accept:'application/json',apikey:c.publishableKey,authorization:'Bearer '+token}},65536);
 if(!record(user)||user.id!==claims.sub||user.role!=='authenticated'||user.aud!=='authenticated'||user.is_anonymous!==false||!Array.isArray(user.identities)||user.identities.length!==1)deny();
 const identity=user.identities[0];
 if(!record(identity)||identity.identity_id!==c.candidateIdentityId||identity.user_id!==c.candidateUid||identity.provider!==PROVIDER||
 typeof identity.id!=='string'||!identity.id.length||Buffer.byteLength(identity.id)>255||/[\u0000-\u0020\u007f]/u.test(identity.id)||!validTime(claims,now())||!nativeMethod(claims,now()))deny();
 // Provider subject is opaque. Never coerce it to a number or use user/app metadata as a role.
 return {p_uid:claims.sub,p_identity_id:identity.identity_id,p_session_id:claims.session_id,p_actor:c.actor,p_digest:hash(identity.id),p_aud:c.audience,p_iat:claims.iat,p_exp:claims.exp};
}
export function createNativeGateHandler(config,{fetchImpl=globalThis.fetch,now=()=>Math.floor(Date.now()/1000)}={}){
 const c=Object.freeze({...config}),ready=configured(c);
 return async function handle(request){
  try{
   const url=new URL(request.url);if(url.origin!==ORIGIN||url.username||url.password||url.search||url.hash||!url.pathname.startsWith(PREFIX))return reply(404,{ok:false});
   const op=url.pathname.slice(PREFIX.length);if(!['observe','probe'].includes(op))return reply(404,{ok:false});
   if(request.method!=='POST')return reply(405,{ok:false});
   const h=request.headers;if(h.get('origin')!==ORIGIN||h.get('sec-fetch-site')!=='same-origin'||h.get('x-owl-request')!=='1'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h.get('content-type')??''))return reply(403,{ok:false});
   if(!ready)return reply(503,{ok:false});
   // No client-provided actor, role, identity, session, admin flag, or action body.
   if(!/^\s*\{\s*\}\s*$/.test(await boundedBody(request.body,h,64)))return reply(403,{ok:false});
   const pins=await verifiedPins(c,h.get('authorization'),now,fetchImpl);
   const accepted=await limitedJson(fetchImpl,STAGE+'/rest/v1/rpc/owner_native_gate_'+op,{method:'POST',headers:{'content-type':'application/json',accept:'application/json',apikey:c.serviceKey},body:JSON.stringify(pins)},512);
   if(accepted!==true||pins.p_exp<=now())return reply(403,{ok:false});
   return reply(200,{ok:true,scope:op==='observe'?'session-evidence-only':'gate-diagnostic-only'});
  }catch{return reply(403,{ok:false})}
 };
}
