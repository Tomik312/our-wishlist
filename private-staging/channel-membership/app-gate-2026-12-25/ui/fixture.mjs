import {createGate,toGateReply} from './gate.mjs';
const $=s=>document.querySelector(s), root=$('#gate'), app=$('#app');
const text={
  checking:['Проверяем подписку…','Пока проверка не завершена, вишлист не загружается.'],
  not_member:['Подпишись на канал','Подпишись на канал обновлений OurWishlist и вернись сюда. Повтори проверку после подписки.'],
  unavailable:['Не удалось проверить','Сейчас проверка недоступна. Мы не считаем это отсутствием подписки. Попробуй ещё раз позже.'],
  expired:['Нужно проверить подписку','Предыдущая проверка устарела. Чтобы продолжить, проверь подписку ещё раз.'],
};
const metrics={reads:0,syncStarts:0,syncStops:0,joinClicks:0,clears:0};
let cache=null,unsubscribe=null,leaseNow=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function launch() { const principal=$('#account').value; return {principal,invite:principal==='A'?'DEMOABC123':null}; }
async function check({principal,signal}) {
  const simulated=$('#status').value; // Captured at request start (stale-response fixture).
  await sleep(350); // deliberately ignores abort to test epoch protection
  return toGateReply({principal,body:{status:simulated==='expired'?'member':simulated,expiresAtMs:simulated==='disabled'?undefined:simulated==='expired'?Date.now()-1:Date.now()+60_000},serverTimeMs:Date.now(),uncertaintyMs:0});
}
function show({status,invitePending}) {
  const allowed=status==='member'||status==='disabled';
  root.dataset.status=status; root.hidden=allowed;
  const [title,copy]=text[status]??text.checking; $('#gate-title').textContent=title; $('#gate-copy').textContent=copy;
  $('#channel-row').hidden=status!=='not_member';$('#open-channel').hidden=status!=='not_member';$('#pending').hidden=!invitePending;
  $('#retry').textContent=status==='checking'?'Проверяем…':status==='unavailable'?'Попробовать ещё раз':'Проверить ещё раз';
  $('#retry').setAttribute('aria-disabled',String(status==='checking'));
}
function clear(){
  const wasFocused=app.contains(document.activeElement);
  unsubscribe?.();unsubscribe=null;cache=null;leaseNow=null;
  app.inert=true;app.hidden=true;app.setAttribute('aria-hidden','true');app.replaceChildren();
  if(wasFocused){root.hidden=false;$('#gate-title').focus();}
  metrics.clears++;
}
const samples={A:['Демо-желание А: пикник','Демо-желание А: кино'],B:['Демо-желание Б: вечер дома','Демо-желание Б: прогулка']};
function make(tag,text,className){const el=document.createElement(tag);if(text)el.textContent=text;if(className)el.className=className;return el;}
function mount(lease){
  if(!lease.isCurrent())return;
  leaseNow=lease;
  const heading=make('h1','Наш вишлист'), sub=make('p','Синтетический список · '+(root.dataset.status==='disabled'?'проверка отключена серверным ответом':'подписка подтверждена серверным ответом'),'app-sub');
  const list=make('ul','','wishlist'); list.setAttribute('aria-busy','true');list.replaceChildren(make('li','Загрузка тестового списка…'));
  const box=make('div','','invite-box'); const label=make('label','Код приглашения');label.htmlFor='invite';const input=make('input');input.id='invite';input.value=lease.inviteDraft??'';input.placeholder='Введите код вручную';input.autocomplete='off';
  const btn=make('button','Присоединиться (макет)','action primary');btn.type='button';
  btn.onclick=()=>{if(lease.isCurrent())metrics.joinClicks++;};box.append(label,input,btn);
  app.replaceChildren(heading,sub,list,box);app.hidden=false;app.inert=false;app.removeAttribute('aria-hidden');
  if(document.activeElement===document.body||root.contains(document.activeElement)){heading.tabIndex=-1;heading.focus();}
  void lease.run(async signal=>{
    metrics.reads++;await sleep(250); // intentionally late old snapshot
    return samples[lease.principal]??[];
  }).then(rows=>{
    if(!rows||!lease.isCurrent())return;
    cache=rows.slice();list.replaceChildren(...cache.map(row=>make('li',row)));list.setAttribute('aria-busy','false');
    metrics.syncStarts++;const timer=setInterval(()=>{if(!lease.isCurrent())return;},1000);
    unsubscribe=()=>{clearInterval(timer);metrics.syncStops++;};
  }).catch(()=>lease.revoke('unavailable'));
}
const gate=createGate({check,clear,mount,show});
$('#retry').onclick=()=>{if(root.dataset.status!=='checking')void gate.recheck();};
$('#preview-start').onclick=()=>void gate.start(launch());
$('#account').onchange=()=>void gate.start(launch()); // immediate invalidation
$('#theme').onchange=e=>document.documentElement.dataset.theme=e.currentTarget.value;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){gate.suspend();}
  else void gate.resume(launch());
});
window.addEventListener('pagehide',()=>gate.suspend());
window.addEventListener('pageshow',e=>{if(e.persisted)void gate.resume(launch());});
// Synthetic harness instrumentation, not a feature or a wire transport.
Object.defineProperty(window,'__fixture',{value:{snapshot:()=>({...metrics,cache:cache?.slice()??null,allowed:!!leaseNow?.isCurrent()}),expire:()=>gate.invalidate('expired'),deny:()=>leaseNow?.revoke('not_member'),sleep:()=>gate.suspend(),wake:()=>gate.resume(launch())}});
void gate.start(launch());
