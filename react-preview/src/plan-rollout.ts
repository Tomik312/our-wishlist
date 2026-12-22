import {useSyncExternalStore} from "react";
// Release default is ON. Old schemas hide the feature after a scoped capability check.
const override = import.meta.env.VITE_OURWISHLIST_PLANS;
export const planBuild = override === undefined || override === "1";
let enabled = false;
const listeners = new Set<()=>void>();
export const hasPlans = () => enabled;
export function setPlanAvailability(next:boolean) {
  next = planBuild && next;
  if(enabled===next) return;
  enabled=next;listeners.forEach(f=>f());
}
const subscribe=(f:()=>void)=>{listeners.add(f);return ()=>{listeners.delete(f);};};
export const usePlans=()=>useSyncExternalStore(subscribe,hasPlans);
