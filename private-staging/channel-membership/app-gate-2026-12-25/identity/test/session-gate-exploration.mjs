/** Synthetic-only contract exploration; never import into a real lease writer. */
const FRESH_SECONDS=300, MAX_LAUNCH_SECONDS=86400, SKEW=30, LEASE_SECONDS=300, ATTEMPT_SECONDS=5;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const epoch=x=>Number.isSafeInteger(x)&&x>0;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const denied=()=>({status:'denied'});
/** Non-composable executable contract exploration, NOT a lease writer for integration.
 * Real authorization must use the single reviewed SQL-backed Staging refresher.
 * No implicit network or in-memory storage.
 * store.begin/finish must be transactionally durable CAS operations covering
 * session, replay receipt, immutable identity and entitlement (see CONTRACT.md).
 * checkMembership receives ONLY the verified numeric Telegram ID and pinned
 * channel, and returns subscribed/not_subscribed/unavailable. */
export function createMembershipRefresh({verifySession,verifyLaunch,store,checkMembership,channelId,version,now}){
 if(typeof channelId!=='string'||!/^-[1-9][0-9]{0,15}$/.test(channelId)||!Number.isSafeInteger(Number(channelId))||
  String(Number(channelId))!==channelId||typeof version!=='string'||!/^[-.\w]{1,64}$/.test(version))throw new Error('gate configuration denied');
 return async function refresh({accessToken,initData}={}){
  try{
   const t=now(), started=performance.now(), deadlineAt=t+ATTEMPT_SECONDS;
   if(!epoch(t))return denied();
   const inTime=()=>now()<deadlineAt&&performance.now()-started<ATTEMPT_SECONDS*1000;
   const session=await verifySession(accessToken), proof=await verifyLaunch(initData), verifiedAt=now();
   if(!inTime()||!epoch(verifiedAt)||!record(session)||!uuid(session.uid)||!uuid(session.sid)||!epoch(session.expiresAt)||session.expiresAt<=verifiedAt||
    !record(proof)||!epoch(proof.telegramId)||!epoch(proof.authDate)||!digest(proof.receiptDigest)||
    proof.authDate>verifiedAt+SKEW||proof.authDate+MAX_LAUNCH_SECONDS<=verifiedAt)return denied();
   const scope=Object.freeze({uid:session.uid,sid:session.sid,telegramId:proof.telegramId,channelId,version,
    receiptDigest:proof.receiptDigest,authDate:proof.authDate,freshUntil:proof.authDate+FRESH_SECONDS,
    receiptExpiresAt:proof.authDate+MAX_LAUNCH_SECONDS,requestStartedAt:t,deadlineAt});
   // The account-scoped lease is shared, but receipt and attempt origin are
   // session-scoped. The storage adapter must enforce deadline with DB time.
   const attempt=await store.begin(scope);
   if(!inTime()||attempt?.state!=='ready'||typeof attempt.revision!=='string'||!/^[-\w]{1,128}$/.test(attempt.revision)||
    (attempt.priorExpiry!==null&&(!epoch(attempt.priorExpiry)||attempt.priorExpiry>t+LEASE_SECONDS)))return denied();
   const controller=new AbortController();let timer,outcome,upstreamExpiry;
   try{
    const remaining=Math.max(1,Math.min((deadlineAt-now())*1000,ATTEMPT_SECONDS*1000-(performance.now()-started)));
    const timedOut=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve('unavailable')},remaining)});
    const checked=await Promise.race([checkMembership({telegramId:scope.telegramId,channelId,signal:controller.signal,deadlineAt}),timedOut]);
    outcome=record(checked)?checked.status:checked;
    upstreamExpiry=record(checked)?checked.expiresAt:undefined;
   }catch{outcome='unavailable'}finally{clearTimeout(timer);controller.abort()}
   if(!['subscribed','not_subscribed','unavailable'].includes(outcome))outcome='unavailable';
   const observedAt=now();
   if(!inTime()||!epoch(observedAt)||observedAt<t||observedAt>=scope.receiptExpiresAt||observedAt>=session.expiresAt)return denied();
   let maxExpiry=Math.min(t+LEASE_SECONDS,scope.receiptExpiresAt,session.expiresAt);
   if(outcome==='subscribed'&&upstreamExpiry!==undefined){
    if(!epoch(upstreamExpiry)||upstreamExpiry<=observedAt)outcome='unavailable';
    else maxExpiry=Math.min(maxExpiry,upstreamExpiry);
   }
   const completed=await store.finish({...scope,revision:attempt.revision,outcome,observedAt,maxExpiry});
   const finishedAt=now();if(!inTime()||!epoch(finishedAt)||finishedAt<observedAt)return denied();
   if(outcome==='not_subscribed'&&completed?.state==='not_subscribed')return {status:'not_subscribed'};
   if(outcome==='unavailable'&&completed?.state==='unavailable')return {status:'unavailable'};
   if(outcome==='subscribed'&&completed?.state==='admitted'&&epoch(completed.expiresAt)&&completed.expiresAt>finishedAt&&completed.expiresAt<=maxExpiry)
    return {status:'admitted',degraded:false,expiresAt:completed.expiresAt};
   if(outcome==='unavailable'&&completed?.state==='temporary_allowed'&&epoch(attempt.priorExpiry)&&
    completed.expiresAt===attempt.priorExpiry&&completed.expiresAt>finishedAt&&completed.expiresAt<=scope.receiptExpiresAt&&completed.expiresAt<=session.expiresAt)
    return {status:'admitted',degraded:true,expiresAt:completed.expiresAt};
   return denied();
  }catch{return denied()}
 }
}
