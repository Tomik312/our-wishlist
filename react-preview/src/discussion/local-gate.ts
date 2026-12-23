import {stagingOrLocalFixture} from "../backend-config";
import type {Rpc} from "./port";
type Id=string|number;
type Wish={id:Id;text:string;description?:string;priority?:number;category_id?:string;planned_for?:string};
export type Context={room:string;session:number;user:string;wish:Wish};
// No discussion requests, UI or dynamic chunk in ordinary production builds.
const enabled=import.meta.env.VITE_OURWISHLIST_DISCUSSION==="1"&&stagingOrLocalFixture;
let ports:{lookup:(id:Id)=>Context|null;rpc:Rpc}|null=null;
let active:{id:Id;session:number;room:string;user:string;destroy:()=>void}|null=null, version=0;
export function bindDiscussion(p:{lookup:(id:Id)=>Context|null;rpc:Rpc}){if(enabled)ports=p;}
export function discussionEligible(id:Id){return enabled&&!!ports?.lookup(id);}
function dismiss(){const d=active;active=null;version++;if(d)d.destroy();}
export function syncDiscussion(){
  if(!enabled||!active)return;
  const ctx=ports?.lookup(active.id);
  if(!ctx||ctx.session!==active.session||ctx.room!==active.room||ctx.user!==active.user)dismiss();
}
export async function showDiscussion(id:Id,trigger:HTMLElement|null){
  if(import.meta.env.VITE_OURWISHLIST_DISCUSSION!=="1" || (import.meta.env.VITE_OURWISHLIST_BACKEND!=="staging" && import.meta.env.VITE_OURWISHLIST_BACKEND!=="fixture") || !enabled||!ports)return;const ctx=ports.lookup(id);if(!ctx)return;
  dismiss();const rev=version, current=()=>{const v=ports?.lookup(id);return rev===version && !!v && v.room===ctx.room && v.session===ctx.session && v.user===ctx.user;};
  const {mount}=await import("./detail");if(!current())return;
  const destroy=mount(ctx,current,ports.rpc,()=>{dismiss();if(trigger?.isConnected)trigger.focus();});
  active={id,session:ctx.session,room:ctx.room,user:ctx.user,destroy};
}
