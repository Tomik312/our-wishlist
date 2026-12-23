// A joint plan is a calendar day, never a timestamp, reminder, or completion event.
export function isPlanDay(value: unknown): value is string {
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y,m,d]=value.split("-").map(Number);
  const last=[31, y%4===0 && (y%100!==0 || y%400===0) ? 29:28,31,30,31,30,31,31,30,31,30,31];
  return y>0 && m>=1 && m<=12 && d>=1 && d<=last[m-1];
}
export function localMonth(now = new Date()): string {
  return String(now.getFullYear()).padStart(4,"0")+"-"+String(now.getMonth()+1).padStart(2,"0");
}
// Do not instantiate locale formatters on startup in builds/rooms without plans.
let dayText: Intl.DateTimeFormat | undefined, monthText: Intl.DateTimeFormat | undefined;
export function formatDay(day:string) {
  dayText ??= new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
  return dayText.format(new Date(day+"T12:00:00Z"));
}
export function formatMonth(month:string) {
  monthText ??= new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric",timeZone:"UTC"});
  return monthText.format(new Date(month+"-01T12:00:00Z"));
}
export type PlanWish = {id:string;text:string;done:boolean;planned_for?:string|null;category_id?:string|null};
export function planMonths(wishes: readonly PlanWish[]) {
  const byMonth=new Map<string,PlanWish[]>();
  for(const wish of wishes){
    if(wish.done || !isPlanDay(wish.planned_for)) continue;
    const month=wish.planned_for.slice(0,7);
    if(!byMonth.has(month)) byMonth.set(month,[]);
    byMonth.get(month)!.push(wish);
  }
  return byMonth;
}
export function sortMonth(rows: readonly PlanWish[]) {
  const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
  return [...rows].sort((a,b)=>cmp(a.planned_for!,b.planned_for!) || cmp(a.id,b.id));
}
export function missingPlanColumn(e?:{code?:string;message?:string}|null) {
  return !!e && ["42703","PGRST204"].includes(e.code??"") && /\bplanned_for\b/i.test(e.message??"");
}

// Use UTC solely for arithmetic on civil YYYY-MM-DD values; never reinterpret a stored date in a device zone.
export function shiftDay(day:string,offset:number):string|null {
  const date=new Date(day+"T12:00:00Z");
  date.setUTCDate(date.getUTCDate()+offset);
  const year=date.getUTCFullYear();
  return year>=1 && year<=9999 ? date.toISOString().slice(0,10) : null;
}
export function weekDays(day:string):string[] {
  const offset=(new Date(day+"T12:00:00Z").getUTCDay()+6)%7;
  return Array.from({length:7},(_,i)=>shiftDay(day,i-offset)).filter((d):d is string=>d!==null);
}
export function weekAgenda(groups:Map<string,PlanWish[]>,days:string[]) {
  const first=days[0],last=days[days.length-1],endMonth=last.slice(0,7);
  const weekMonths=new Set([first.slice(0,7),endMonth]);
  const rows=sortMonth([...weekMonths].flatMap(m=>groups.get(m)??[]).filter(w=>w.planned_for!>=first && w.planned_for!<=last));
  // The next actual wish needs a minimum, not a fully sorted copy of upcoming months.
  let next:PlanWish|null=null;
  function nearest(items:PlanWish[]){
    for(const wish of items)if(wish.planned_for!>last && (!next || wish.planned_for!<next.planned_for! ||
      (wish.planned_for===next.planned_for && wish.id<next.id)))next=wish;
  }
  nearest(groups.get(endMonth)??[]);
  if(!next){
    let following:string|undefined;
    for(const m of groups.keys())if(m>endMonth && (!following || m<following))following=m;
    if(following)nearest(groups.get(following)!);
  }
  // next is assigned in nearest(), which TypeScript's closure narrowing cannot follow.
  return {rows,next:next as PlanWish|null};
}
