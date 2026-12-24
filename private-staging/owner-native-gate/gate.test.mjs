import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign,verify} from 'node:crypto';
import {createNativeGateHandler,nativeGateConfigFromEnv} from './gate.mjs';
const stage='https://sjdypwutolbovmjkmcas.supabase.co',origin='https://ourwishlist-private-staging.vercel.app',issuer=stage+'/auth/v1';
const project='prj_zE4w3PyeooyHupF81bMqxqhCf7Gl', t=1760000000;
const uid=randomUUID(),identity=randomUUID(),session=randomUUID(),actor=randomUUID(),subject='opaque:subject-'+randomUUID();
const audience='8123456789',serviceKey='sb_secret_'+randomUUID(),publishableKey='sb_publishable_'+randomUUID();
const config={stageOrigin:origin,stageUrl:stage,enabled:true,platformProtectionVerified:true,candidateUid:uid,candidateIdentityId:identity,actor,audience,serviceKey,publishableKey};
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const hash=s=>createHash('sha256').update(s).digest('hex');
const baseClaims={iss:issuer,aud:'authenticated',role:'authenticated',sub:uid,session_id:session,is_anonymous:false,amr:[{method:'oauth',timestamp:t-5}],iat:t-5,exp:t+595};
const nativeIdentity={identity_id:identity,id:subject,user_id:uid,provider:'custom:telegram-owner'};
const nativeUser={id:uid,role:'authenticated',aud:'authenticated',is_anonymous:false,identities:[nativeIdentity],user_metadata:{owner:true},app_metadata:{role:'owner'}};
const segment=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims={},header={}){const data=segment({alg:'RS256',typ:'JWT',...header})+'.'+segment({...baseClaims,...claims});return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url')}
const userResponse=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
function fixture(options={}){
 const calls=[];let current=t;
 // Simulated Auth boundary verifies signatures; no real project URL ever fetched.
 const fetchImpl=async(url,o)=>{
  assert.equal(o.redirect,'error');assert.equal(o.cache,'no-store');calls.push({url,method:o.method,headers:o.headers,body:o.body});
  if(url===issuer+'/user'){
   assert.equal(o.method,'GET');assert.equal(o.headers.apikey,publishableKey);assert.equal(o.body,undefined);
   const bearer=o.headers.authorization.slice(7),[a,b,s]=bearer.split('.');
   if(!verify('RSA-SHA256',Buffer.from(a+'.'+b),publicKey,Buffer.from(s,'base64url')))return new Response('{}',{status:401});
   if(options.authError)throw Error('fixture unavailability');
   if(options.authResponse)return options.authResponse();
   if(options.expireAfterAuth)current=t+1000;
   return userResponse(options.user??nativeUser);
  }
  assert.ok([stage+'/rest/v1/rpc/owner_native_gate_observe',stage+'/rest/v1/rpc/owner_native_gate_probe'].includes(url),'only fixed RPC endpoints');
  assert.equal(o.method,'POST');assert.equal(o.headers.apikey,serviceKey);assert.equal(o.headers.authorization,undefined);
  if(options.rpcError)throw Error('fixture database unavailability');
  if(options.expireAfterRPC)current=t+1000;
  return options.rpcResponse?options.rpcResponse():userResponse(Object.hasOwn(options,'allowed')?options.allowed:false);
 };
 return {calls,handle:createNativeGateHandler(options.config??config,{fetchImpl,now:()=>current})};
}
function request(op='probe',options={}){
 const headers={origin,'sec-fetch-site':'same-origin','x-owl-request':'1','content-type':'application/json',authorization:'Bearer '+token(),...options.headers};
 return new Request(options.url??origin+'/api/owner-native-gate/'+op,{method:options.method??'POST',headers,body:options.method==='GET'?undefined:options.body??'{}'});
}
async function denied(f,req=request(),status=403,expectedCalls){const r=await f.handle(req);assert.equal(r.status,status);assert.deepEqual(await r.json(),{ok:false});assert.match(r.headers.get('cache-control'),/no-store/);if(expectedCalls!==undefined)assert.equal(f.calls.length,expectedCalls)}

test('deny all without explicit isolated project config, key classes and independent actor',async()=>{
 for(const c of [{enabled:false},{platformProtectionVerified:false},{stageUrl:'https://other.invalid'},{stageOrigin:'https://other.invalid'},{actor:uid},{actor:identity},{actor:''},{serviceKey:publishableKey},{publishableKey:serviceKey},{audience:'0001'}])await denied(fixture({config:{...config,...c}}),request(),503,0);
 const env={OWL_NATIVE_GATE_ENABLED:'1',OWL_STAGE_PROTECTION_VERIFIED:'1',VERCEL_PROJECT_ID:'other'};assert.equal(nativeGateConfigFromEnv(env).platformProtectionVerified,false);
 assert.equal(nativeGateConfigFromEnv({...env,VERCEL_PROJECT_ID:project}).platformProtectionVerified,true);
});
test('only two canonical POST diagnostics: not enrollment, panel action, redirects or cross-site',async()=>{
 for(const op of ['activate','draft.access','simulation.history','send','operator_prepare'])await denied(fixture(),request(op),404,0);
 await denied(fixture(),request('probe',{method:'GET'}),405,0);
 for(const url of [origin+'/api/owner-native-gate/probe?x=1','https://other.invalid/api/owner-native-gate/probe'])await denied(fixture(),request('probe',{url}),404,0);
 for(const headers of [{origin:'https://other.invalid'},{'sec-fetch-site':'cross-site'},{'x-owl-request':'0'},{'content-type':'text/plain'}])await denied(fixture(),request('probe',{headers}),403,0);
});
test('reject client-submitted role, actor, identity and unexpected body',async()=>{
 for(const body of ['{"actor":"fake"}','{"admin":true}','{"session_id":"fake"}','{"action":"draft.access"}','{"id":1,"id":2}','[]',' '.repeat(65)])await denied(fixture(),request('probe',{body}),403,0);
});
test('reject malformed, stale, anonymous, wrong issuer/audience/role/session claims before network',async()=>{
 for(const claims of [{iss:'https://other.invalid/auth/v1'},{aud:['authenticated','other']},{aud:'anon'},{role:'service_role'},{is_anonymous:true},{sub:randomUUID()},{session_id:null},{session_id:actor},{session_id:'not-uuid'},{client_id:'delegated'},{amr:null},{amr:[{method:'password',timestamp:t-5}]},{amr:[{method:'otp',timestamp:t-5}]},{amr:[{method:'oauth',timestamp:t-601}]},{amr:[{method:'oauth',timestamp:t-5},{method:'password',timestamp:t-5}]},{iat:t-601},{iat:t+6},{exp:t},{exp:t+4000},{nbf:t+1}])await denied(fixture(),request('probe',{headers:{authorization:'Bearer '+token(claims)}}),403,0);
 for(const h of ['','Bearer abc.def.ghi','bearer '+token(),'Bearer '+token({}, {alg:'none'})])await denied(fixture(),request('probe',{headers:{authorization:h}}),403,0);
});
test('Auth signs actual bearer, no fallback to client metadata, invalid signature never reaches DB',async()=>{
 const [a,b,s]=token().split('.');const forged=a+'.'+b+'.'+(s[0]==='a'?'b':'a')+s.slice(1);
 await denied(fixture({allowed:true}),request('probe',{headers:{authorization:'Bearer '+forged}}),403,1);
 for(const user of [{...nativeUser,id:randomUUID()},{...nativeUser,role:'anon'},{...nativeUser,is_anonymous:true},{...nativeUser,identities:[]},{...nativeUser,identities:[nativeIdentity,{...nativeIdentity,identity_id:randomUUID()}]},{...nativeUser,identities:[{...nativeIdentity,identity_id:randomUUID()}]},{...nativeUser,identities:[{...nativeIdentity,user_id:randomUUID()}]},{...nativeUser,identities:[{...nativeIdentity,provider:'telegram'}]},{...nativeUser,identities:[{...nativeIdentity,id:123}]},{...nativeUser,identities:[{...nativeIdentity,id:'bad subject'}]}])await denied(fixture({user,allowed:true}),request(),403,1);
});
test('verified opaque identity and separate actor/session are sent only to service RPC; exact diagnostic response',async()=>{
 for(const op of ['observe','probe']){
  const f=fixture({allowed:true}); const r=await f.handle(request(op));assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,scope:op==='observe'?'session-evidence-only':'gate-diagnostic-only'});
  assert.equal(f.calls.length,2);assert.deepEqual(JSON.parse(f.calls[1].body),{p_uid:uid,p_identity_id:identity,p_session_id:session,p_actor:actor,p_digest:hash(subject),p_aud:audience,p_iat:t-5,p_exp:t+595});
  assert.ok(!f.calls[1].body.includes(subject));assert.ok(!f.calls[1].body.includes(serviceKey));
 }
 const second=randomUUID(),f=fixture({allowed:false});await denied(f,request('probe',{headers:{authorization:'Bearer '+token({session_id:second})}}),403,2);
 assert.equal(JSON.parse(f.calls[1].body).p_session_id,second); // DB, not an account-wide fallback, is the final authority.
});
test('DB must return literal true, no truthy objects, unavailable Auth/DB, oversize or stale replies',async()=>{
 for(const value of [false,null,{}, {ok:true},'true',1])await denied(fixture({allowed:value}),request(),403,2);
 await denied(fixture({authError:true}),request(),403,1);await denied(fixture({rpcError:true}),request(),403,2);
 await denied(fixture({authResponse:()=>new Response('x'.repeat(65537))}),request(),403,1);
 await denied(fixture({rpcResponse:()=>new Response('x'.repeat(513))}),request(),403,2);
 await denied(fixture({authResponse:()=>new Response('{}',{status:302,headers:{location:'https://other.invalid'}})}),request(),403,1);
 await denied(fixture({rpcResponse:()=>new Response('{}',{status:302,headers:{location:'https://other.invalid'}})}),request(),403,2);
 await denied(fixture({expireAfterAuth:true,allowed:true}),request(),403,1);
 await denied(fixture({expireAfterRPC:true,allowed:true}),request(),403,2);
});
