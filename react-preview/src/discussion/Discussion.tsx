import {useEffect,useRef,useState} from "react";
import {codes,type Code,type Command,type DiscussionPort,type Page,type Result,AccessLost} from "./types";

const reactions:Record<Code,{label:string;symbol:string}>={
  heart:{label:"Нравится",symbol:"♡"}, celebrate:{label:"Ура",symbol:"🎉"}, sparkles:{label:"Мечта",symbol:"✦"}
};
const messages:Partial<Record<Result,string>>={conflict:"Этот комментарий уже изменился. Обнови обсуждение.",limit:"Здесь уже 200 комментариев. Новый пока не добавить.",invalid:"Введите от 1 до 1000 символов.",unavailable:"Это обсуждение больше недоступно."};
type Failure={ message:string; retry:"load"|"readback"|Command|null };
const timeFormat=new Intl.DateTimeFormat("ru",{hour:"2-digit",minute:"2-digit"});
export default function Discussion({port}:{port:DiscussionPort}){
  const [page,setPage]=useState<Page|null>(null);
  const [busy,setBusy]=useState(false),[draft,setDraft]=useState(""),[failure,setFailure]=useState<Failure|null>(null);
  const [announcement,setAnnouncement]=useState(""),[sentDraft,setSentDraft]=useState<string|null>(null);
  const active=useRef(true), lock=useRef(false), field=useRef<HTMLTextAreaElement>(null),generation=useRef(0);
  useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++};},[]);
  const count=Array.from(draft).length, inputValid=draft.trim().length>0 && count<=1000;
  async function perform(task:"load"|"readback"|Command){
    if(lock.current)return;
    const token=generation.current, current=()=>active.current&&generation.current===token;
    lock.current=true;setBusy(true);setFailure(null);setAnnouncement("");
    let readback=task==="readback";
    try{
      if(typeof task!=="string"){
        // Create the thread only on an explicit first write, never on a read.
        const thread=page?.thread??await port.open();if(!current())return;
        const result=await port.run(thread,task);if(!current())return;
        if(result==="unavailable") throw new AccessLost();
        if(result!=="saved"&&result!=="removed"){setFailure({message:messages[result]??"Не удалось сохранить.",retry:result==="conflict"?"load":null});return;}
        readback=true;
        if(task.kind==="comment")setSentDraft(task.body);
      }
      const refreshed=await port.page();if(!current())return;
      setPage(refreshed);
      if(readback){
        const body=typeof task!=="string"&&task.kind==="comment"?task.body:sentDraft;
        if(body!=null){ setDraft(v=>v.trim()===body?"":v);setSentDraft(null);setAnnouncement("Комментарий отправлен."); }
        else setAnnouncement("Реакция обновлена.");
      }
    }catch(e){
      if(e instanceof AccessLost){if(current()){setPage(null);setSentDraft(null);setDraft("");setFailure({message:messages.unavailable!,retry:null});}return;}
      if(current())setFailure({message:readback?"Изменение принято. Не удалось обновить обсуждение.":typeof task==="string"?"Не удалось загрузить обсуждение.":"Не удалось подтвердить отправку. Можно повторить.",retry:readback?"readback":task});
    }finally{if(current()){lock.current=false;setBusy(false);}}
  }
  useEffect(()=>{void perform("load");},[]);
  function submit(e:React.FormEvent){
    e.preventDefault(); if(!inputValid||busy||failure?.retry==="readback")return;
    // Keep the UUID on retries after a lost response: no duplicate message.
    const body=draft.trim(), prior=failure?.retry;
    void perform(prior && typeof prior!=="string" && prior.kind==="comment" && prior.body===body?prior:{kind:"comment",id:crypto.randomUUID(),body});
  }
  const inDoubt=!!(failure?.retry&&typeof failure.retry!=="string");
  return <section className="conversation">
    <div className="disc-subtitle"><h3>Обсуждение</h3><button type="button" aria-label="Обновить обсуждение" disabled={busy||inDoubt||failure?.retry==="readback"} onClick={()=>void perform("load")}>Обновить</button></div>
    <div id="wish-discussion">
      {busy&&!page&&<p role="status" className="notice">Открываем обсуждение…</p>}
      {page && <>
        <div className="reactions" role="group" aria-label="Реакция на желание">
          {codes.map(code=>{const r=page.reactions.find(x=>x.code===code),item=reactions[code];
            return <button key={code} type="button" aria-label={item.label+", "+(r?.total??0)} aria-pressed={!!r?.mine} disabled={busy||inDoubt||failure?.retry==="readback"}
              onClick={()=>void perform({kind:"reaction",value:r?.mine?null:code})}><span aria-hidden="true">{item.symbol}</span><span>{r?.total??0}</span></button>;})}
        </div>
        {page.comments.length>0?<ol className="comments" aria-label="Комментарии к желанию">{[...page.comments].reverse().map(c=><li key={c.id} data-mine={c.mine}>
          <div className="comment-by"><i aria-hidden="true" />{c.mine?"Вы":"Партнёр"} <time dateTime={c.created_at}>{timeFormat.format(new Date(c.created_at))}</time></div><p>{c.body}</p>
        </li>)}</ol>:<p className="empty-note">Здесь пока тихо. Обсудите, как исполнить это желание.</p>}
        <form className="composer" onSubmit={submit}>
          <label htmlFor="comment-text">Комментарий</label>
          <div className="entry-line"><textarea ref={field} id="comment-text" rows={2} placeholder="Написать друг другу…" value={draft}
            aria-invalid={count>1000} aria-describedby={count>900?"comment-count":undefined}
            readOnly={busy||inDoubt||failure?.retry==="readback"}
            onChange={e=>setDraft(e.target.value)}/>
          <button type="submit" className="send" disabled={busy||!inputValid||inDoubt||failure?.retry==="readback"} aria-label="Отправить комментарий">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button></div>
          {count>900&&<small id="comment-count">{count} / 1000{count>1000?" · сократите текст":""}</small>}
        </form></>}
      {busy&&page&&<p role="status" className="notice">Сохраняем…</p>}
      {failure&&<div className="error"><p role="alert">{failure.message}</p>{failure.retry&&<button type="button" onClick={()=>void perform(failure.retry!)}>Повторить</button>}</div>}
      <p className="sr" role="status">{announcement}</p>
    </div>
  </section>;
}
