const button=document.getElementById('check');
const result=document.getElementById('result');
const messages={
  ready:'Готово: тестовый бот является администратором канала без лишних полномочий.',
  not_configured:'Серверный токен не настроен.',
  wrong_bot:'Токен относится не к тестовому боту.',
  wrong_channel:'Канал не совпадает с выбранным.',
  not_admin:'Тестовый бот не является администратором.',
  excess_permissions:'У тестового бота есть лишние административные права.',
  unavailable:'Не удалось проверить.',
  request_host:'Запрос отправлен не на основной адрес закрытого Staging.',
  request_origin:'Сервер отклонил происхождение запроса.',
  request_method:'Неверный метод запроса.',
  request_body:'Сервер отклонил содержимое запроса.'
};
const phases={bot:'проверка токена',channel:'поиск канала',rights:'права бота'};
const reasons={network:'сеть',timeout:'истекло время ожидания',api_400:'Telegram 400',api_401:'Telegram 401',api_403:'Telegram 403',api_404:'Telegram 404',api_429:'лимит Telegram',api_5xx:'сбой Telegram',api_other:'неожиданный код Telegram',malformed:'неожиданный ответ'};
button.addEventListener('click',async()=>{
  if(button.disabled)return;
  button.disabled=true;result.textContent='Проверяем…';
  let reply;
  try{
    reply=await fetch('/api/channel-readiness/check',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error'});
    let body;
    try{body=await reply.json()}catch{result.textContent='Сервер вернул не JSON (HTTP '+reply.status+').';return;}
    const code=Object.hasOwn(messages,body?.status)?body.status:'unavailable';
    const extra=Object.hasOwn(phases,body?.phase)&&Object.hasOwn(reasons,body?.reason)?' Этап: '+phases[body.phase]+'; '+reasons[body.reason]+'.':'';
    result.textContent=messages[code]+extra+' ['+code+']';
  }catch{result.textContent='Запрос прерван браузером или истекла сессия Staging. [browser_error]';}
  finally{button.disabled=false;}
});
