// Isolated contract, not shipped in the app. No network, logging or storage adapters.
// Integrating caller supplies canonical actor only AFTER the existing authenticated binding succeeds.
const topics = new Set(['bug', 'idea', 'usability']);
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function content(topic, input) {
  const message = typeof input === 'string' ? input.trim() : '';
  if (!topics.has(topic) || message.length === 0 || message.length > 1500) return null;
  return {topic, message};
}

// Mount one per support form. Caller supplies an opaque session scope, not a Telegram ID.
// Nothing persists after reload; this intentionally does not promise deduplication across reloads.
export function createDraftIntent(newId = () => crypto.randomUUID()) {
  let current;
  return {
    prepare(scope, topic, input) {
      const body = content(topic, input);
      if (typeof scope !== 'string' || !scope || !body) throw TypeError('Invalid draft');
      if (!current || current.scope !== scope || current.topic !== topic || current.message !== body.message) {
        const id = newId();
        if (typeof id !== 'string' || !uuid4.test(id)) throw TypeError('Invalid operation ID');
        current = {scope, id, ...body};
      }
      return {id:current.id, ...body};
    },
    acknowledge(id) { if (current?.id === id) current = undefined; },
    discard() { current = undefined; }
  };
}

export function createSupportHandler({tagKey, admit, attempt, acknowledge}) {
  const result = (status,state) => ({status,state});
  const unknown = () => result(202,'unconfirmed');
  return async (authenticatedActor, body) => {
    if (!Number.isSafeInteger(authenticatedActor) || authenticatedActor <= 0) return result(403,'not_allowed');
    const payload = content(body?.topic,body?.message);
    if (!payload || typeof body?.id !== 'string' || !uuid4.test(body.id)) return result(400,'invalid');
    const id = body.id.toLowerCase();
    let decision,tag;
    try {
      // Bind the receipt to the exact normalized content; no raw text or guessable
      // unsalted content hashes in the receipt. The secret never reaches the client.
      const bytes = new TextEncoder().encode(JSON.stringify(['owl/support/v1',authenticatedActor,id,payload.topic,payload.message]));
      const digest = await crypto.subtle.sign('HMAC',tagKey,bytes);
      tag = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
      // This call MUST resolve only after the admission transaction commits.
      decision = await admit(authenticatedActor,id,tag);
    } catch { return result(503,'unavailable'); }
    switch (decision?.decision) {
      case 'limited': {
        const seconds = decision.retry_seconds;
        return Number.isSafeInteger(seconds) && seconds>0
          ? {status:429,state:'limited',retrySeconds:seconds} : result(503,'unavailable');
      }
      case 'conflict': return result(409,'intent_conflict');
      case 'acknowledged': return result(200,'acknowledged');
      case 'unconfirmed': return unknown();
      case 'new': break;
      default: return result(503,'unavailable');
    }
    try {
      if (await attempt(payload) !== true) return unknown();
      return await acknowledge(authenticatedActor,id,tag) === true ? result(200,'acknowledged') : unknown();
    } catch { return unknown(); }
  };
}

// Call after the normal Edge session/identity check; merge the application's
// existing origin policy outside this helper. Never expose a raw transport error.
export function toSupportResponse(result) {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  if (result.status===429) headers['Retry-After'] = String(result.retrySeconds);
  return new Response(JSON.stringify({state:result.state}),{status:result.status,headers});
}
