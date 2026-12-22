import {useId,useState,type Ref} from "react";
import {formatDay,formatMonth,localMonth,planMonths,sortMonth,type PlanWish} from "../wish-plans";
import {DuetIcon} from "./DuetIcon";
import {renderInRegion} from "./renderInRegion";
export function PlanField({inputRef,initial,disabled,id}: {inputRef:Ref<HTMLInputElement>;initial?:string|null;disabled?:boolean;id?:string}) {
  const autoId=useId(),target=id??autoId;
  return <div className="wish-plan-field"><label htmlFor={target}>Дата плана <span>(необязательно)</span></label>
    <input id={target} type="date" min="0001-01-01" max="9999-12-31" defaultValue={initial??""} ref={inputRef} disabled={disabled}/></div>;
}
function Calendar({rows,openWish}:{rows:PlanWish[];openWish:(filter:string,id:string)=>void}) {
  const [open,setOpen]=useState(false),[selected,select]=useState(""),[limit,setLimit]=useState(12);
  const groups=open?planMonths(rows):null; // No per-wish calendar work while closed.
  const months=groups?[...groups.keys()].sort():[];
  const now=localMonth(),month=selected || (months.find(x=>x>=now) ?? months.at(-1) ?? now);
  const options=Array.from(new Set([...months,month,now])).sort();
  const items=groups?sortMonth(groups.get(month)??[]):[];
  return <details className="shared-plans" onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open);}}>
    <summary><DuetIcon name="calendar" size={18}/><span>Календарь планов</span><DuetIcon name="chevron" size={14}/></summary>
    {open && <div className="plan-month-body">
      <label>Месяц<select aria-label="Месяц планов" value={month} onChange={e=>{select(e.target.value);setLimit(12);}}>
        {options.map(m=><option key={m} value={m}>{formatMonth(m)}</option>)}</select></label>
      {items.length===0 ? <p>{months.length?"В этом месяце пока нет планов.":"Пока нет планов. Выбери дату при добавлении или редактировании желания."}</p> :
      <ol aria-label="Планы на месяц">{items.slice(0,limit).map(w=><li key={w.id}>
        <button type="button" onClick={()=>openWish("all",w.id)}><time dateTime={w.planned_for!} aria-label={formatDay(w.planned_for!)}>{Number(w.planned_for!.slice(-2))}</time>
        <span>{w.text}</span><DuetIcon name="chevron" size={13}/></button></li>)}</ol>}
      {items.length>limit && <button className="plan-more" type="button" onClick={()=>setLimit(n=>n+12)}>Показать ещё</button>}
    </div>}
  </details>;
}
export function paintPlans(host:HTMLElement,rows:PlanWish[],session:number,openWish:(filter:string,id:string)=>void) {
  renderInRegion(host,<Calendar key={session} rows={rows} openWish={openWish}/>);
}
