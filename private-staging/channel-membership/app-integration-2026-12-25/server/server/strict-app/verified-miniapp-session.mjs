/** Source-only verified Mini App launch and Supabase current-session helpers.
 * Deno/WebCrypto compatible, not wired to live auth/DB/handlers. */
const MAX_LAUNCH_SECONDS=86400, SKEW=30;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const epoch=x=>Number.isSafeInteger(x)&&x>0;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const positiveDecimal=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x)&&epoch(Number(x))&&String(Number(x))===x;
const encoder=new TextEncoder();
const utf8=x=>encoder.encode(x);
const hex=s=>Array.from(s,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
function deny(){throw new Error('proof denied')}
async function hmacKey(key,usage){return crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,[usage])}
async function hmac(key,value){return new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(key,'sign'),utf8(value)))}

// JSON.parse validates syntax; an additional bounded token walk rejects duplicate
// decoded names anywhere and retains the exact top-level ID number spelling.
function numericUser(raw){
 const value=JSON.parse(raw);
 if(!record(value)||!Object.hasOwn(value,'id')||!epoch(value.id))deny();
 const tokens=raw.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]|[^{}\[\]:,"\s]+/g)||[], stack=[];
 let idLexeme;
 for(let i=0;i<tokens.length;i++){
  const t=tokens[i];
  if(t==='{')stack.push(new Set());
  else if(t==='[')stack.push(null);
  else if(t==='}'||t===']')stack.pop();
  else if(t.startsWith('"')&&tokens[i+1]===':'){
   const keys=stack.at(-1), key=JSON.parse(t);
   if(!keys||keys.has(key))deny();keys.add(key);
   if(stack.length===1&&key==='id')idLexeme=tokens[i+2];
  }
  if(stack.length>32)deny();
 }
 if(idLexeme!==String(value.id))deny();
 return value.id;
}
/** Replacement candidate for PR155's existing initData verifier metadata.
 * Does not authorize a session. The trusted caller supplies the pinned app bot
 * ID/token and server timestamp, never client-supplied identity/config. */
export async function verifyMiniAppLaunch(raw,{botToken,botId,now}){
 try{
  if(!positiveDecimal(botId)||typeof botToken!=='string'||!botToken.startsWith(botId+':')||
   !/^[1-9][0-9]{0,15}:[A-Za-z0-9_-]{20,128}$/.test(botToken)||!epoch(now)||
   typeof raw!=='string'||!raw.length||utf8(raw).length>16384)deny();
  const fields=new Map();
  const decode=s=>decodeURIComponent(s.replace(/\+/g,' '));
  for(const entry of raw.split('&')){
   const pos=entry.indexOf('=');if(pos<1)deny();
   const k=decode(entry.slice(0,pos)),v=decode(entry.slice(pos+1));
   if(!/^[a-z][a-z0-9_]{0,63}$/.test(k)||fields.has(k)||/[\u0000-\u001f\u007f]/u.test(v))deny();
   fields.set(k,v);
  }
  const supplied=fields.get('hash'), rawDate=fields.get('auth_date'), user=fields.get('user');
  if(!digest(supplied)||!positiveDecimal(rawDate)||typeof user!=='string')deny();
  const authDate=Number(rawDate);
  if(authDate>now+SKEW||now>=authDate+MAX_LAUNCH_SECONDS)deny();
  const check=[...fields].filter(([k])=>k!=='hash').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('\n');
  const secret=await hmac(utf8('WebAppData'),botToken);
  if(!await crypto.subtle.verify('HMAC',await hmacKey(secret,'verify'),bytes(supplied),utf8(check)))deny();
  const telegramId=numericUser(user);
  // A reordered or differently encoded copy of the same authenticated launch
  // has the same receipt, without retaining its raw hash or profile payload.
  const receiptDigest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8('owl-launch-v1:'+botId+':'+supplied))));
  return {telegramId,authDate,receiptDigest};
 }catch{throw new Error('launch denied')}
}
/** Confirms current PR155 anonymous app identity with official SDK methods.
 * Session liveness (auth.sessions row + user) still MUST be checked atomically
 * by storage, because a previously issued JWT may survive logout until expiry. */
export async function verifyCurrentSupabaseSession(token,{auth,issuer,now}){
 try{
  if(typeof token!=='string'||token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)||!epoch(now)||typeof issuer!=='string')deny();
  const claimsResult=await auth.getClaims(token), c=claimsResult?.data?.claims;
  if(claimsResult?.error||!record(c)||c.iss!==issuer||c.aud!=='authenticated'||c.role!=='authenticated'||c.is_anonymous!==true||
   !uuid(c.sub)||!uuid(c.session_id)||!epoch(c.exp)||c.exp<=now)deny();
  const userResult=await auth.getUser(token), user=userResult?.data?.user;
  if(userResult?.error||user?.id!==c.sub||user.is_anonymous!==true)deny();
  return {uid:c.sub,sid:c.session_id,expiresAt:c.exp};
 }catch{throw new Error('session denied')}
}
