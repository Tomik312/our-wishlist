import {initial,step} from './model.mjs';
const $=s=>document.querySelector(s), retry=$('#retry'), stage=$('#stage');
const messages={
  checking:['Проверяем подписку…','Макет ожидает выбранный тестовый ответ.'],
  member:['Подписка подтверждена','По тестовому ответу подписка найдена. Результат действует одну минуту.'],
  not_member:['Подписка не найдена','Открой канал, подпишись и вернись сюда. Здесь повторная проверка покажет только тестовый ответ.'],
  unavailable:['Не удалось проверить','Это ошибка проверки, а не отказ в доступе. Можно попробовать ещё раз.'],
  disabled:['Проверка отключена','Подтверждать подписку сейчас не нужно. Этот макет не меняет доступ к приложению.'],
  expired:['Результат устарел','Предыдущий ответ больше не используется. Проверь подписку ещё раз.']
};
let st=initial(), timeout;
function render() {
  const [title,desc]=messages[st.kind], busy=st.kind==='checking';
  $('#status-title').textContent=title; $('#status-desc').textContent=desc; $('.status').dataset.state=st.kind;
  $('#channel-link').hidden=st.kind!=='not_member'; retry.hidden=st.kind==='disabled';
  retry.setAttribute('aria-disabled',String(busy)); retry.textContent=busy?'Проверяем…':st.kind==='unavailable'?'Попробовать ещё раз':'Проверить ещё раз';
  stage.value=st.kind;
}
function send(ev) {
  const next=step(st,ev,Date.now()); if(next===st)return; st=next; clearTimeout(timeout); render();
  if(st.kind==='member'){timeout=setTimeout(()=>send({type:'tick'}),Math.max(0,st.deadline-Date.now()));}
  if(st.kind==='checking' && ev.type==='retry') {
    const epoch=st.epoch,kind=$('#response').value; timeout=setTimeout(()=>send({type:'answer',epoch,kind}),450);
  }
}
stage.onchange=()=>send({type:'preview',kind:stage.value});
$('#theme').onchange=e=>document.documentElement.dataset.theme=e.currentTarget.value;
retry.onclick=()=>send({type:'retry'});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)send({type:'tick'});});
window.addEventListener('pageshow',()=>send({type:'tick'}));
render();
