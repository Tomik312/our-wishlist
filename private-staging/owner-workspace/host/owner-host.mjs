// Trust only a private host's reviewed build config and its own already-authenticated staging client.
// An SDK session is transport material, NOT owner authorization; every action still goes through Edge + SQL.
import {mountOwnerPanel} from './panel-stage.mjs';
import {createPrivateStageRequest} from './transport.mjs';
const stage='https://sjdypwutolbovmjkmcas.supabase.co';
const owners=new WeakMap();
const uuid=value=>typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function acceptable(s){
 return uuid(s?.user?.id)&&typeof s.access_token==='string'&&s.access_token.length>0&&
  Number.isSafeInteger(s.expires_at)&&s.expires_at>Date.now()/1000;
}
/** Call after a real login in the dedicated host. Before navigating away, call the returned idempotent destructor.
 * Sign-out, account or access-token rotation requires explicit reopening; prior drafts aren't revived on focus.
 */
export function mountPrivateStageOwner(root,{stageClient,permittedHostOrigin,publishableKey}={}){
 owners.get(root)?.();
 const doc=root.ownerDocument,w=doc.defaultView;let done=false,request,unmount,subscription;
 let subject,token,telegram,expiryTimer;
 const drawClosed=message=>{const p=doc.createElement('p');p.setAttribute('role','status');p.textContent=message;root.replaceChildren(p)};
 function close(){
  if(done)return;done=true;subject=token=telegram=undefined;clearTimeout(expiryTimer);
  request?.close();unmount?.();subscription?.unsubscribe();w.removeEventListener('pagehide',close);
  w.removeEventListener('owl-owner-session-ended',close);
  if(owners.get(root)===close){owners.delete(root);drawClosed('Доступ закрыт.')}
 }
 owners.set(root,close);drawClosed('Проверяем доступ…');
 const launch=()=>w.Telegram?.WebApp?.initData;
 const origin=w.location.origin,auth=stageClient?.auth;
 if(!w.isSecureContext||origin!==permittedHostOrigin||!/^https:\/\/[a-z0-9.-]+$/.test(origin)||
    origin==='https://tomik312.github.io'||stageClient?.supabaseUrl!==stage||
    typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)||
    typeof auth?.getSession!=='function'||typeof auth?.onAuthStateChange!=='function'||
    typeof launch()!=='string'||!launch()){
   close();return close;
 }
 telegram=launch();
 w.addEventListener('pagehide',close);w.addEventListener('owl-owner-session-ended',close);
 const observe=s=>{
  if(done)return false;
  if(!acceptable(s)||launch()!==telegram||(subject&&(s.user.id!==subject||s.access_token!==token))){close();return false}
  if(!subject){
    subject=s.user.id;token=s.access_token;
    // Private screen is short-lived; don't leave it visible after local credentials expire.
    expiryTimer=setTimeout(close,Math.min(600000,Math.max(1,s.expires_at*1000-Date.now())));
  }
  return true;
 };
 // Do not call another SDK method from the auth callback (its auth lock may still be held).
 try{subscription=auth.onAuthStateChange((event,s)=>{
   if(!['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED'].includes(event)){close();return}
   observe(s);
 }).data?.subscription;
 if(typeof subscription?.unsubscribe!=='function'){subscription=undefined;close();return close}
 if(done){subscription.unsubscribe();return close}
 }catch{close();return close}
 const proof=async()=>{
  if(done)return null;
  try{const response=await auth.getSession();if(done)return null;
   if(response?.error||!observe(response?.data?.session)){close();return null}
   return {token,initData:telegram};
  }catch{close();return null}
 };
 request=createPrivateStageRequest({hostOrigin:origin,permittedHostOrigin,publishableKey,getSessionProof:proof});
 const checked=async payload=>{
  const reply=await request(payload);
  if(reply.status===401||reply.status===403)close();
  return reply;
 };
 unmount=mountOwnerPanel(root,checked);
 return close;
}
