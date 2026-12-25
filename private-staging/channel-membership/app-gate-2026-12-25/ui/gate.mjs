// Source-only reference. This client barrier is not an authorization boundary.
// check() must be a server-authenticated transport; principal is an opaque verified
// session/identity binding, never Telegram initDataUnsafe or a user-selectable account.
export const CHANNEL = 'https://t.me/dsad865';
const MAX_LOCAL_WINDOW_MS = 300_000, DISABLED_REFRESH_MS = 60_000;
// Called by trusted adapter after authenticated response + independently bound
// session. Server time must be known within an explicit uncertainty window;
// do not substitute local wall-clock for server time. For HTTP Date this
// uncertainty includes protocol precision and any verified timing uncertainty.
export function toGateReply({principal, body, serverTimeMs, uncertaintyMs}) {
  if(body?.status==='disabled')return {principal,status:'disabled'};
  if(body?.status!=='member')return {principal,status:body?.status==='not_member'?'not_member':'unavailable'};
  const valid=Number.isSafeInteger(body.expiresAtMs)&&Number.isSafeInteger(serverTimeMs)&&Number.isSafeInteger(uncertaintyMs)&&uncertaintyMs>=0;
  if(!valid)return {principal,status:'unavailable'};
  return {principal,status:'member',remainingMs:body.expiresAtMs-serverTimeMs-uncertaintyMs};
}
const cleanInvite = s=>typeof s==='string' && /^[a-z0-9]{1,128}$/i.test(s.trim())?s.trim().toUpperCase():null;
export function createGate({check, clear, mount, show, now=()=>performance.now(), schedule=setTimeout, cancel=clearTimeout}) {
  let context=null, epoch=0, controller=null, timer=null, status='checking', deadline=0;
  let suspended=false;
  const display=(s)=>{status=s;show({status:s,invitePending:!!context?.invite});};
  // CLOSED synchronously *before* any new async work. Detach all protected UI,
  // invalidate caches and subscriptions; adapters must implement synchronous clear().
  function close(next) {
    epoch++;controller?.abort();controller=null;
    if(timer!==null)cancel(timer);timer=null;deadline=0;
    status=next;clear();display(next);
  }
  function tick() {
    if((status==='member'||status==='disabled') && now()>=deadline)close('expired');
  }
  function valid(e,c) {
    tick();
    return epoch===e && controller===c && !c.signal.aborted && !suspended &&
      (status==='member'||status==='disabled') && now()<deadline;
  }
  async function recheck() {
    if(suspended)return;
    close('checking');
    if(!context){display('unavailable');return;}
    const principal=context.principal, e=epoch, c=controller=new AbortController();
    const began=now();
    try {
      const result=await check({principal,signal:c.signal});
      if(e!==epoch||c.signal.aborted||suspended)return;
      if(!result||result.principal!==principal){close('unavailable');return;}
      if(result.status==='not_member'){close('not_member');return;}
      if(result.status!=='member'&&result.status!=='disabled'){close('unavailable');return;}
      const t=now();
      // Authoritative disabled may have no expiry. Its short local refresh
      // window is not a fabricated membership; it never extends a prior lease.
      const duration=result.status==='disabled'&&result.remainingMs==null?DISABLED_REFRESH_MS:result.remainingMs;
      if(!Number.isSafeInteger(duration)){close('unavailable');return;}
      // Use monotonic time and the request START, not response receipt.
      // Conservative even if transport or rendering consumed part of the grant.
      deadline=began+Math.min(duration,MAX_LOCAL_WINDOW_MS);
      if(deadline<=t){close('expired');return;}
      display(result.status);
      const lease={
        principal,signal:c.signal,
        get inviteDraft(){return valid(e,c)?context?.invite??null:null;},
        isCurrent:()=>valid(e,c),
        // task may receive a signal; late result from a request that ignores abort
        // is deliberately discarded. Rendering/mutations must also check lease.
        run:async task=>{
          if(!valid(e,c))return undefined;
          try{const x=await task(c.signal);return valid(e,c)?x:undefined;}
          catch(error){if(valid(e,c))throw error;return undefined;}
        },
        // Server rejection/permission failure from protected endpoint revokes UI.
        revoke:reason=>{if(valid(e,c))close(reason==='not_member'?'not_member':reason==='expired'?'expired':'unavailable');},
      };
      timer=schedule(tick,deadline-t);
      mount(lease);
    }catch(error){if(e===epoch&&!c.signal.aborted)close('unavailable');}
  }
  function start(next) {
    // Every new verified launch invalidates the old lease, even for the same ID.
    // Retry preserves invite context, but identity change or stop never inherits it.
    context=typeof next?.principal==='string'&&next.principal.length>0&&next.principal.length<=256?Object.freeze({principal:next.principal,invite:cleanInvite(next.invite)}):null;
    suspended=false;
    return recheck();
  }
  return Object.freeze({
    start,recheck,tick,
    invalidate(reason='unavailable'){close(['not_member','expired','unavailable'].includes(reason)?reason:'unavailable');},
    suspend(){suspended=true;close('checking');},
    // Adapter re-verifies current identity and supplies new launch on change, not cached unchecked ID.
    resume(verifiedContext){
      if(!verifiedContext||verifiedContext.principal!==context?.principal)return start(verifiedContext);
      // The adapter must supply the independently re-verified identity on wake.
      suspended=false;return recheck();
    },
    stop(){suspended=false;context=null;close('unavailable');},
  });
}
