import type { SyncedWish } from "./wish-sync";
type Result = {data?: unknown; error?: {code?: string} | null};
type Context = {room:string|null;session:number};
type Ports = {context:()=>Context; rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<Result>;
  id:()=>string;sync:(confirmedRemovalId?:string)=>Promise<unknown>};
type Entry={entry_id:string;title:string;deleted_at:string};
export function trashSnapshot(row:SyncedWish) {
  return {text:row.text,description:row.description||null,url:row.url||null,done:row.done,
    priority:row.priority,category_id:row.category_id??null,planned_for:row.planned_for??null,
    estimated_price_kopecks:row.estimated_price_kopecks??null};
}
type Draft={id:string;entry:string;expected:ReturnType<typeof trashSnapshot>};
type State={available:boolean;panel:"closed"|"move"|"list";items:Entry[];more:boolean;loading:boolean;
  busy:boolean;retry:boolean;draft:Draft|null;undo:string|null;notice:string;error:string};
const empty=():State=>({available:false,panel:"closed",items:[],more:false,loading:false,busy:false,
  retry:false,draft:null,undo:null,notice:"",error:""});
const validEntry=(v:unknown):v is Entry=>!!v&&typeof v==="object"&&
  ["entry_id","title","deleted_at"].every(k=>typeof (v as Record<string,unknown>)[k]==="string");
export class TrashController {
  private s:State=empty();
  private listeners=new Set<()=>void>();
  private sequence=0;
  private activity=0;
  private probing:Promise<void>|null=null;
  private unavailable=false;
  private refreshQueued=false;
  private refreshTimer:ReturnType<typeof setTimeout>|null=null;
  private ports:Ports;
  constructor(ports:Ports){this.ports=ports;}
  state=()=>this.s;
  subscribe=(cb:()=>void)=>{this.listeners.add(cb);return ()=>{this.listeners.delete(cb);};};
  private set(p:Partial<State>){this.s={...this.s,...p};for(const cb of this.listeners)cb();}
  private same(c:Context){const a=this.ports.context();return c.session===a.session&&c.room===a.room;}
  private stopTimer(){if(this.refreshTimer!=null)clearTimeout(this.refreshTimer);this.refreshTimer=null;}
  reset(){this.activity++;this.sequence++;this.stopTimer();this.probing=null;this.unavailable=false;this.refreshQueued=false;this.set(empty());}
  async probe(){
    const c=this.ports.context();
    if(!c.room||this.s.available||this.unavailable)return;
    if(this.probing)return this.probing;
    const generation=this.activity;
    const pending=(async()=>{try{const {data,error}=await this.ports.rpc("wish_trash_available",{p_room:c.room});
      if(!this.same(c)||generation!==this.activity)return;
      if(!error&&data===true)this.set({available:true});
      // Missing function is stable for this session; transient failures can retry on next open.
      else if(error?.code==="PGRST202"||error?.code==="42883")this.unavailable=true;
    }catch{/* No deletion fallback when a probe fails. */}})();
    this.probing=pending;
    try{await pending;}finally{if(this.probing===pending)this.probing=null;}
  }
  async open(){if(!this.s.available||this.s.busy)return;this.close();this.set({panel:"list",notice:""});await this.read(false);}
  close(){this.sequence++;this.refreshQueued=false;this.stopTimer();this.set({panel:"closed",draft:null,items:[],more:false,loading:false,retry:false,error:""});}
  dismiss(){this.set({notice:"",undo:null});}
  ask(row:SyncedWish){if(!this.s.available||this.s.busy)return;this.close();
    this.set({panel:"move",notice:"",draft:{id:row.id,entry:this.ports.id(),expected:trashSnapshot(row)}});}
  async read(append:boolean){
    if(this.s.panel!=="list"||(append&&(!this.s.more||this.s.loading)))return;
    const c=this.ports.context(), request=++this.sequence,prev=append?this.s.items:[],last=prev.at(-1);
    this.set({loading:true,error:""});
    try{const {data,error}=await this.ports.rpc("list_wish_trash",{p_room:c.room,p_before:last?.deleted_at??null,p_before_id:last?.entry_id??null});
      if(!this.same(c)||request!==this.sequence)return;
      if(error||!Array.isArray(data)||data.length>30||!data.every(validEntry))throw Error();
      const seen=new Set(prev.map(x=>x.entry_id));
      this.set({items:[...prev,...data.filter(x=>!seen.has(x.entry_id))],more:data.length===30});
    }catch{if(this.same(c)&&request===this.sequence)this.set({items:[],more:false,error:"Не удалось открыть корзину. Проверь подключение и доступ к списку."});}
    finally{if(this.same(c)&&request===this.sequence){this.set({loading:false});if(this.refreshQueued){this.refreshQueued=false;this.changed();}}}
  }
  changed(){if(this.s.panel!=="list")return;
    if(this.s.loading){this.refreshQueued=true;return;}
    if(this.refreshTimer!=null)return;
    this.refreshTimer=setTimeout(()=>{this.refreshTimer=null;if(this.s.panel==="list")void this.read(false);},100);
  }
  private async reconcile(c:Context,confirmedRemovalId?:string){if(!this.same(c))return;try{await this.ports.sync(confirmedRemovalId);}catch{if(this.same(c))this.set({notice:[this.s.notice,"Список обновится при подключении."].filter(Boolean).join(" ")});}}
  async move(){
    const draft=this.s.draft,c=this.ports.context();
    if(this.s.panel!=="move"||!draft||this.s.busy||!c.room)return;
    this.set({busy:true,error:""});
    try{const {data,error}=await this.ports.rpc("move_wish_to_trash",{p_room:c.room,p_item:draft.id,p_entry:draft.entry,p_expected:draft.expected});
      if(!this.same(c))return;
      if(error||!["moved","restored","conflict","unavailable"].includes(String(data)))throw Error();
      this.close();this.set({undo:data==="moved"?draft.entry:null,notice:data==="moved"?"Желание в корзине":data==="restored"?"Желание уже восстановлено":data==="conflict"?"Желание изменилось. Проверь его перед перемещением.":"Желание или список недоступны."});
      await this.reconcile(c,data==="moved"?draft.id:undefined);
    }catch{if(this.same(c)){
      // The server might already have committed. Never create a second request token for this retry.
      if(this.s.draft===draft)this.set({error:"Ответ не получен. Проверь результат той же операции.",retry:true});
      else this.set({notice:"Ответ не получен. Проверь список и корзину."});
      await this.reconcile(c);
    }}finally{if(this.same(c))this.set({busy:false});}
  }
  async restore(entry:string|null){
    const c=this.ports.context();
    if(!entry||!c.room||!this.s.available||this.s.busy||!(entry===this.s.undo||this.s.items.some(x=>x.entry_id===entry)))return;
    this.set({busy:true,error:""});
    try{const {data,error}=await this.ports.rpc("restore_trashed_wish",{p_room:c.room,p_entry:entry});
      if(!this.same(c))return;
      if(error||!["restored","conflict","unavailable"].includes(String(data)))throw Error();
      const notice=data==="restored"?"Желание восстановлено":data==="conflict"?"Такое желание уже есть. Копия осталась в корзине.":"Запись уже недоступна.";
      this.set({notice,undo:this.s.undo===entry?null:this.s.undo});
      if(this.s.panel==="list")await this.read(false);
      await this.reconcile(c);
    }catch{if(this.same(c)){this.set({notice:"Не удалось подтвердить восстановление. Проверь подключение и повтори."});await this.reconcile(c);}}
    finally{if(this.same(c))this.set({busy:false});}
  }
}
