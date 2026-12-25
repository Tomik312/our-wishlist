/** Server-only profile proof. Caller must bind and atomically consume a server-created
 * challenge for a consenting Staging tester before invoking this function.
 * Does not authorize a user, confer owner rights, or return profile attributes. */
import {createHash,createPublicKey,verify,constants} from 'node:crypto';

const ISSUER='https://oauth.telegram.org';
const JWKS=ISSUER+'/.well-known/jwks.json';
const MAX_TOKEN=16384, MAX_JWKS=65536, MAX_CHALLENGE=180, SKEW=5;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x,k)=>Object.hasOwn(x,k);
const epoch=x=>Number.isSafeInteger(x)&&x>0;
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
function deny(){throw new Error('profile proof denied')}
// Only locally produced, fixed enum reasons can be used in Staging diagnostics.
// Keep details non-enumerable and never attach upstream errors or raw claims.
const failureReasons=new WeakMap();
const reasonEnum=new Set(['internal_error','challenge','token_format','header','jwks_transport','jwks_key','signature','issuer','audience','nonce','time','subject','id_missing','id_type','id_invalid']);
function classifiedDeny(phase){
 const reason=reasonEnum.has(phase)?phase:'internal_error', error=new Error('profile proof denied');
 Object.defineProperty(error,'reason',{value:reason});failureReasons.set(error,reason);throw error;
}
/** For internal diagnostic counters/logs only. Do not return diagnostic details to untrusted clients. */
export function profileProofFailureReason(error){return failureReasons.get(error)??'internal_error'}

function decoded(s){
 if(typeof s!=='string'||!/^[-\w]+$/.test(s))deny();
 const b=Buffer.from(s,'base64url');
 if(b.toString('base64url')!==s)deny();
 return b;
}
const utf8=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);

// JSON.parse alone silently accepts duplicate members. Validate the complete JSON
// grammar with it first, then walk the bounded source (including nested objects)
// to detect duplicate decoded keys and preserve exact top-level number spellings.
function strictJSON(raw){
 const value=JSON.parse(raw), lexemes=new Map();
 if(!object(value))deny();
 let i=0;
 const ws=()=>{while(i<raw.length&&' \t\r\n'.includes(raw[i]))i++};
 function take(c){ws();if(raw[i++]!==c)deny()}
 function string(){
  const start=i++;
  while(i<raw.length){
   const c=raw[i++];
   if(c==='"')return JSON.parse(raw.slice(start,i));
   if(c==='\\')i++;
  }
  deny();
 }
 function scan(depth){
  if(depth>32)deny();ws();const c=raw[i];
  if(c==='{'){
   i++;ws();const keys=new Set();
   if(raw[i]==='}'){i++;return}
   for(;;){
    if(raw[i]!=='"')deny();
    const key=string();if(keys.has(key))deny();keys.add(key);
    take(':');ws();const start=i;scan(depth+1);
    if(depth===0)lexemes.set(key,raw.slice(start,i));
    ws();if(raw[i]==='}'){i++;return}take(',');ws();
   }
  }
  if(c==='['){
   i++;ws();if(raw[i]===']'){i++;return}
   for(;;){scan(depth+1);ws();if(raw[i]===']'){i++;return}take(',')}
  }
  if(c==='"'){string();return}
  while(i<raw.length&&!(' \t\r\n,]}'.includes(raw[i])))i++;
 }
 scan(0);ws();if(i!==raw.length)deny();
 return {value,lexemes};
}
function signedJSON(s){return strictJSON(utf8(decoded(s)))}

async function jwksBytes(fetchImpl){
 const res=await fetchImpl(JWKS,{method:'GET',headers:{accept:'application/json'},redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(5000)});
 const len=res.headers.get('content-length');
 if(!res.ok||res.redirected||!res.body||(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX_JWKS))){
  if(res.body)void res.body.cancel().catch(()=>{});
  deny();
 }
 const reader=res.body.getReader(), chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
   if(size>MAX_JWKS){void reader.cancel().catch(()=>{});deny()}chunks.push(value);
  }
 }finally{reader.releaseLock()}
 return Buffer.concat(chunks,size);
}

