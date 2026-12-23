import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState,type Ref} from "react";
import {formatDay,formatMonth,localMonth,planMonths,sortMonth,type PlanWish} from "../wish-plans";
import {DuetIcon} from "./DuetIcon";
import {renderInRegion} from "./renderInRegion";
import "./plan-agenda.css";

export function PlanField({inputRef,initial,disabled,id}: {inputRef:Ref<HTMLInputElement>;initial?:string|null;disabled?:boolean;id?:string}) {
  const autoId=useId(),target=id??autoId;
  return <div className="wish-plan-field"><label htmlFor={target}>Дата плана <span>(необязательно)</span></label>
    <input id={target} type="date" min="0001-01-01" max="9999-12-31" defaultValue={initial??""} ref={inputRef} disabled={disabled}/></div>;
}

const pageSize=12;
let weekdays:Intl.DateTimeFormat|undefined;
function weekday(day:string) {
  weekdays??=new Intl.DateTimeFormat("ru-RU",{weekday:"short",timeZone:"UTC"});
  return weekdays.format(new Date(day+"T12:00:00Z"));
}
function civilDay(date:Date) { return localMonth(date)+"-"+String(date.getDate()).padStart(2,"0"); }
// Local days can be 23 or 25 hours. While the calendar is visible, refresh at the
// next local midnight; a resumed Telegram WebView updates immediately.
function useToday(open:boolean) {
  const [day,setDay]=useState(()=>civilDay(new Date()));
  useEffect(()=>{
    if(!open)return;
    let timer:number|undefined;
    function refresh(){
      window.clearTimeout(timer);
      if(document.hidden)return;
      const now=new Date(), next=new Date(now);
      setDay(civilDay(now)); next.setHours(24,0,0,0);
      timer=window.setTimeout(refresh,Math.max(1,next.getTime()-now.getTime()));
    }
    refresh();document.addEventListener("visibilitychange",refresh);
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",refresh);};
  },[open]);return day;
}

function Calendar({rows,openWish}:{rows:PlanWish[];openWish:(filter:string,id:string)=>void}) {
  const [open,setOpen]=useState(false),[selected,select]=useState(""),[limit,setLimit]=useState(pageSize);
  const list=useRef<HTMLOListElement>(null),nextFocus=useRef<string|null>(null);
  const body=useRef<HTMLDivElement>(null),removedFocus=useRef(false);
  const watchRemoval=useCallback((node:HTMLElement|null)=>{
    if(node)return ()=>{if(node.contains(node.ownerDocument.activeElement))removedFocus.current=true;};
  },[]);
  useLayoutEffect(()=>{
    // A partner can finish a wish while its calendar row has keyboard focus.
    // Land on the non-actionable agenda, never on a different wish.
    if(removedFocus.current && document.activeElement===document.body)body.current?.focus({preventScroll:true});
    removedFocus.current=false;
  });
  const today=useToday(open),now=today.slice(0,7);
  const groups=open?planMonths(rows):null; // No per-wish calendar work while closed.
  const months=groups?[...groups.keys()].sort():[];
  const month=selected || (months.find(x=>x>=now) ?? months.at(-1) ?? now);
  const options=Array.from(new Set([...months,month,now])).sort();
  const items=groups?sortMonth(groups.get(month)??[]):[];
  function changeMonth(value:string) { nextFocus.current=null; select(value);setLimit(pageSize); }
  useLayoutEffect(()=>{
    const id=nextFocus.current;nextFocus.current=null;
    if(id)for(const button of list.current?.querySelectorAll<HTMLButtonElement>("button")??[]) {
      if(button.dataset.planId===id){button.focus();break;}
    }
  },[limit]);
  return <details className="shared-plans" onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary><DuetIcon name="calendar" size={18}/><span>Календарь планов</span><DuetIcon name="chevron" size={14}/></summary>
    {open && <div className="plan-month-body" role="group" aria-label="Повестка месяца" tabIndex={-1} ref={body}>
      {months.length>0 && <div className="plan-month-nav" ref={watchRemoval}>
        <label><span>Месяц</span><select aria-label="Месяц планов" value={month} onChange={e=>changeMonth(e.target.value)}>
          {options.map(m=><option key={m} value={m}>{formatMonth(m)}</option>)}</select></label>
        {options.length>1 && <button className="plan-current" aria-disabled={month===now} type="button" onClick={()=>{if(month!==now)changeMonth(now);}}>Этот месяц</button>}
      </div>}
      {items.length===0 ? <div className="plan-empty"><strong>{months.length?"В этом месяце пока нет планов.":"Пока нет планов."}</strong>
        <p>{months.length?"Выберите другой месяц или укажите дату у желания.":"Укажите дату в новом или существующем желании, и оно появится в календаре."}</p></div> :
      <ol ref={list} aria-label="Планы на месяц">{items.slice(0,limit).map((w,index)=>{
        const date=w.planned_for!,isToday=date===today,repeat=index>0 && items[index-1].planned_for===date;
        return <li key={w.id} ref={watchRemoval} data-continuation={repeat||undefined}>
          <button type="button" data-plan-id={w.id} aria-label={w.text+", "+formatDay(date)+(isToday?", сегодня":"")} onClick={()=>openWish("all",w.id)}>
            <time dateTime={date} aria-current={isToday?"date":undefined}>
              <b aria-hidden="true">{Number(date.slice(-2))}</b><small aria-hidden="true">{isToday?"Сегодня":weekday(date)}</small>
            </time><span>{w.text}</span><DuetIcon name="chevron" size={13}/>
          </button></li>;
      })}</ol>}
      {items.length>limit && <button className="plan-more" type="button" onClick={()=>{nextFocus.current=items[limit].id;setLimit(n=>n+pageSize);}}>Показать ещё</button>}
    </div>}
  </details>;
}
export function paintPlans(host:HTMLElement,rows:PlanWish[],session:number,openWish:(filter:string,id:string)=>void) {
  renderInRegion(host,<Calendar key={session} rows={rows} openWish={openWish}/>);
}
