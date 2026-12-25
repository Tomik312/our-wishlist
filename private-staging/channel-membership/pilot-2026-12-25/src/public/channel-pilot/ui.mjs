const canonical='https://ourwishlist-private-staging.vercel.app',sdkUrl='https://oauth.telegram.org/js/telegram-login.js?6';
const $=id=>document.getElementById(id);
const ordinary=()=>location.origin===canonical&&window.top===window.self&&!window.TelegramWebviewProxy&&!window.TelegramWebviewProxyProto;
const buttons=['subscribed','unsubscribed','open','cancel'];
const proofReasons=new Set(['challenge','config','token_format','header','jwks_transport','jwks_key','signature','issuer','audience','nonce','time','subject','id_missing','id_type','id_invalid','internal_error','proof_metadata']);
let phase='idle',current=null,seq=0,sdkPromise=null,clock=0;
const safeMessages={
 not_configured:'Серверный стенд не настроен.',bot_unavailable:'Не удалось подтвердить права тестового бота.',
 pilot_unavailable:'Пилот недоступен или предыдущая попытка ещё действует.',
 request_host:'Открой основной адрес Staging.',request_method:'Неверный метод запроса.',request_origin:'Браузер заблокировал проверку.',
 challenge_denied:'Одноразовая попытка истекла или уже использована.',identity_denied:'Не удалось подтвердить подписанный Telegram ID.',
 slot_denied:'Этот аккаунт уже используется в другом тестовом сценарии или слот занят.',
 membership_unavailable:'Telegram не подтвердил состояние подписки. Доступ не выдан.',denied:'Проверка отклонена.'
};
function paint(next,text,show=[],marker=''){
 phase=next;$('status').textContent=text;$('marker').hidden=!marker;$('marker').textContent=marker;
 for(const id of buttons)$(id).hidden=!show.includes(id);
}
function idle(text){clearTimeout(clock);current=null;paint('idle',text,['subscribed','unsubscribed']);}
function loadSDK(){
 if(sdkPromise)return sdkPromise;
 sdkPromise=new Promise((yes,no)=>{const s=document.createElement('script');const stop=()=>{clearTimeout(timer);s.remove();sdkPromise=null;no(Error('sdk'))};const timer=setTimeout(stop,12000);
 s.src=sdkUrl;s.referrerPolicy='no-referrer';s.async=true;
 s.onload=()=>{clearTimeout(timer);if(typeof window.Telegram?.Login?.auth==='function')yes();else stop();};
 s.onerror=stop;document.head.appendChild(s);});return sdkPromise;
}
async function post(name,body){
 if(!ordinary()||!['begin','complete'].includes(name))throw Error('origin');
 const r=await fetch('/api/channel-pilot/'+name,{method:'POST',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'origin',headers:{'Content-Type':'application/json','X-OWL-Request':'1',Accept:'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
 if(!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')??''))throw Error('not JSON');
 const raw=await r.text();if(raw.length>1024)throw Error('size');return JSON.parse(raw);
}
const expired=()=>{++seq;try{Telegram.Login.close?.()}catch{}idle('Попытка истекла. Подготовьте новую проверку.');};
async function prepare(slot){
 if(phase!=='idle'||!ordinary())return;
 const mark=++seq;paint('preparing','Готовлю проверку…',['cancel']);
 try{
  await loadSDK();if(seq!==mark)return;
  const p=await post('begin',{slot});if(seq!==mark)return;
  if(p.status!=='prepared'){idle(safeMessages[p.status]??'Не удалось подготовить проверку.');return;}
  if(!Number.isSafeInteger(p.clientId)||p.clientId<=0||typeof p.challengeId!=='string'||!/^[-a-f0-9]{36}$/i.test(p.challengeId)||typeof p.nonce!=='string'||!(/^[a-f0-9]{64}$/.test(p.nonce))||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=Math.floor(Date.now()/1000))throw Error();
  current={slot,...p};paint('armed','Нажми «Открыть Telegram», выбери нужный аккаунт и подтверди передачу базового профиля.',['open','cancel']);
  clock=setTimeout(expired,Math.max(1,p.expiresAt*1000-Date.now()));
 }catch{if(seq===mark)idle('Не удалось подготовить проверку; попробуйте позже.');}
}
function open(){
 if(phase!=='armed'||!current||!ordinary())return;
 const mark=seq,p=current;paint('popup','Подтверди выбранный тестовый аккаунт в Telegram.',['cancel']);
 try{Telegram.Login.auth({client_id:p.clientId,scope:['profile'],nonce:p.nonce,lang:'ru'},result=>{
  if(seq!==mark||phase!=='popup')return;
  const token=result?.id_token;
  if(typeof token!=='string'||token.length>16384||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(token)){idle('Telegram-вход не завершён. Попробуйте позже.');return;}
  paint('verifying','Проверяю подпись и подписку на сервере…',['cancel']);void complete(mark,p,token);
 });}catch{idle('Не удалось открыть Telegram.');}
}
async function complete(mark,p,token){
 try{
  const result=await post('complete',{slot:p.slot,challengeId:p.challengeId,nonce:p.nonce,token});if(seq!==mark)return;
  if(result.status==='member'&&result.canary==='OWL-STAGING-ONLY'){
   idle('Подписка подтверждена. Сервер разрешил только синтетический ресурс. [member]');
   $('marker').hidden=false;$('marker').textContent='OWL-STAGING-ONLY';return;
  }
  if(result.status==='not_member'&&!Object.hasOwn(result,'canary')){idle('Подписки нет. Сервер отказал в доступе к тестовому ресурсу. [not_member]');return;}
  idle((safeMessages[result.status]??'Сервер не подтвердил доступ.')+' ['+(Object.hasOwn(safeMessages,result.status)?result.status:'unknown')+']'+(result.status==='identity_denied'&&proofReasons.has(result.reason)?' ['+result.reason+']':''));
 }catch{if(seq===mark)idle('Сбой браузера или сеанса закрытого Staging. [browser_error]');}
}
$('subscribed').addEventListener('click',()=>void prepare('subscribed'));
$('unsubscribed').addEventListener('click',()=>void prepare('unsubscribed'));
$('open').addEventListener('click',open);
$('cancel').addEventListener('click',()=>{++seq;try{Telegram.Login.close?.()}catch{}idle('Попытка закрыта в браузере; одноразовый серверный билет истечёт автоматически.');});
window.addEventListener('pagehide',()=>{++seq;clearTimeout(clock);current=null;try{Telegram.Login.close?.()}catch{}});
if(ordinary())idle('Выбери один из двух тестовых сценариев.');else paint('closed','Открой ссылку в обычном браузере на основном адресе Staging.');
