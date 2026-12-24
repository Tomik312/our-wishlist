import { createClient } from "npm:@supabase/supabase-js@2.120.1";
// Validator below is identical to app candidate 3ab6555. Never read or configure a support recipient here.
function hex(bytes: Uint8Array) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: Uint8Array, value: string) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(value)));
}

async function validateTelegramInitData(raw: string, botToken: string) {
  const params = new URLSearchParams(raw);
  const receivedHash = params.get("hash");
  const authDateValue = params.get("auth_date");
  const authDate = Number(authDateValue);
  const userRaw = params.get("user");
  if (
    !receivedHash ||
    !/^[0-9a-f]{64}$/i.test(receivedHash) ||
    params.getAll("hash").length !== 1 ||
    params.getAll("auth_date").length !== 1 ||
    params.getAll("user").length !== 1 ||
    !Number.isSafeInteger(authDate) ||
    authDate <= 0 ||
    !userRaw
  ) {
    throw new Error("Telegram init data is incomplete or invalid");
  }
  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 30 || now - authDate > 86400) {
    throw new Error("Telegram init data expired or has an invalid timestamp; reopen the Mini App");
  }

  const checkString = Array.from(params.entries())
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  const calculatedHash = hex(await hmac(secretKey, checkString));
  if (calculatedHash.length !== receivedHash.length) {
    throw new Error("Telegram signature is invalid");
  }
  let mismatch = 0;
  for (let i = 0; i < calculatedHash.length; i++) {
    mismatch |= calculatedHash.charCodeAt(i) ^ receivedHash.charCodeAt(i);
  }
  if (mismatch !== 0) throw new Error("Telegram signature is invalid");
  return JSON.parse(userRaw);
}

const STAGING_ORIGIN='https://sjdypwutolbovmjkmcas.supabase.co';
const actions:Record<string,string[][]> = {
  'draft.access':[[]], 'draft.resume':[[]], 'draft.preview':[['draftId','version']],
  'draft.save':[['requestId','draft'],['requestId','draft','draftId','expectedVersion']],
  'editor.test.prepare':[['draftId','version']], 'editor.test.confirm':[['draftId','version','previewId','intent']],
  'editor.test.cancel':[['previewId']], 'simulation.history':[['limit']]
};
const uuid=(v:unknown)=>typeof v==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
function payloadOk(p:Record<string,unknown>){
  const a=p.action;if(typeof a!=='string'||!Object.hasOwn(actions,a))return false;
  if(!actions[a].some(keys=>Object.keys(p).length===keys.length+1 && keys.every(k=>Object.hasOwn(p,k))))return false;
  for(const k of ['draftId','requestId','previewId'])if(Object.hasOwn(p,k)&&!uuid(p[k]))return false;
  for(const k of ['expectedVersion','version'])if(Object.hasOwn(p,k)&&!(typeof p[k]==='number'&&Number.isSafeInteger(p[k])&&p[k]>0&&p[k]<2147483647))return false;
  if(Object.hasOwn(p,'limit')&&p.limit!==10)return false;
  if(Object.hasOwn(p,'intent')&&p.intent!=='mock-to-self-only')return false;
  if(a==='draft.save'){
    const d=p.draft as Record<string,unknown>|null;
    if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==3||!['title','text','url'].every(k=>Object.hasOwn(d,k))||typeof d.title!=='string'||typeof d.text!=='string')return false;
    if(!d.title.trim()||d.title.length>80||!d.text.trim()||d.text.length>3200||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(d.title+'\n'+d.text))return false;
    if(d.url!==null&&d.url!=='https://tomik312.github.io/our-wishlist/'&&d.url!=='https://t.me/OurWishlist812Bot')return false;
  }
  return true;
}
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('origin'),allowedOrigin=Deno.env.get('OWL_OWNER_STAGE_UI_ORIGIN');
  const headers:Record<string,string>={'content-type':'application/json','cache-control':'no-store','vary':'Origin'};
  const reply=(status:number,data:unknown={error:'Unavailable'})=>new Response(JSON.stringify(data),{status,headers});
  // Private-host configuration is a release prerequisite even for requests without an Origin header.
  if(!allowedOrigin||!/^https:\/\/[a-z0-9.-]+$/.test(allowedOrigin)||allowedOrigin==='https://tomik312.github.io')return reply(503);
  if(origin){if(origin!==allowedOrigin)return reply(403);headers['access-control-allow-origin']=origin;headers['access-control-allow-headers']='authorization,apikey,content-type,x-client-info';headers['access-control-allow-methods']='POST,OPTIONS';}
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});if(req.method!=='POST')return reply(405);
  try{
    const url=Deno.env.get('SUPABASE_URL'),botToken=Deno.env.get('TELEGRAM_BOT_TOKEN'),owner=Deno.env.get('OWL_OWNER_TELEGRAM_ID');
    const serviceKey=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if(url!==STAGING_ORIGIN||Deno.env.get('OWL_OWNER_STAGE_MODE')!=='private-rehearsal'||!serviceKey||!botToken||!owner||!/^[1-9]\d{0,15}$/.test(owner)||!Number.isSafeInteger(Number(owner)))return reply(503);
    const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]; if(!token)return reply(401);
    const reader=req.body?.getReader();if(!reader)return reply(400);let length=0;const chunks:Uint8Array[]=[];
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>16384){await reader.cancel();return reply(413)}chunks.push(value)}
    let body:Record<string,unknown>;
    try{const bytes=new Uint8Array(length);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.byteLength}body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return reply(400)}
    if(!body||typeof body!=='object'||Array.isArray(body))return reply(400);
    const {initData,...p}=body; if(typeof initData!=='string')return reply(401);if(!payloadOk(p))return reply(400);
    const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
    const {data:auth,error}=await admin.auth.getUser(token);if(error||!uuid(auth?.user?.id))return reply(401);
    let tg;try{tg=await validateTelegramInitData(initData,botToken)}catch{return reply(401)}
    const age=Date.now()/1000-Number(new URLSearchParams(initData).get('auth_date'));
    if(age>600||!Number.isSafeInteger(tg?.id)||tg.id<=0)return reply(401);
    if(String(tg.id)!==owner)return reply(403);
    const result=await admin.rpc('owner_panel_stage_call',{p_uid:auth.user.id,p_actor:tg.id,p});
    if(result.error||![200,400,403,409,429].includes(result.data?.status))return reply(503);
    return reply(result.data.status,result.data.status===200?result.data.data:{error:'Request not accepted'});
  }catch{return reply(503)}
});
