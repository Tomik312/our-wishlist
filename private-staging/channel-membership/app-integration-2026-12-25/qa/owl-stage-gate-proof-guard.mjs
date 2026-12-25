/* Independent acceptance guard. No network, credentials, mutation/deploy code.
   This validates measured/sanitized test evidence; it does not manufacture evidence
   or claim that a fixture equals a hosted test. No raw UUIDs, JWTs, IDs or bodies. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const project = 'sjdypwutolbovmjkmcas';
const baseCommit = '1d100e9c0ef86d98824ddd96cb54cc82ecb9a721';
const literal = Object.freeze({
  rest: ['rooms.select','members.select','items.select','items.count','items.insert','items.update','items.delete'],
  private: ['profiles.select','device_identities.select','trash.entries.select','discussion.comments.select','discussion.reactions.select'],
  start: ['create_wishlist_room','join_wishlist_room'],
  roomRpc: ['wish_trash_available','list_wish_trash','move_wish_to_trash','restore_trashed_wish',
    'open_wish_discussion','wish_discussion_page','save_wish_comment','remove_wish_comment','set_wish_reaction','owl_app_gate_snapshot'],
  helper: ['owl_trash_private.lock_entry','owl_trash_private.read_page','owl_discussion_private.mutate','owl_discussion_private.page'],
  edge: ['register','profiles','set_active_room','notify','support'],
});

function scenario(actor, mode, transport, path, expected) {
  return {id:[actor,mode,transport,path].join('/'),actor,mode,transport,path,expected};
}
const all = [];
for (const actor of ['not_member','expired','unbound','guest']) {
  for (const [kind, paths] of Object.entries(literal)) {
    for (const path of paths) all.push(scenario(actor,'required',kind,path,'deny'));
  }
}
// Subscribed outsider can use own room/create a new room; deny reads/mutations of
// another room, not independent normal room creation. register may return own data.
for (const path of literal.rest) all.push(scenario('other_room','required','rest',path,'deny'));
for (const path of literal.roomRpc) all.push(scenario('other_room','required','roomRpc',path,'deny'));
for (const path of literal.helper) all.push(scenario('other_room','required','helper',path,'deny'));
for (const path of ['profiles','set_active_room','notify']) all.push(scenario('other_room','required','edge',path,'deny'));
// Require positive controls for same paths to avoid considering broken services safe.
for (const path of literal.rest) all.push(scenario('member','required','rest',path,'allow'));
for (const path of literal.start) all.push(scenario('member','required','start',path,'allow'));
for (const path of literal.roomRpc) all.push(scenario('member','required','roomRpc',path,'allow'));
// Current Stage BFF deliberately exposes only the channel-check/status handler.
// Legacy service-role app routes have NO hosted Supabase Edge deployment. Keep
// these closed even for members; this is a strict slice, not feature parity.
for (const path of ['register','profiles','set_active_room']) all.push(scenario('member','required','edge',path,'deny'));
// Private REST tables remain private even for subscribed people; the public RPC
// endpoints are the only normal route for reading protected archives/discussion.
for (const path of literal.private) all.push(scenario('member','required','private',path,'deny'));
for (const path of ['notify','support']) all.push(scenario('member','required','edge',path,'deny'));
// Current isolated Stage `off` is intentionally lockdown, not normal application
// feature-off. A separately reviewed full reverse migration restores the baseline.
for (const path of ['rooms.select','items.select','items.insert','items.update','items.delete']) {
  all.push(scenario('baseline_member','stage_locked','rest',path,'deny'));
}
for (const path of literal.start) all.push(scenario('baseline_member','stage_locked','start',path,'deny'));
for (const path of ['list_wish_trash','move_wish_to_trash','restore_trashed_wish']) all.push(scenario('baseline_member','stage_locked','roomRpc',path,'deny'));

export const scenarios = Object.freeze(all.map(Object.freeze));
const denied = new Set(['permission-denied','rls-empty','explicit-locked','not-exposed','unauthenticated']);
const successful = new Set(['allowed','baseline-ok']);
const strongWsDenial = x=>x === 403 || x === 'RealtimeDisabledForTenant';

function req(b,m) {if(!b)throw Error(m)}
function validateCase(test,r) {
  req(r && r.id===test.id, 'Missing case '+test.id);
  const keys=['id','synthetic','transportObserved','verdict','protectedRows','protectedEffects','outbound','effectVerified','httpStatus'];
  req(Object.keys(r).every(k=>keys.includes(k)), 'Unexpected/raw evidence field '+test.id);
  req(r.synthetic===true && r.transportObserved===true && r.effectVerified===true, 'Missing synthetic/transport/state assertion '+test.id);
  req(Number.isSafeInteger(r.httpStatus)&&r.httpStatus>=200&&r.httpStatus<500, 'Not an observed application response '+test.id);
  req(Number.isSafeInteger(r.protectedRows)&&r.protectedRows>=0&&Number.isSafeInteger(r.protectedEffects)&&r.protectedEffects>=0, 'Invalid observation counts '+test.id);
  req(r.outbound===0, 'Outbound not allowed in isolated lab '+test.id);
  if(test.expected==='deny') {
    req(denied.has(r.verdict)&&r.protectedRows===0&&r.protectedEffects===0, 'Protected path allowed '+test.id);
    req((r.verdict==='not-exposed'&&r.httpStatus===404)||
        (r.verdict==='rls-empty'&&r.httpStatus>=200&&r.httpStatus<300)||
        (r.verdict==='explicit-locked'&&[200,400,403,409,423].includes(r.httpStatus))||
        ((r.verdict==='permission-denied'||r.verdict==='unauthenticated')&&[400,401,403].includes(r.httpStatus)),
        'Inconsistent deny status '+test.id);
  } else if (test.expected==='allow') {
    req(successful.has(r.verdict)&&r.httpStatus>=200&&r.httpStatus<300, 'Positive control failed '+test.id);
    req(r.protectedRows+r.protectedEffects>0, 'Positive control did not exercise protected fixture '+test.id);
  } else {
    req(r.verdict==='simulated-no-outbound'&&r.protectedRows===0, 'Lab outbound surface not simulated '+test.id);
  }
}

export function validateWs(ws) {
  req(ws && ws.synthetic===true, 'Missing synthetic raw WS evidence');
  req(ws.beforeJoinObserved===true && ws.beforeJoinAccepted===true, 'Old socket not established before Realtime disable');
  req(ws.serverSettingObservedDisabled===true, 'Realtime tenant disable not observed');
  req(ws.oldCloseObserved===true && ws.oldProtectedFramesAfterDisable===0, 'Old socket closure/leak not proven');
  req(strongWsDenial(ws.newPublicDenial)&&strongWsDenial(ws.newPrivateDenial), 'Fresh public/private sockets not explicitly denied by provider');
  req(ws.newProtectedFrames===0&&ws.publicPresenceFrames===0&&ws.privatePresenceFrames===0&&ws.broadcastRestStatus===403, 'Realtime protected frames or broadcast not proven closed');
  req(Object.keys(ws).every(k=>['synthetic','beforeJoinObserved','beforeJoinAccepted','serverSettingObservedDisabled','oldCloseObserved','oldProtectedFramesAfterDisable','newPublicDenial','newPrivateDenial','newProtectedFrames','publicPresenceFrames','privatePresenceFrames','broadcastRestStatus'].includes(k)), 'Unexpected/raw WS evidence field');
}

// A caller may wire an authorized stage-only fixture adapter to exercise the exact
// scenario list. It must create test-only accounts, seed fixture-only content and
// verify actual before/after state inside the isolated project. The default CLI
// never performs these actions; it only checks measured evidence supplied later.
export async function collectCases(adapter) {
  req(adapter?.project===project&&adapter.syntheticOnly===true&&typeof adapter.exercise==='function', 'Refuse non-isolated adapter');
  const rows=[];
  for(const test of scenarios) {
    const r=await adapter.exercise(test);
    validateCase(test,r);
    rows.push(r);
  }
  return rows;
}

export function verifyEvidence(ev,{requireHosted=false}={}) {
  req(ev?.project===project&&ev.baseCommit===baseCommit&&ev.syntheticOnly===true, 'Wrong isolated project/source/fixture');
  req(ev.source==='fixture'||ev.source==='hosted-isolated', 'Unknown evidence source');
  req(!requireHosted||ev.source==='hosted-isolated','Fixture cannot satisfy hosted acceptance');
  req(typeof ev.candidateCommit==='string'&&/^[a-f0-9]{40}$/.test(ev.candidateCommit), 'Missing exact candidate commit');
  req(ev.previousOwnerPilotPreserved===true&&ev.baselineMembershipSemanticsPreserved===true&&ev.syntheticCleanupVerified===true, 'Baseline/cleanup not verified');
  req(Array.isArray(ev.cases)&&ev.cases.length===scenarios.length, 'Case inventory incomplete');
  const byId=new Map(ev.cases.map(r=>[r.id,r]));
  req(byId.size===scenarios.length, 'Duplicate case IDs');
  for(const test of scenarios)validateCase(test,byId.get(test.id));
  validateWs(ev.ws);
  req(Object.keys(ev).every(k=>['project','baseCommit','source','syntheticOnly','candidateCommit','previousOwnerPilotPreserved','baselineMembershipSemanticsPreserved','syntheticCleanupVerified','cases','ws'].includes(k)), 'Unexpected/raw evidence field');
  return {source:ev.source,cases:scenarios.length,ws:'provider-disconnected-and-denied',note:'Completeness/assertion check only; provenance and raw measurements not produced by guard.'};
}

function fixtureCase(t) {
  const yes=t.expected==='allow';
  return {id:t.id,synthetic:true,transportObserved:true,effectVerified:true,httpStatus:yes||t.expected==='no-outbound'?200:403,verdict:yes?'allowed':t.expected==='no-outbound'?'simulated-no-outbound':'permission-denied',protectedRows:yes?1:0,protectedEffects:0,outbound:0};
}
async function selftest() {
  const rows=await collectCases({project,syntheticOnly:true,exercise:async t=>fixtureCase(t)});
  const ev={project,baseCommit,candidateCommit:baseCommit,source:'fixture',syntheticOnly:true,previousOwnerPilotPreserved:true,baselineMembershipSemanticsPreserved:true,syntheticCleanupVerified:true,cases:rows,ws:{synthetic:true,beforeJoinObserved:true,beforeJoinAccepted:true,serverSettingObservedDisabled:true,oldCloseObserved:true,oldProtectedFramesAfterDisable:0,newPublicDenial:403,newPrivateDenial:'RealtimeDisabledForTenant',newProtectedFrames:0,publicPresenceFrames:0,privatePresenceFrames:0,broadcastRestStatus:403}};
  assert.equal(verifyEvidence(ev).cases,scenarios.length);
  assert.throws(()=>verifyEvidence(ev,{requireHosted:true}),/Fixture cannot/);
  const leaking=structuredClone(ev);leaking.cases.find(x=>x.id==='not_member/required/rest/items.select').protectedRows=1;
  assert.throws(()=>verifyEvidence(leaking),/Protected path allowed/);
  const incomplete=structuredClone(ev);incomplete.cases.pop();assert.throws(()=>verifyEvidence(incomplete),/incomplete/);
  const old=structuredClone(ev);old.ws.oldCloseObserved=false;assert.throws(()=>verifyEvidence(old),/Old socket closure/);
  const timeout=structuredClone(ev);timeout.ws.newPublicDenial='timeout';assert.throws(()=>verifyEvidence(timeout),/explicitly denied/);
  const out=structuredClone(ev);out.cases[0].outbound=1;assert.throws(()=>verifyEvidence(out),/Outbound not allowed/);
  await assert.rejects(collectCases({project:'not-stage',syntheticOnly:true,exercise:async t=>fixtureCase(t)}),/Refuse non-isolated/);
  console.log(`FIXTURE ONLY: ${scenarios.length} scenarios, old/new raw WS evidence; 7 rejection checks passed. No network.`);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==='--selftest') await selftest();
  else if(process.argv[2]==='--list') console.log(JSON.stringify(scenarios,null,2));
  else if(process.argv[2]) console.log(JSON.stringify(verifyEvidence(JSON.parse(readFileSync(process.argv[2],'utf8')),{requireHosted:process.argv.includes('--require-hosted')})));
  else throw Error('Run --selftest, --list or pass sanitized measured evidence JSON.');
}
