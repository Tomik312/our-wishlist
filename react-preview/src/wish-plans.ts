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
export type PlanWish = {id:string;text:string;done:boolean;planned_for?:string|null};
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
