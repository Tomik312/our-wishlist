import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import * as profile from '../src/server/verify-profile.mjs';
const {verifyTelegramProfile,profileProofFailureReason}=profile;

const NOW=1800000000, CLIENT='123456789', NONCE='a'.repeat(64);
const ISSUER='https://oauth.telegram.org', JWKS=ISSUER+'/.well-known/jwks.json';
const challenge={nonce:NONCE, issuedAt:NOW-10, expiresAt:NOW+170};
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const other=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'k1',alg:'RS256',use:'sig'};
const header={alg:'RS256',kid:'k1',typ:'JWT'};
const claims={iss:ISSUER,aud:CLIENT,nonce:NONCE,iat:NOW-1,exp:NOW+3000,
 sub:'opaque-subject-987',id:987654321,name:'Never returned',preferred_username:'never_returned',given_name:'Extra',picture:'https://example.invalid/test'};
const enc=s=>Buffer.from(s).toString('base64url');
function jwt(p=claims,h=header,key=privateKey){
 const a=enc(typeof h==='string'?h:JSON.stringify(h)), b=enc(typeof p==='string'?p:JSON.stringify(p));
 return a+'.'+b+'.'+sign('RSA-SHA256',Buffer.from(a+'.'+b),key).toString('base64url');
}
function fetchFixture(keys=[jwk]){
 return async (url,opt)=>{
  assert.equal(url,JWKS); assert.equal(opt.method,'GET'); assert.equal(opt.redirect,'error');
  assert.equal(opt.credentials,'omit'); assert.equal(opt.cache,'no-store'); assert.ok(opt.signal);
  return new Response(typeof keys==='string'?keys:JSON.stringify({keys}),{headers:{'content-type':'application/json'}});
 };
}
const run=(token=jwt(),c=challenge,o={})=>verifyTelegramProfile(token,CLIENT,c,{fetchImpl:fetchFixture(),now:()=>NOW,...o});
const denied=p=>assert.rejects(p,{message:'profile proof denied'});
test('returns only signed positive integer profile id, subject digest, and bounded expiry',async()=>{
 const actual=await run();
 assert.deepEqual(actual,{telegramUserId:claims.id,subjectDigest:createHash('sha256').update(claims.sub).digest('hex'),expiresAt:NOW+170});
});
test('rejects openid-only token, even when sub is numeric',()=>denied(run(jwt({...claims,id:undefined,sub:'987654321'}))));
for(const id of [0,-2,1.5,9007199254740992,null,true,{},[1]])test('rejects invalid numeric id '+JSON.stringify(id),()=>denied(run(jwt({...claims,id}))));
test('rejects rounded noninteger id spelling',()=>denied(run(jwt(JSON.stringify(claims).replace('"id":987654321','"id":987654321.00000000001')))));
for(const p of [
 {iss:'https://example.invalid'},{aud:['123456789']},{aud:123456789},{aud:'234567890'},
 {azp:'other'},{nonce:'b'.repeat(64)},{sub:''},{sub:'space separated'},{sub:'\ud800'},{iat:NOW+6},
 {iat:challenge.issuedAt-6},{iat:'1800000000'},{exp:NOW},{exp:NOW-1},{exp:NOW-2,iat:NOW-2},{nbf:NOW+1}
])test('rejects invalid claim '+JSON.stringify(p),()=>denied(run(jwt({...claims,...p}))));
test('rejects future or expired or oversized server challenge',async()=>{
 for(const c of [{...challenge,issuedAt:NOW+6},{...challenge,expiresAt:NOW},{...challenge,expiresAt:NOW+171},{...challenge,nonce:'short'},null])await denied(run(jwt(),c));
});
test('rejects wrong bot client configuration before contacting JWKS',async()=>{
 let fetched=0;
 await denied(verifyTelegramProfile(jwt(),123456789,challenge,{fetchImpl:()=>{fetched++;},now:()=>NOW}));
 assert.equal(fetched,0);
});
test('rejects wrong signature',()=>denied(run(jwt(claims,header,other.privateKey))));
test('rejects payload tampering',()=>{const [a,,s]=jwt().split('.');return denied(run(a+'.'+enc(JSON.stringify({...claims,id:5}))+'.'+s))});
for(const h of [{alg:'none',kid:'k1'},{alg:'HS256',kid:'k1'},{...header,jku:'https://example.invalid'},{...header,kid:'unknown'},{...header,crit:['x']}])test('rejects unsafe JWT header '+JSON.stringify(h),()=>denied(run(jwt(claims,h))));
test('rejects malformed/unpadded-incompatible/overlong token before JWKS access',async()=>{
 let fetched=0, opt={fetchImpl:()=>{fetched++;},now:()=>NOW};
 for(const value of [undefined,42,'x.y','x.y.z.extra','x'.repeat(17000)+'.y.z','xxx..z',jwt().replace('.','=.')])await denied(verifyTelegramProfile(value,CLIENT,challenge,opt));
 assert.equal(fetched,0);
});
test('rejects duplicates anywhere, including escaped key spellings',async()=>{
 const p=JSON.stringify(claims), h=JSON.stringify(header);
 for(const token of [
  jwt(p.replace('"id":987654321','"id":123,"id":987654321')),
  jwt(p.replace('"id":987654321','"id":123,"i\\u0064":987654321')),
  jwt(p.slice(0,-1)+',"extra":{"title":"a","title":"b"}}'),
  jwt(claims,h.replace('"alg":"RS256"','"alg":"none","alg":"RS256"')),
  jwt('{"iss":')
 ])await denied(run(token));
});
test('rejects invalid JWKS and duplicate ids/key members',async()=>{
 for(const keys of [[jwk,jwk],[{...jwk,alg:'HS256'}],[{...jwk,use:'enc'}],[{...jwk,d:'abc'}],
  [ {...jwk,key_ops:['sign','verify']} ],'{"keys":['+JSON.stringify(jwk).slice(0,-1)+',"kid":"k1"}]}',
  '{"keys":[],"keys":['+JSON.stringify(jwk)+']}', ' '.repeat(65537)])await denied(run(jwt(),challenge,{fetchImpl:fetchFixture(keys)}));
});
test('rejects JWKS fetch failure without exposing details',()=>denied(run(jwt(),challenge,{fetchImpl:async()=>{throw new Error('confidential diagnostic data')}})));
test('rejects if challenge expires while keys are fetched',()=>{let calls=0;return denied(run(jwt(),challenge,{now:()=>calls++?NOW+170:NOW}))});
test('rejects invalid raw UTF-8 in otherwise signed JSON payload',()=>{
 const a=enc(JSON.stringify(header)), p=Buffer.from(JSON.stringify({...claims,name:'INVALID'}));
 const at=p.indexOf('INVALID'), invalid=Buffer.concat([p.subarray(0,at),Buffer.from([0xc3,0x28]),p.subarray(at+7)]);
 const b=invalid.toString('base64url');
 const token=a+'.'+b+'.'+sign('RSA-SHA256',Buffer.from(a+'.'+b),privateKey).toString('base64url');
 return denied(run(token));
});
test('rejects redirected or oversized JWKS response',async()=>{
 const redirected=new Response(JSON.stringify({keys:[jwk]}));
 Object.defineProperty(redirected,'redirected',{value:true});
 const large=new Response(JSON.stringify({keys:[jwk]}),{headers:{'content-length':'65537'}});
 for(const response of [redirected,large])await denied(run(jwt(),challenge,{fetchImpl:async()=>response}));
});

