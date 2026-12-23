import test from "node:test";
import assert from "node:assert/strict";
import { readInviteEntry, buildInviteMessage, offerInvite } from "../../react-preview/src/room-invite.ts";

test("actual invitation round trips with code and exact bot; no truncation or joined-up tokens", () => {
  for(const code of ["0123ABCDEF","WISH123456","AB".repeat(32)]) {
    const message = buildInviteMessage(code);
    assert.ok(message.includes("https://t.me/OurWishlist812Bot\n"));
    assert.equal(readInviteEntry(message.replaceAll("\n","\r\n")),code);
    assert.equal(readInviteEntry(" "+code.toLowerCase()+" "),code);
  }
  for(const input of ["", "Код приглашения:\nABCD EF", "ABC-123", "A".repeat(129), "Привет\nABC123", "Код приглашения:\n"+"A".repeat(129)]) assert.equal(readInviteEntry(input),null);
});

test("sharing opens once; cancellation does not copy; fallback copies only intended payload", async () => {
  const calls = [], clipboard={writeText:async text=>{calls.push(text);}};
  assert.equal(await offerInvite("share","ABC",{share:async data=>calls.push(data.text),clipboard}),"none");
  assert.deepEqual(calls.splice(0),[buildInviteMessage("ABC")]);
  assert.equal(await offerInvite("share","ABC",{share:async()=>{throw {name:"AbortError"};},clipboard}),"none");
  assert.deepEqual(calls,[]);
  assert.equal(await offerInvite("share","ABC",{share:async()=>{throw Error("unsupported");},clipboard}),"copied-invite");
  assert.deepEqual(calls.splice(0),[buildInviteMessage("ABC")]);
  assert.equal(await offerInvite("copy","ABC",{clipboard}),"copied-code");
  assert.deepEqual(calls,["ABC"]);
});

test("unavailable clipboard offers manual text without retrying the rejected write",async()=>{
  let tries=0;
  const clipboard={writeText:async()=>{tries++;throw Error("denied");}};
  assert.equal(await offerInvite("share","ABC",{clipboard}),"manual-invite");
  assert.equal(tries,1);
  assert.equal(await offerInvite("copy","ABC",{}),"manual-code");
});
