import {AccessLost,type Page,type Result,type DiscussionPort} from "./types";
export type RpcName="wish_discussion_page"|"open_wish_discussion"|"save_wish_comment"|"set_wish_reaction";
type Reply={data:unknown;error?:{code?:string}|null;status?:number};
export type Rpc=(name:RpcName,p:Record<string,unknown>,signal:AbortSignal)=>PromiseLike<Reply>;
export function port(room:string,id:string|number,current:()=>boolean,call:Rpc):DiscussionPort{
  async function rpc<T>(fn:RpcName,extra:Record<string,unknown>={}):Promise<T>{
    if(!current())throw new AccessLost();
    const ctl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{ctl.abort();reject(Error("transport"));},8000);});
      const response=await Promise.race([call(fn,{p_room:room,p_item:id,...extra},ctl.signal),timeout]);
      if(!current()||[401,403,404].includes(response.status??0)||["42501","PGRST202","PGRST301","PGRST303"].includes(response.error?.code??""))throw new AccessLost();
      if(response.error)throw Error("transport");if(response.data===null)throw new AccessLost();
      if(response.data===undefined)throw Error("transport");
      return response.data as T;
    }finally{if(timer!==undefined)clearTimeout(timer);}
  }
  async function page(fn:"wish_discussion_page"|"open_wish_discussion"):Promise<Page>{
    const p=await rpc<Page>(fn);if(!p||!Array.isArray(p.comments)||!Array.isArray(p.reactions))throw Error("transport");return p;
  }
  return {page:()=>page("wish_discussion_page"),async open(){const p=await page("open_wish_discussion");if(!p.thread)throw new AccessLost();return p.thread;},
    run:(thread,c)=>c.kind==="comment"?rpc<Result>("save_wish_comment",{p_thread:thread,p_comment:c.id,p_body:c.body,p_expected_revision:0}):rpc<Result>("set_wish_reaction",{p_thread:thread,p_reaction:c.value})};
}