function checkChallenge(challenge,t){
 if(!object(challenge)||!epoch(t)||typeof challenge.nonce!=='string'||!(/^[a-f0-9]{64}$/.test(challenge.nonce))||
  !epoch(challenge.issuedAt)||!epoch(challenge.expiresAt)||challenge.issuedAt>t+SKEW||
  challenge.expiresAt<=t||challenge.expiresAt<=challenge.issuedAt||challenge.expiresAt-challenge.issuedAt>MAX_CHALLENGE)deny();
}
function publicKey(keys,kid){
 const matches=keys.filter(k=>object(k)&&k.kid===kid);
 if(matches.length!==1)deny();const k=matches[0];
 if(k.kty!=='RSA'||k.alg!=='RS256'||['d','p','q','dp','dq','qi','oth'].some(f=>own(k,f))||
  (own(k,'use')&&k.use!=='sig')||(own(k,'key_ops')&&(!Array.isArray(k.key_ops)||k.key_ops.length!==1||k.key_ops[0]!=='verify'))||
  typeof k.n!=='string'||k.n.length>1400||typeof k.e!=='string'||k.e.length>10)deny();
 const n=decoded(k.n),e=decoded(k.e);
 if(n.length<256||n.length>1024||n[0]===0||!e.length||e[0]===0||!(e[e.length-1]&1))deny();
 const key=createPublicKey({key:{kty:'RSA',n:k.n,e:k.e},format:'jwk'});
 const bits=key.asymmetricKeyDetails?.modulusLength, exponent=key.asymmetricKeyDetails?.publicExponent;
 if(!bits||bits<2048||bits>8192||typeof exponent!=='bigint'||exponent<3n)deny();
 return {key,bits};
}

/** clientId is the server-pinned decimal string for the Staging bot.
 * challenge is the consumed server-side {nonce,issuedAt,expiresAt}, epoch seconds.
 * Return only the validated numeric Telegram Bot API ID and proof metadata.
 * Errors are deliberately generic; do not log the token, claims, or result ID. */
export async function verifyTelegramProfile(token, clientId, challenge, {fetchImpl=globalThis.fetch,now=()=>Math.floor(Date.now()/1000)}={}){
 let phase='internal_error';
 try{
  if(typeof clientId!=='string'||!(/^[1-9][0-9]{0,15}$/.test(clientId))||!epoch(Number(clientId))||String(Number(clientId))!==clientId)deny();
  phase='challenge';challenge=Object.freeze({...challenge});checkChallenge(challenge,now());
  phase='token_format';
  if(typeof token!=='string'||token.length>MAX_TOKEN||!(/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)))deny();
  const [a,b,s]=token.split('.'),payload=decoded(b),sig=decoded(s);
  phase='header';const h=signedJSON(a).value;
  if(h.alg!=='RS256'||typeof h.kid!=='string'||!(/^[-.\w]{1,128}$/.test(h.kid))||
   (own(h,'typ')&&h.typ!=='JWT')||Object.keys(h).some(k=>!['alg','kid','typ'].includes(k)))deny();
  phase='jwks_transport';const keyBytes=await jwksBytes(fetchImpl);
  phase='jwks_key';const set=strictJSON(utf8(keyBytes)).value;
  if(!Array.isArray(set.keys)||set.keys.length>32)deny();
  const {key,bits}=publicKey(set.keys,h.kid);
  phase='signature';
  if(sig.length!==Math.ceil(bits/8)||!verify('RSA-SHA256',Buffer.from(a+'.'+b,'ascii'),{key,padding:constants.RSA_PKCS1_PADDING},sig))deny();
  // Never classify claims from an unsigned or unverified payload.
  phase='token_format';const {value:p,lexemes}=strictJSON(utf8(payload));
  phase='issuer';if(p.iss!==ISSUER)deny();
  phase='audience';if(p.aud!==clientId||(own(p,'azp')&&p.azp!==clientId))deny();
  phase='nonce';if(p.nonce!==challenge.nonce)deny();
  phase='time';const t=now();checkChallenge(challenge,t);
  if(!epoch(p.iat)||!epoch(p.exp)||lexemes.get('iat')!==String(p.iat)||lexemes.get('exp')!==String(p.exp)||
   p.exp<=t||p.exp<=p.iat||p.iat<challenge.issuedAt-SKEW||p.iat>t+SKEW||
   (own(p,'nbf')&&(!epoch(p.nbf)||lexemes.get('nbf')!==String(p.nbf)||p.nbf>t)))deny();
  phase='subject';
  if(typeof p.sub!=='string'||!p.sub.length||Buffer.byteLength(p.sub)>255||Buffer.from(p.sub,'utf8').toString('utf8')!==p.sub||/[\u0000-\u0020\u007f]/u.test(p.sub))deny();
  phase='id_missing';if(!own(p,'id'))deny();
  phase='id_type';if(typeof p.id!=='number'&&typeof p.id!=='string')deny();
  phase='id_invalid';
  let telegramUserId=p.id;
  // Telegram may serialize its explicitly signed profile.id as a decimal
  // string. Normalize only the exact ASCII wire spelling, never the subject.
  if(typeof p.id==='string'){
   if(!/^[1-9][0-9]{0,15}$/.test(p.id)||lexemes.get('id')!==JSON.stringify(p.id))deny();
   telegramUserId=Number(p.id);
   if(!epoch(telegramUserId)||String(telegramUserId)!==p.id)deny();
  }else if(!epoch(telegramUserId)||lexemes.get('id')!==String(telegramUserId))deny();
  phase='internal_error';
  return {telegramUserId,subjectDigest:hash(p.sub),expiresAt:Math.min(p.exp,challenge.expiresAt)};
 }catch{classifiedDeny(phase)}
}
