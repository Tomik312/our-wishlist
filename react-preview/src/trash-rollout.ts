import {useSyncExternalStore} from "react";
import {TrashController} from "./wish-trash";
// Deploy this build only after schema readiness. Each room still needs a successful capability check.
const mode=import.meta.env.VITE_OURWISHLIST_TRASH;
export const trashBuild=mode!=="0";
export const trashMovesEnabled=mode==null||mode==="1"; // Unknown/rollback modes may recover, never hard-delete.
type Ports=ConstructorParameters<typeof TrashController>[0];
let ports:Ports|null=null;
export const bindTrash=(p:Ports)=>{ports=p;};
export const trash = new TrashController({
  context:()=>ports?.context()??{room:null,session:0},
  rpc:(n,a)=>ports!.rpc(n,a),id:()=>ports!.id(),sync:id=>ports!.sync(id)
});
export const useTrashAvailable=()=>useSyncExternalStore(trash.subscribe,()=>trash.state().available);
