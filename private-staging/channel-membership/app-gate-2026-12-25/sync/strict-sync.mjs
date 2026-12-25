// Standalone synthetic contract. Deliberately not wired to the app or any network.
const positiveDuration = value => Number.isFinite(value) && value > 0;
const isText = value => typeof value === 'string' && value.length > 0;
const isSnapshot = value => value !== null && typeof value === 'object' &&
  Array.isArray(value.items) && value.items.every(item => item && isText(item.id));
const closed = kind => ({kind,snapshot:null});

// The caller binds the transport to the verified session; scope is only a local
// correlation key for account + room + session. Never send it as a grant.
export function createStrictSnapshotSync({fetchSnapshot,publish,now=()=>performance.now(),
  setTimer=setTimeout,clearTimer=clearTimeout,pollMs=10000, timeoutMs=5000, maxAgeMs=30000}) {
  if (![pollMs,timeoutMs,maxAgeMs].every(positiveDuration)) throw new TypeError('Invalid times');
  let scope=null, paused=false, flight=null, validUntil=null, pollTimer=null, expiryTimer=null;
  const clearPoll = () => { if(pollTimer!==null) clearTimer(pollTimer); pollTimer=null; };
  const clearExpiry = () => { if(expiryTimer!==null) clearTimer(expiryTimer); expiryTimer=null; validUntil=null; };
  const finish = f => { if(flight===f){clearTimer(f.timeout);flight=null;} };
  const reset = kind => {
    clearPoll(); clearExpiry();
    const old=flight;
    if(old){finish(old);old.controller.abort();}
    publish(closed(kind));
  };
  const refresh = () => {
    if(!scope || paused) return Promise.resolve(false);
    if(validUntil!==null && now() >= validUntil) reset('expired');
    if(flight) return flight.promise;
    clearPoll();
    const f={started:now(),controller:new AbortController(),timeout:null,promise:null};
    flight=f;
    f.timeout=setTimer(()=>{if(flight===f)reset('unavailable');},timeoutMs);
    f.promise=(async()=>{
      try {
        const response=await fetchSnapshot({scope,signal:f.controller.signal});
        if(flight!==f) return false;
        if(validUntil!==null&&now()>=validUntil){reset('expired');return false;}
        if(response?.kind==='denied'){reset('denied');return false;}
        if(response?.kind!=='allowed'||!isSnapshot(response.snapshot)||!positiveDuration(response.maxAgeMs)){
          reset('unavailable');return false;
        }
        // Request-start + server's remaining validity is conservative: request/
        // network time cannot accidentally extend server's deadline. No wall-clock
        // comparison between browser and server is needed.
        const deadline=f.started+Math.min(response.maxAgeMs,maxAgeMs);
        if(now()>=deadline){reset('expired');return false;}
        finish(f); clearExpiry();validUntil=deadline;
        const remaining=deadline-now();
        expiryTimer=setTimer(()=>reset('expired'),remaining);
        if(pollMs<remaining) pollTimer=setTimer(()=>{pollTimer=null;void refresh();},pollMs);
        publish({kind:'allowed',snapshot:{items:response.snapshot.items}});
        return true;
      } catch {
        if(flight===f)reset('unavailable');
        return false;
      }
    })();
    return f.promise;
  };
  return {
    start(value){
      scope=isText(value)?value:null;paused=false;
      reset(scope?'loading':'stopped');return refresh();
    },
    refresh,
    pause(){if(scope){paused=true;reset('paused');}},
    resume(){if(!scope || !paused)return Promise.resolve(false);paused=false;reset('loading');return refresh();},
    stop(){scope=null;paused=false;reset('stopped');}
  };
}

// Synthetic REST boundary with one trusted dependency for the current lease,
// session/binding/room authorization and snapshot in one atomic DB operation.
// This is NOT a deployed endpoint and DOES NOT authorize access to real data.
// Lease issuance/refresh/Telegram checks are deliberately separate. Never extend
// a lease here; never accept an entitlement or identity from caller JSON.
export function createFixtureRead({verifySession,readAuthorizedFixture,now,maxAgeMs}) {
  if(!positiveDuration(maxAgeMs)) throw new TypeError('Invalid freshness');
  return async input => {
    const {credential,room}=input??{};
    if(!isText(credential)||!isText(room)) return {kind:'denied'};
    const started=now();
    try {
      const verified=await verifySession(credential);
      if(!verified || !isText(verified.subject) || !isText(verified.telegramId) ||
        !isText(verified.sessionId) || !Number.isFinite(verified.expiresAt) ||
        now()>=verified.expiresAt) return {kind:'denied'};
      if(now()>=started+maxAgeMs)return {kind:'unavailable'};
      // Room is merely a selection; the trusted dependency must recheck the
      // current session, identity binding, authoritative lease (including policy
      // generation) and room membership in the same operation before reading.
      // It may return null on denial, but never perform a read based on stale
      // verification. No Telegram/network calls or lease renewal in this path.
      const result=await readAuthorizedFixture({verified:{subject:verified.subject,
        telegramId:verified.telegramId,sessionId:verified.sessionId,expiresAt:verified.expiresAt},room});
      if(result===null)return {kind:'denied'};
      if(!Number.isFinite(result?.validUntil))return {kind:'unavailable'};
      if(now()>=Math.min(result.validUntil,verified.expiresAt))return {kind:'denied'};
      const remaining=Math.min(started+maxAgeMs,verified.expiresAt,result.validUntil)-now();
      if(!isSnapshot(result.snapshot)||!positiveDuration(remaining))return {kind:'unavailable'};
      return {kind:'allowed',maxAgeMs:remaining,snapshot:{items:result.snapshot.items}};
    } catch {return {kind:'unavailable'};}
  };
}
