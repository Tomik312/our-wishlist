import {test} from 'node:test';
import assert from 'node:assert/strict';
let create;try{({createPrivateStageRequest:create}=await import('../candidate/transport.mjs'))}catch{}
test('private staging transport sends only approved actions to the fixed destination and never follows redirects',async()=>{
 assert.equal(typeof create,'function','transport absent');const calls=[];const origin='https://owner-fixture.invalid';
 const config={hostOrigin:origin,permittedHostOrigin:origin,publishableKey:'sb_publishable_fixture',getSessionProof:async()=>({token:'fixture-only',initData:'fixture-only'}),
 fetchImpl:async(url,opts)=>{calls.push({url,opts});return Response.json({editor:'draft-only'})}};
 const fn=create(config);assert.equal(calls.length,0);assert.equal((await fn({action:'send'})).status,400);
 assert.equal((await fn({action:'draft.access',initData:'override'})).status,400);assert.equal((await fn({action:'draft.access'})).status,200);
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://sjdypwutolbovmjkmcas.supabase.co/functions/v1/ourwishlist-owner-staging');assert.equal(calls[0].opts.redirect,'error');assert.equal(calls[0].opts.credentials,'omit');assert.equal(calls[0].opts.cache,'no-store');
 for(const c of [{...config,hostOrigin:'https://other.invalid'},{...config,hostOrigin:'https://tomik312.github.io',permittedHostOrigin:'https://tomik312.github.io'},{...config,publishableKey:'not-publishable'},{...config,getSessionProof:async()=>null}])assert.notEqual((await create(c)({action:'draft.access'})).status,200);
 assert.equal(calls.length,1);
});
