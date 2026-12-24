// Private host component. No production endpoint, Telegram transport, recipient ID or browser storage.
const links=['','https://tomik312.github.io/our-wishlist/','https://t.me/OurWishlist812Bot'];
const uuid=v=>typeof v==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const validRef=(r,id,v)=>uuid(r?.draftId)&&r.draftId===id&&r.version===v;
const allowed=new Set(['draft.access','draft.save','draft.resume','draft.preview','editor.test.prepare','editor.test.confirm','editor.test.cancel','simulation.history']);
const clean=d=>({title:d.title.trim(),text:d.text.replace(/\r\n?/g,'\n').trim(),url:d.url||null});
const equal=(a,b)=>a&&b&&a.title===b.title&&a.text===b.text&&a.url===b.url;
const reader=d=>[d.title,d.text,d.url,'Отписаться от новостей: /stop_news'].filter(Boolean).join('\n\n');
const validDraft=d=>d&&typeof d.title==='string'&&d.title.trim().length>0&&d.title.length<=80&&typeof d.text==='string'&&d.text.trim().length>0&&d.text.length<=3200&&(d.url===null||links.includes(d.url))&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(d.title+'\n'+d.text);
function pageOfHistory(data,before){
 if(data?.delivery!=='simulation-only'||!Array.isArray(data.items)||data.items.length>10||!(data.next===null||uuid(data.next)))return null;
 if(!Array.isArray(data.rehearsals)||data.rehearsals.length>10||data.rehearsals.some(x=>
  !x||!count(x.version)||x.version<1||!count(x.confirmedAt)||!Number.isFinite(new Date(x.confirmedAt).getTime())))return null;
 const ids=new Set();
 for(const x of data.items){
  if(!uuid(x.campaignId)||x.campaignId===before||ids.has(x.campaignId)||!count(x.version)||x.version<1||!count(x.confirmedAt)||!Number.isFinite(new Date(x.confirmedAt).getTime())||
   ![x.accepted,x.skipped,x.failed,x.unknown,x.total].every(count)||x.accepted+x.skipped+x.failed+x.unknown!==x.total)return null;
  ids.add(x.campaignId);
 }
 if(data.next!==null&&data.next!==data.items[data.items.length-1]?.campaignId)return null;
 return data;
}
/** request receives only the declared privileged actions. The host/server authenticates every call independently.
 * Returns a destructor. On sign-out, session change, tab hide or pagehide, all private DOM and state are discarded.
 */
