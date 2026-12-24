import {useCallback,useEffect,useId,useLayoutEffect,useRef,useState,type Ref} from "react";
import {formatDay,formatMonth,localMonth,planMonths,sortMonth,shiftDay,weekAgenda,weekDays,type PlanWish} from "../wish-plans";
import {categories,normalizeCategory} from "../wish-categories";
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

const monthsAndDays=() => new Intl.DateTimeFormat("ru-RU",{month:"long",day:"numeric",timeZone:"UTC"});
let dateLabel:Intl.DateTimeFormat|undefined;
function compactDate(day:string) {
  dateLabel??=monthsAndDays();
  return dateLabel.format(new Date(day+"T12:00:00Z"));
}
function weekRange(first:string,last:string,year:string) {
  const starts=first.slice(0,7)===last.slice(0,7)?Number(first.slice(-2)):compactDate(first);
  const end=compactDate(last);
  if(first.slice(0,4)!==last.slice(0,4))return starts+" "+first.slice(0,4)+" – "+end+" "+last.slice(0,4);
  return starts+"–"+end+(last.slice(0,4)===year?"":" "+last.slice(0,4));
}

function Calendar({rows,openWish}:{rows:PlanWish[];openWish:(filter:string,id:string)=>void}) {
  const [open,setOpen]=useState(false),[mode,setMode]=useState<"week"|"month">("week");
  const [selected,select]=useState(""),[anchor,setAnchor]=useState(""),[dayFilter,setDayFilter]=useState("");
  const [limit,setLimit]=useState(pageSize),nextFocus=useRef<string|null>(null);
  const body=useRef<HTMLDivElement>(null),removedFocus=useRef(false);
  const watchRemoval=useCallback((node:HTMLElement|null)=>{
    if(node)return ()=>{if(node.contains(node.ownerDocument.activeElement))removedFocus.current=true;};
  },[]);
  useLayoutEffect(()=>{
    // Partner changes must not move keyboard focus to a different wish.
    if(removedFocus.current && document.activeElement===document.body)body.current?.focus({preventScroll:true});
    removedFocus.current=false;
  });
  const today=useToday(open),now=today.slice(0,7);
  const groups=open?planMonths(rows):null; // Do not scan the room's wishes in the closed disclosure.
  const months=groups?[...groups.keys()].sort():[];
  const month=selected || (months.find(x=>x>=now) ?? months.at(-1) ?? now);
  const options=Array.from(new Set([...months,month,now])).sort();
  const days=open && mode==="week"?weekDays(anchor||today):[];
  const weekly=groups && days.length?weekAgenda(groups,days):null;
  const counts=new Map<string,number>();
  for(const wish of weekly?.rows??[])counts.set(wish.planned_for!,1+(counts.get(wish.planned_for!)??0));
  const items=weekly ? weekly.rows.filter(w=>!dayFilter || w.planned_for===dayFilter) :
    groups && mode==="month"?sortMonth(groups.get(month)??[]):[];
  const first=days[0],last=days[days.length-1],onCurrentWeek=days.includes(today);
  function resetPage(){nextFocus.current=null;setLimit(pageSize);}
  function changeMonth(value:string) {resetPage();select(value);}
  function changeWeek(value:string){resetPage();setAnchor(value);setDayFilter("");}
  function changeMode(next:"week"|"month") {
    if(next===mode)return;
    const day=anchor || today;
    resetPage();
    if(next==="month") {
      // Before any explicit date choice, let the month follow the first plan.
      if(anchor || selected)select(day.slice(0,7));
    } else if(day.slice(0,7)!==month) {
      // Keep the selected month in view. For another month, open its first plan
      // (or the first day when empty); for this month follow the live week.
      setAnchor(month===now ? "" : items[0]?.planned_for ?? month+"-01");
      setDayFilter("");
    }
    setMode(next);
  }
  function selectDay(value:string){resetPage();setAnchor(value);setDayFilter(dayFilter===value?"":value);}
  useLayoutEffect(()=>{
    const id=nextFocus.current;nextFocus.current=null;
    if(id)for(const button of body.current?.querySelectorAll<HTMLButtonElement>("[data-plan-id]")??[]) {
      if(button.dataset.planId===id){button.focus();break;}
    }
  },[limit]);
  function renderRows(wishes:PlanWish[],label:string,beyondWeek=false) {
    return <ol aria-label={label}>{wishes.map((w,index)=>{
      const date=w.planned_for!,isToday=date===today,repeat=index>0 && wishes[index-1].planned_for===date;
      const category=normalizeCategory(w.category_id);
      const meta=mode==="week"?[beyondWeek?(date.slice(0,4)===today.slice(0,4)?compactDate(date):formatDay(date)):null,category?categories[category]:null].filter(Boolean).join(" · "):"";
      return <li key={w.id} ref={watchRemoval} data-continuation={repeat||undefined}>
        <button type="button" data-plan-id={w.id} aria-label={w.text+", "+formatDay(date)+(isToday?", сегодня":"")} onClick={()=>openWish("all",w.id)}>
          <time dateTime={date} aria-current={isToday?"date":undefined}>
            <b aria-hidden="true">{Number(date.slice(-2))}</b><small aria-hidden="true">{isToday?"Сегодня":weekday(date)}</small>
          </time><span>{w.text}{meta && <small className="plan-row-category">{meta}</small>}</span><DuetIcon name="chevron" size={13}/>
        </button></li>;
    })}</ol>;
  }
  return <details className="shared-plans" onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary><DuetIcon name="calendar" size={18}/><span>Календарь планов</span><DuetIcon name="chevron" size={14}/></summary>
    {open && <div className="plan-month-body" role="group" aria-label={mode==="week"?"Повестка недели":"Повестка месяца"} tabIndex={-1} ref={body}>
      <div className="plan-modes" role="group" aria-label="Вид календаря">
        {(["week","month"] as const).map(m=><button type="button" key={m} aria-pressed={mode===m}
          onClick={()=>changeMode(m)}>{m==="week"?"Неделя":"Месяц"}</button>)}
      </div>
      {weekly && <>
        <div className="plan-week-nav">
          <h3 aria-live="polite">{weekRange(first,last,today.slice(0,4))}</h3>
          <button type="button" aria-label="Предыдущая неделя" disabled={!shiftDay(first,-7)} onClick={()=>changeWeek(shiftDay(first,-7)!)}><DuetIcon name="chevron" size={17}/></button>
          <button type="button" aria-label="Следующая неделя" disabled={!shiftDay(first,7)} onClick={()=>changeWeek(shiftDay(first,7)!)}><DuetIcon name="chevron" size={17}/></button>
        </div>
        <div className="plan-week-strip" role="group" aria-label="Дни недели">
          {days.map(date=>{const count=counts.get(date)??0;return <button key={date} id={"plan-day-"+date} type="button" aria-pressed={date===dayFilter} aria-current={date===today?"date":undefined}
            aria-label={formatDay(date)+(date===today?", сегодня":"")+(count?", планы: "+count:", нет планов")} onClick={()=>selectDay(date)}>
            <small>{weekday(date)}</small><b>{Number(date.slice(-2))}</b><i data-has-plan={count>0||undefined} aria-hidden="true"/>
          </button>;})}
        </div>
        <div className="plan-agenda-heading">
          <h4>{dayFilter?compactDate(dayFilter):onCurrentWeek?"На этой неделе":"Планы на неделю"}</h4>
          {dayFilter && <button className="plan-current" type="button" onClick={()=>{body.current?.querySelector<HTMLElement>("#plan-day-"+dayFilter)?.focus();resetPage();setDayFilter("");}}>Вся неделя</button>}
          {!dayFilter && !onCurrentWeek && <button className="plan-current" type="button" onClick={()=>{body.current?.querySelector<HTMLButtonElement>(".plan-week-nav button:not(:disabled)")?.focus();changeWeek("");}}>Эта неделя</button>}
        </div>
      </>}
      {mode==="month" && months.length>0 && <div className="plan-month-nav" ref={watchRemoval}>
        <label><span>Месяц</span><select aria-label="Месяц планов" value={month} onChange={e=>changeMonth(e.target.value)}>
          {options.map(m=><option key={m} value={m}>{formatMonth(m)}</option>)}</select></label>
        {options.length>1 && <button className="plan-current" aria-disabled={month===now} type="button" onClick={()=>{if(month!==now)changeMonth(now);}}>Этот месяц</button>}
      </div>}
      {items.length===0 ? <div className="plan-empty"><strong>{!months.length?"Пока нет планов.":mode==="month"?"В этом месяце пока нет планов.":dayFilter?"На этот день планов нет.":"На эту неделю планов нет."}</strong>
        <p>Укажите дату в новом или существующем желании, и оно появится в календаре.</p>
        {rows.some(w=>!w.done) && <button type="button" className="plan-current" onClick={()=>openWish("all","")}>К списку желаний</button>}</div> :
        renderRows(items.slice(0,limit),mode==="month"?"Планы на месяц":"Планы недели")}
      {items.length>limit && <button className="plan-more" type="button" onClick={()=>{nextFocus.current=items[limit].id;setLimit(n=>n+pageSize);}}>Показать ещё</button>}
      {weekly?.next && !dayFilter && <><h4 className="plan-later">Дальше</h4>{renderRows([weekly.next],"Ближайший план после недели",true)}</>}
    </div>}
  </details>;
}
export function paintPlans(host:HTMLElement,rows:PlanWish[],session:number,openWish:(filter:string,id:string)=>void) {
  renderInRegion(host,<Calendar key={session} rows={rows} openWish={openWish}/>);
}
