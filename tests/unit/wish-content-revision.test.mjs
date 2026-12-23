import test from "node:test";
import assert from "node:assert/strict";
import {changedContent,validContentRevision,rebaseContent,isContentAck,missingContentRevision} from "../../react-preview/src/wish-content-revision.ts";
import {readWishSnapshot,sameWishSnapshot,resolveWishChange} from "../../react-preview/src/wish-sync.ts";

const a="00000000-0000-4000-8000-000000000001", b="00000000-0000-4000-8000-000000000002";
const original={id:"wish",room_id:"room",text:"A",description:"",content_revision:a};
test("guard token reflects exact snapshot including ABA; partial event must not reuse token",()=>{
  assert.equal(readWishSnapshot([original],new Set())[0].content_revision,undefined); // inactive build discards metadata
  const base=readWishSnapshot([original],new Set(),{withContentRevision:true}), next=readWishSnapshot([{...original,content_revision:b}],new Set(),{withContentRevision:true});
  assert.equal(sameWishSnapshot(base,next),false);
  assert.deepEqual(resolveWishChange(base,{eventType:"UPDATE",new:{...original,content_revision:b}},false,false,{withContentRevision:true}),{kind:"replace",index:0,wish:next[0]});
  const partial=resolveWishChange(base,{eventType:"UPDATE",new:{...original,content_revision:undefined}},false,false,{withContentRevision:true});
  assert.equal(partial.kind,"replace");assert.equal(partial.wish.content_revision,undefined);
});
test("explicit rebase adopts untouched partner text but preserves actual dirty draft including clearing description",()=>{
  const opened={text:"a",description:"b"};
  const current={text:"partner",description:"partner desc",content_revision:b};
  assert.equal(changedContent(opened,{text:"a",description:null}),true);
  assert.equal(changedContent({text:"a",description:null},{text:"a",description:""}),false);
  assert.deepEqual(rebaseContent(opened,{text:"a",description:""},current),{baseline:current,draft:{text:"partner",description:""}});
  assert.equal(rebaseContent(opened,{text:"mine"}, {...current,content_revision:"invalid"}),null);
});
test("ack verifies ID, room and new UUID; old/invalid/missing metadata are not success",()=>{
  for(const row of [null,{...original,id:"other",content_revision:b},{...original,room_id:"other",content_revision:b},original,{...original,content_revision:"invalid"}])
    assert.equal(isContentAck(row,"wish","room",a),false);
  assert.equal(isContentAck({...original,content_revision:b},"wish","room",a),true);
  assert.equal(validContentRevision(b),true);assert.equal(validContentRevision(null),false);
  assert.equal(missingContentRevision({code:"42703",message:"column content_revision does not exist"}),true);
  assert.equal(missingContentRevision({code:"42501",message:"content_revision"}),false);
});