export function mountOwnerPanel(root,request){
 const doc=root.ownerDocument,w=doc.defaultView;
 let epoch=0,ended=false,workspace=null;
 const el=(tag,text='',cls='')=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
 const btn=(text,fn,cls='')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b};
 const note=(text='')=>{const p=el('p',text,'owner-note');p.setAttribute('role','status');return p};
 const heading=(level,text)=>el('h'+level,text);
 function locked(message='Доступ закрыт.'){
  ++epoch;workspace?.clear();workspace=null;root.replaceChildren();root.classList.add('ow-owner');
  const box=el('section','','owner-gate');box.append(heading(1,'OurWishlist'),note(message));root.append(box);
 }
 async function enter(){
  if(ended||doc.hidden)return;locked('Проверяем доступ…');const generation=epoch;
  if(typeof request!=='function'){locked();return}
  let answer;try{answer=await request({action:'draft.access'})}catch{}
  if(ended||epoch!==generation||doc.hidden)return;
  if(answer?.status!==200||answer.data?.editor!=='draft-only'){locked(answer?.status===403||answer?.status===401?'Доступ закрыт.':'Проверка владельца недоступна.');return}
  const current=()=>!ended&&epoch===generation&&!doc.hidden;
  async function rpc(body){
   if(!current()||!allowed.has(body.action))throw Error('closed');
   const r=await request(body);if(!current())throw Error('closed');
   if(r?.status===401||r?.status===403){locked();throw Error('closed')}
   if(r?.status!==200){const e=Error('request');e.status=r?.status||0;throw e}
   return r.data;
  }
  workspace=draw(current,rpc);
 }
 function draw(current,rpc){
  root.replaceChildren();
  const badge=el('p','OurWishlist · Для владельца','owner-kicker'),h=heading(1,'Панель разработчика'),tip=el('p','Черновики объявлений и проверка текста перед отправкой.','owner-sub');
  const choices=el('div','','owner-tabs');choices.setAttribute('role','tablist');choices.setAttribute('aria-label','Разделы панели');
  const a=btn('Черновик',()=>open(false)),b=btn('Журнал',()=>open(true));choices.append(a,b);
  const draftPanel=el('section'),journal=el('section');const ns='owner-'+w.crypto.randomUUID();
  [[a,draftPanel,'edit'],[b,journal,'history']].forEach(([button,panel,key])=>{button.id=ns+'-'+key;panel.id=ns+'-page-'+key;button.setAttribute('role','tab');button.setAttribute('aria-controls',panel.id);panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id)});
  choices.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const hist=e.key==='Home'?false:e.key==='End'?true:e.target===a;open(hist);(hist?b:a).focus()});
  const mode=el('p','Тестовый режим · Отправка отключена','owner-mode');root.append(badge,h,mode,tip,choices,draftPanel,journal);
  const grid=el('div','','owner-grid'),form=el('div','','owner-edit'),aside=el('div'),formhead=heading(2,'Объявление'),version=el('p','Не сохранено','owner-muted');
  function field(tag,name,max){const label=el('label',name,'owner-field'),input=el(tag);input.autocomplete='off';if(max)input.maxLength=max;label.append(input);form.append(label);return input}
  form.append(formhead,version);const title=field('input','Заголовок',80),body=field('textarea','Текст объявления',3200),link=field('select','Ссылка (необязательно)');
  links.forEach((v,i)=>{const o=el('option',['Без ссылки','Открыть OurWishlist','Открыть Telegram-бота'][i]);o.value=v;link.append(o)});
  const actions=el('div','','owner-actions'),save=btn('Сохранить версию',onSave,'owner-primary'),resume=btn('Открыть последнюю версию',onResume);const fresh=btn('Новый черновик',onNew),copy=btn('Сохранить отдельным черновиком',onCopy,'owner-primary'),formStatus=note();
  actions.append(save,resume,fresh,copy);form.append(actions,formStatus);
  const preview=el('section','','owner-preview'),ph=heading(2,'Предпросмотр'),context=el('p','Сообщение в Telegram','owner-muted'),bubble=el('p','','owner-bubble'),verify=btn('Проверить предпросмотр',onPreview),pvStatus=note();
  preview.append(ph,context,bubble,verify,pvStatus);
  const rehearsal=el('section','','owner-test'),rh=heading(2,'Репетиция'),rhint=el('p','Имитация только для владельца. Подписчикам ничего не отправится.','owner-muted'),prepare=btn('Подготовить репетицию',onPrepare);
  const box=el('div','','owner-confirm'),pSample=el('p','','owner-bubble'),pCount=el('p','','owner-muted'),ta=el('div','','owner-actions'),confirm=btn('Подтвердить имитацию себе',onConfirm,'owner-primary'),cancel=btn('Отмена',onCancel);ta.append(confirm,cancel);box.append(pSample,pCount,ta);const testStatus=note();rehearsal.append(rh,rhint,prepare,box,testStatus);
  aside.append(preview,rehearsal);grid.append(form,aside);draftPanel.append(grid);
  const jh=heading(2,'Пробные кампании'),jtip=el('p','Сводки пробных кампаний. Проверки только себе сюда не входят. Реальные отправки не подключены.','owner-muted'),rows=el('ol','','owner-log'),jstatus=note(),more=btn('Показать ещё',()=>loadHistory(cursor)),again=btn('Повторить',()=>loadHistory(cursor));const recent=el('ol','','owner-log'),recentStatus=note();
  recent.setAttribute('aria-label','Репетиции на этом устройстве');journal.append(heading(2,'Ваши репетиции'),el('p','Последние 10 подтверждений на этом устройстве за 15 минут. Сообщения не отправлялись.','owner-muted'),recent,recentStatus,jh,jtip,rows,jstatus,more,again);
  let ref=null,accepted=null,pendingSave=null,conflict=false,busy=false,prepared=null,confirmedText=null,historySeq=0,cursor=null,shown=new Set(),jbusy=false,isHistory=false;
  const read=()=>clean({title:title.value,text:body.value,url:link.value});const saved=()=>Boolean(ref&&equal(read(),accepted)&&!pendingSave&&!conflict);
  const change=()=>{prepared=null;confirmedText=null;pvStatus.textContent=testStatus.textContent='';if(!conflict)formStatus.textContent='';paint()};
  for(const field of [title,body,link])field.addEventListener(field===link?'change':'input',change);
  function paint(){
   const value=read();for(const control of [title,body,link])control.disabled=busy||Boolean(pendingSave);
   save.disabled=busy||conflict||(!pendingSave&&(!validDraft(value)||saved()));copy.hidden=!conflict;copy.disabled=busy||!validDraft(value);save.textContent=pendingSave&&!busy?'Уточнить сохранение':'Сохранить версию';
   resume.hidden=Boolean(ref||value.title||value.text||value.url||pendingSave);resume.disabled=busy;fresh.hidden=!ref;fresh.disabled=busy||!saved();
   bubble.textContent=confirmedText||(!value.title&&!value.text?'Здесь появится текст объявления.':reader(value));
   verify.disabled=prepare.disabled=busy||!saved();prepare.hidden=!!prepared;box.hidden=!prepared;confirm.disabled=cancel.disabled=busy;
   version.textContent=ref?(saved()?'Версия ':'Правки к версии ')+ref.version:'Не сохранено';
   if(!prepared){pSample.textContent=pCount.textContent=''}
  }
  async function run(work,status){
   if(busy||!current())return;busy=true;paint();
   try{await work()}catch(e){if(current())status.textContent=e.status===409?(conflict?'Версия устарела. Ваш текст сохранён в форме; чужие изменения не затронуты.':'Версия устарела. Изменения не перезаписаны.'):e.status===400?'Проверьте текст и ссылку.':'Ответ не подтверждён. Попробуйте ещё раз.'}
   finally{busy=false;if(current())paint()}
  }
  function onSave(){if(save.disabled)return;run(async()=>{
   if(!pendingSave){const d=read();pendingSave={action:'draft.save',requestId:w.crypto.randomUUID(),draft:d,...(ref?{draftId:ref.draftId,expectedVersion:ref.version}:{})}}
   const op=pendingSave;let d;try{d=await rpc(op)}catch(e){if(e.status>=400&&e.status<500)pendingSave=null;if(e.status===409&&op.draftId){conflict=true;prepared=null;confirmedText=null;}throw e}
   if(!uuid(d?.draftId)||d.version!==(op.expectedVersion||0)+1||(op.draftId&&d.draftId!==op.draftId))throw Error('invalid');
   ref={draftId:d.draftId,version:d.version};conflict=false;accepted=op.draft;pendingSave=null;prepared=null;confirmedText=null;formStatus.textContent='Сохранена версия '+ref.version+'.';
  },formStatus)}
  function onCopy(){if(!conflict||busy||!validDraft(read()))return;ref=accepted=pendingSave=prepared=confirmedText=null;conflict=false;paint();onSave()}
  function onNew(){if(busy||!saved())return;ref=accepted=pendingSave=prepared=confirmedText=null;title.value=body.value=link.value='';formStatus.textContent='Новый черновик. Предыдущая версия осталась сохранённой.';pvStatus.textContent=testStatus.textContent='';paint();title.focus()}
  function onResume(){if(resume.hidden||resume.disabled)return;run(async()=>{const d=await rpc({action:'draft.resume'}),v=d?.draft;
   if(v===null){formStatus.textContent='Сохранённых черновиков пока нет.';return}
   if(!uuid(v?.draftId)||!count(v.version)||!v.version||!validDraft(v))throw Error('invalid');
   title.value=v.title;body.value=v.text;link.value=v.url||'';ref={draftId:v.draftId,version:v.version};accepted=read();formStatus.textContent='Открыта версия '+v.version+'.';
  },formStatus)}
  function onPreview(){if(!saved())return;run(async()=>{const d=await rpc({action:'draft.preview',...ref});if(!validRef(d,ref.draftId,ref.version)||d.delivery!=='disabled'||typeof d.plainText!=='string'||d.plainText.length>4096)throw Error('invalid');
   confirmedText=d.plainText;pvStatus.textContent='Предпросмотр подтверждён сервером. Отправки не было.';
  },pvStatus)}
  function onPrepare(){if(!saved())return;run(async()=>{const d=await rpc({action:'editor.test.prepare',...ref});if(!validRef(d,ref.draftId,ref.version)||d.delivery!=='simulation-only'||d.scope!=='owner-only'||!uuid(d.previewId)||!(count(d.optedInCount)||(d.optedInCount===null&&d.audienceSource==='unconfigured'))||typeof d.plainText!=='string'||d.plainText.length>4096)throw Error('invalid');
   prepared=d;pSample.textContent=d.plainText;pCount.textContent=d.optedInCount===null?'Список подписчиков не подключён. Репетиция ничего не отправит.':'Подписались: '+d.optedInCount+'. Это не число доставок.';testStatus.textContent='Проверьте текст репетиции.';
  },testStatus)}
  function onConfirm(){if(!saved()||!prepared)return;run(async()=>{try{const d=await rpc({action:'editor.test.confirm',...ref,previewId:prepared.previewId,intent:'mock-to-self-only'});if(d?.delivery!=='simulation-only'||d.scope!=='owner-only'||d.version!==ref.version)throw Error('invalid');
   prepared=null;testStatus.textContent='Репетиция завершена. В Telegram ничего не отправлено.'}catch(e){if(e.status===409)prepared=null;throw e}
  },testStatus)}
  function onCancel(){if(!prepared)return;const id=prepared.previewId;prepared=null;run(async()=>{await rpc({action:'editor.test.cancel',previewId:id});testStatus.textContent='Репетиция отменена.'},testStatus)}
  function open(history){
   isHistory=history;++historySeq;jbusy=false;draftPanel.hidden=history;journal.hidden=!history;
   a.setAttribute('aria-selected',String(!history));b.setAttribute('aria-selected',String(history));a.tabIndex=history?-1:0;b.tabIndex=history?0:-1;
   rows.replaceChildren();recent.replaceChildren();recentStatus.textContent='';shown.clear();cursor=null;more.hidden=again.hidden=true;if(history)loadHistory(null);
  }
  async function loadHistory(before){
   if(jbusy||!isHistory||!current())return;jbusy=true;more.hidden=again.hidden=true;jstatus.textContent='Загружаем журнал…';const seq=historySeq;
   try{const r=await rpc({action:'simulation.history',limit:10,...(before?{before}:{})});if(!current()||seq!==historySeq)return;
    const page=pageOfHistory(r,before);if(!page||page.items.some(i=>shown.has(i.campaignId)))throw Error('invalid');
    if(before===null){
     recent.replaceChildren();
     for(const i of page.rehearsals){const row=el('li'),date=el('time',new Intl.DateTimeFormat('ru-RU',{timeStyle:'short'}).format(i.confirmedAt),'owner-muted');
      date.dateTime=new Date(i.confirmedAt).toISOString();row.append(el('strong','Версия '+i.version),date);recent.append(row)}
     recentStatus.textContent=page.rehearsals.length?'':'Недавних репетиций на этом устройстве нет.';
    }
    for(const i of page.items){shown.add(i.campaignId);const row=el('li'),date=el('time',new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(i.confirmedAt),'owner-muted');date.dateTime=new Date(i.confirmedAt).toISOString();
     row.append(el('strong','Версия '+i.version),date,el('p','В имитации: принято '+i.accepted+' из '+i.total+' · пропущено '+i.skipped+' · ошибок '+i.failed+' · без ответа '+i.unknown));rows.append(row);}
    cursor=page.next;more.hidden=!cursor;jstatus.textContent=shown.size?'':'Пробных кампаний пока нет.';
   }catch{if(current()&&seq===historySeq){jstatus.textContent='Не удалось загрузить журнал.';again.hidden=false}}
   finally{if(seq===historySeq)jbusy=false}
  }
  paint();open(false);
  return {clear(){++historySeq;ref=accepted=pendingSave=prepared=confirmedText=null;title.value=body.value=link.value='';bubble.textContent=pSample.textContent='';rows.replaceChildren();recent.replaceChildren();recentStatus.textContent='';shown.clear()}};
 }
 const stop=()=>locked(),hide=()=>{if(doc.hidden)locked();else void enter()},show=e=>{if(e.persisted&&!doc.hidden)void enter()};
 w.addEventListener('owl-owner-session-ended',stop);w.addEventListener('pagehide',stop);w.addEventListener('pageshow',show);doc.addEventListener('visibilitychange',hide);
 void enter();return ()=>{ended=true;locked();root.replaceChildren();w.removeEventListener('owl-owner-session-ended',stop);w.removeEventListener('pagehide',stop);w.removeEventListener('pageshow',show);doc.removeEventListener('visibilitychange',hide)};
}
