import {createRoot} from "react-dom/client";
import {useEffect,useRef} from "react";
import {categoryLabel} from "../wish-categories";
import {port,type Rpc} from "./port";
import Discussion from "./Discussion";
import type {Context} from "./local-gate";
import "./detail.css";
export function mount(ctx:Context,current:()=>boolean,rpc:Rpc,close:()=>void){
 const host=document.createElement("div");document.body.appendChild(host); const root=createRoot(host),api=port(ctx.room,ctx.wish.id,current,rpc);
 function Detail(){const ref=useRef<HTMLDialogElement>(null),wish=ctx.wish;
   useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close();},[]);
   return <dialog className="owl-detail" ref={ref} aria-labelledby="discussion-wish-title" onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}}}>
     <header><span>Желание</span><button aria-label="Закрыть обсуждение" onClick={close}>×</button></header>
     <div className="disc-body"><div className="disc-meta">{categoryLabel(wish.category_id)||"Для двоих"}{wish.planned_for && <span> · {wish.planned_for.split("-").reverse().join(".")}</span>}</div><h2 id="discussion-wish-title">{wish.text}</h2>
      {wish.description&&<p className="disc-description">{wish.description}</p>}<Discussion port={api}/></div>
   </dialog>;
 }
 root.render(<Detail/>);return ()=>{root.unmount();host.remove();};
}
