// Optional adapter for a separately configured private host. Importing it performs no I/O.
// This fixed destination cannot be supplied by a wish, URL query, storage value or request payload.
const endpoint = 'https://sjdypwutolbovmjkmcas.supabase.co/functions/v1/ourwishlist-owner-staging';
const actions = new Set(['draft.access','draft.save','draft.resume','draft.preview','editor.test.prepare','editor.test.cancel','editor.test.confirm','simulation.history']);
const unavailable = status => ({status,data:{error:'Unavailable'}});
export function createPrivateStageRequest({hostOrigin,permittedHostOrigin,publishableKey,getSessionProof,fetchImpl=globalThis.fetch}={}) {
  const enabled = typeof hostOrigin==='string' && /^https:\/\/[a-z0-9.-]+$/.test(hostOrigin)
    && permittedHostOrigin===hostOrigin && hostOrigin!=='https://tomik312.github.io'
    && typeof publishableKey==='string' && /^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
    && typeof getSessionProof==='function' && typeof fetchImpl==='function';
  const active = new Set();
  let closed = false;
  async function request(payload) {
    if (!enabled || closed) return unavailable(403);
    if (!payload || !actions.has(payload.action) || Object.hasOwn(payload,'initData')) return unavailable(400);
    const controller = new AbortController();active.add(controller);
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const proof=await getSessionProof();
      if (closed || controller.signal.aborted || typeof proof?.token!=='string' || !proof.token
          || typeof proof?.initData!=='string' || !proof.initData) return unavailable(401);
      const response=await fetchImpl(endpoint,{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,
        headers:{'content-type':'application/json',apikey:publishableKey,authorization:'Bearer '+proof.token},
        body:JSON.stringify({...payload,initData:proof.initData})
      });
      if (closed || controller.signal.aborted) return unavailable(401);
      if (response.status!==200) return unavailable(response.status);
      const data=await response.json();
      return closed||controller.signal.aborted?unavailable(401):{status:200,data};
    } catch {return unavailable(503)}
    finally {clearTimeout(timeout);active.delete(controller)}
  }
  request.close=()=>{closed=true;for(const c of active)c.abort();active.clear()};
  return request;
}