const reason=async(p,expected)=>assert.rejects(p,e=>{
 assert.equal(e.message,'profile proof denied');
 assert.equal(profileProofFailureReason(e),expected);
 assert.equal(e.reason,expected);
 assert.equal(Object.keys(e).length,0);
 return true;
});
test('diagnostic reasons for signed claims, never values',async()=>{
 for(const [changes,expected] of [
  [{iss:'https://wrong.invalid'},'issuer'],[{aud:'234567890'},'audience'],[{azp:'other'},'audience'],
  [{nonce:'wrong'},'nonce'],[{exp:NOW},'time'],[{iat:NOW+6},'time'],[{sub:'bad subject'},'subject'],
  [{id:undefined},'id_missing'],[{id:' 987654321'},'id_invalid'],[{id:null},'id_type'],[{id:0},'id_invalid'],
  [{id:-1},'id_invalid'],[{id:9007199254740992},'id_invalid']
 ])await reason(run(jwt({...claims,...changes})),expected);
});
test('claim-specific failure reason requires valid signature',async()=>{
 for(const changes of [{id:undefined},{id:'123'},{iss:'https://fake.invalid'},{nonce:'wrong'},{sub:''}])
  await reason(run(jwt({...claims,...changes},header,other.privateKey)),'signature');
});
test('diagnostic reasons distinguish format, header, key and transport without raw errors',async()=>{
 await reason(run('x.y'),'token_format');
 await reason(run(jwt(claims,{...header,alg:'none'})),'header');
 await reason(run(jwt(claims,{...header,kid:'unknown'})),'jwks_key');
 await reason(run(jwt(),challenge,{fetchImpl:async()=>{throw new Error('confidential transport details')}}),'jwks_transport');
 await reason(run(jwt(),challenge,{fetchImpl:fetchFixture('{"keys":oops}') }),'jwks_key');
 assert.equal(profileProofFailureReason(new Error('external secret')),'internal_error');
 assert.equal(profileProofFailureReason({reason:'id_missing'}),'internal_error');
});

test('accepts only canonical signed ASCII decimal id strings and returns number',async()=>{
 for(const id of ['987654321','1','9007199254740991']){
  assert.equal((await run(jwt({...claims,id}))).telegramUserId,Number(id));
 }
 assert.equal((await run(jwt({...claims,id:Number.MAX_SAFE_INTEGER}))).telegramUserId,Number.MAX_SAFE_INTEGER);
});
test('rejects malformed, noncanonical and overflowing decimal id strings',async()=>{
 for(const id of ['','0','00','01','+1','-1',' 1','1 ','1\n','1.0','1e2','９','١','9007199254740992','99999999999999999999','NaN','1/0','1\u0000'])
  await reason(run(jwt({...claims,id})),'id_invalid');
 const escaped=JSON.stringify({...claims,id:'1'}).replace('"id":"1"','"id":"\\u0031"');
 await reason(run(jwt(escaped)),'id_invalid');
});
test('a forged token with a canonical string id cannot pass verification',()=>reason(run(jwt({...claims,id:'987654321'},header,other.privateKey)),'signature'));
