import {useLayoutEffect,useRef,useSyncExternalStore} from "react";
import {trash,trashMovesEnabled,useTrashAvailable} from "../trash-rollout";
import {DuetIcon} from "./DuetIcon";
import {adjacentWishRow} from "../wish-row-focus";
import "./wish-trash.css";

export function TrashLink(){
  const available=useTrashAvailable();
  return available?<button type="button" className="trash-link" onClick={e=>{
    const d=e.currentTarget.closest("details");if(d){d.open=false;d.querySelector("summary")?.focus({preventScroll:true});}void trash.open();
  }}><DuetIcon name="trash" size={17}/>Корзина<DuetIcon name="chevron" size={16}/></button>:null;
}
export function TrashMove({onClick,disabled}:{onClick:()=>void;disabled:boolean}){
  const available=useTrashAvailable();
  return available&&trashMovesEnabled?<button className="wish-menu-item" type="button" disabled={disabled} onClick={e=>{
    const d=e.currentTarget.closest("details");if(d){d.open=false;d.querySelector("summary")?.focus({preventScroll:true});}onClick();
  }}><DuetIcon name="trash" size={16}/>В корзину</button>:null;
}
const dateFmt=new Intl.DateTimeFormat("ru",{day:"numeric",month:"short"});
export function WishTrash(){
  const s=useSyncExternalStore(trash.subscribe,trash.state), dialog=useRef<HTMLDialogElement>(null);
  const close=useRef<HTMLButtonElement>(null),returnTo=useRef<(Element|null)[]>([]);
  useLayoutEffect(()=>{
    const d=dialog.current;if(!d)return;
    if(s.panel!=="closed"&&!d.hasAttribute("open")){
      const current=document.activeElement;
      const row=current instanceof HTMLElement?current.closest(".wish[data-wish-id]"):null;
      returnTo.current=[current,adjacentWishRow(row,"nextElementSibling"),adjacentWishRow(row,"previousElementSibling")];
      // Older WebViews can render the same confirmation and archive inline,
      // but never jump straight to a delete action.
      const native=typeof d.showModal==="function"&&typeof d.close==="function";
      if(native){
        d.showModal();
        d.setAttribute("data-trash-modal","");
      }else{
        d.setAttribute("data-trash-inline","");
        d.setAttribute("open","");
      }
      close.current?.focus({preventScroll:native});
    }else if(s.panel==="closed"&&d.hasAttribute("open")){
      const inline=d.hasAttribute("data-trash-inline");
      if(inline) d.removeAttribute("open");else d.close();
      d.removeAttribute("data-trash-modal");
      d.removeAttribute("data-trash-inline");
      const last=returnTo.current.find((e):e is HTMLElement=>e instanceof HTMLElement&&e.isConnected&&e!==document.body&&!e.closest("[hidden],[inert]"));
      returnTo.current=[];
      (last??document.getElementById("wishListTitle"))?.focus({preventScroll:!inline});
    }
  },[s.panel]);
  const date=(iso:string)=>{const d=new Date(iso);return Number.isFinite(d.getTime())?dateFmt.format(d):"";};
  return <>
    <dialog ref={dialog} className="wish-trash-dialog" role="dialog" aria-labelledby="wishTrashHeading"
      onKeyDown={e=>{if(e.key==="Escape"&&e.currentTarget.hasAttribute("data-trash-inline")){e.preventDefault();e.stopPropagation();trash.close();}}}
      onCancel={e=>{e.preventDefault();trash.close();}}>
      {s.panel!=="closed"&&<div className="trash-sheet">
        <header><span className="trash-eyebrow"><DuetIcon name="trash" size={16}/>Общий список</span>
          <button ref={close} className="trash-close" type="button" aria-label="Закрыть" onClick={()=>trash.close()}><DuetIcon name="close" size={18}/></button></header>
        <h2 id="wishTrashHeading">{s.panel==="move"?"Переместить в корзину?":"Корзина"}</h2>
        {s.panel==="move"&&s.draft?<>
          <p className="trash-selected">{s.draft.expected.text}</p>
          <p className="trash-hint">Желание исчезнет из списка. Оба участника смогут восстановить его из корзины.</p>
          {s.error&&<p role="alert">{s.error}</p>}
          <div className="trash-actions"><button type="button" onClick={()=>trash.close()}>Отмена</button>
            <button type="button" className="trash-primary" disabled={s.busy} onClick={()=>void trash.move()}>{s.busy?"Перемещаем…":s.retry?"Проверить перемещение":"Переместить"}</button></div>
        </>:<>
          <p className="trash-hint">Здесь хранятся желания, которые вы переместили в корзину. Восстановить их может любой участник списка.</p>
          {s.error?<div role="alert"><p>{s.error}</p><button type="button" onClick={()=>void trash.read(false)}>Попробовать снова</button></div>:null}
          {!s.loading&&!s.error&&!s.items.length&&<p className="trash-empty">Корзина пуста</p>}
          {s.items.length>0&&<ul className="trash-list">{s.items.map(x=><li key={x.entry_id}>
            <div><strong>{x.title}</strong><time dateTime={x.deleted_at}>{date(x.deleted_at)}</time></div>
            <button type="button" aria-label={"Восстановить: "+x.title} disabled={s.busy} onClick={()=>void trash.restore(x.entry_id)}>Восстановить</button>
          </li>)}</ul>}
          {s.loading&&<p role="status">Загружаем…</p>}
          {s.more&&!s.loading&&<button type="button" onClick={()=>void trash.read(true)}>Показать ещё</button>}
          {s.notice&&<p role="status">{s.notice}</p>}
        </>}
      </div>}
    </dialog>
    {s.panel==="closed"&&(s.notice||s.undo)&&<div className="trash-notice"><span role="status">{s.notice}</span>
      {s.undo&&<button type="button" disabled={s.busy} onClick={()=>void trash.restore(s.undo)}>Отменить</button>}
      <button type="button" aria-label="Скрыть сообщение" onClick={()=>trash.dismiss()}><DuetIcon name="close" size={16}/></button></div>}
  </>;
}
