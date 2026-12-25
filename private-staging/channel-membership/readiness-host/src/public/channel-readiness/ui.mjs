const button=document.getElementById('check');
const result=document.getElementById('result');
const messages={
  ready:'Готово: тестовый бот является администратором канала без лишних полномочий.',
  not_configured:'Серверный токен не настроен.',
  wrong_bot:'Токен относится не к тестовому боту.',
  wrong_channel:'Канал не совпадает с выбранным.',
  not_admin:'Тестовый бот не является администратором.',
  excess_permissions:'У тестового бота есть лишние административные права.',
  unavailable:'Не удалось проверить. Попробуй позже.'
};
button.addEventListener('click',async()=>{
  if(button.disabled)return;
  button.disabled=true;result.textContent='Проверяем…';
  try{
    const reply=await fetch('/api/channel-readiness/check',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error'});
    const body=await reply.json();
    result.textContent=Object.hasOwn(messages,body.status)?messages[body.status]:messages.unavailable;
  }catch{result.textContent=messages.unavailable;}
  finally{button.disabled=false;}
});
