import assert from "node:assert/strict";
import test from "node:test";
import {registerFixture, gate} from "./register-fixture.mjs";

const devices = (...users) => users.map(user_id => ({user_id, telegram_id: 1}));
const room = (user_id, room_id) => ({user_id, room_id});
const profile = (active_room_id = "one") => [{user_id: "phone", telegram_id: 1, active_room_id}];
const ids = result => result.data.rooms.map(r => r.room_id).sort();

test("returning device does not write already existing memberships; missing ones alone are mirrored", async () => {
  const f = registerFixture({devices: devices("phone", "pc"), profiles: profile(), memberships: [room("phone", "one"), room("pc", "one"), room("unrelated", "private")]});
  assert.deepEqual((await f.call("phone")).data, {ok: true, displayName: "phone", canonicalUserId: "phone", activeRoomId: "one", rooms: [{room_id: "one"}]});
  assert.equal(f.history.filter(q => q.op === "upsert").length, 0);
  f.memberships.push(room("pc", "two"));
  assert.deepEqual(ids(await f.call("phone")), ["one", "two"]);
  assert.deepEqual(f.history.filter(q => q.op === "upsert").flatMap(q => Array.from(q.values, v => ({...v}))), [room("phone", "two")]);
});

test("two new device registrations resolve the unique-profile race and preserve both memberships", {timeout: 3000}, async () => {
  const f = registerFixture({memberships: [room("phone", "one"), room("pc", "two")]});
  const both = gate(); let attempts = 0;
  f.before = async q => {
    if (q.table === "wishlist_profiles" && q.op === "insert") {
      if (++attempts === 2) both.resolve();
      await both.promise;
    }
  };
  const [a,b] = await Promise.all([f.call("phone"), f.call("pc")]);
  assert.equal(f.profiles.length, 1);
  assert.equal(a.data.canonicalUserId, b.data.canonicalUserId);
  for (const result of [a,b]) { assert.equal(result.status, 200); assert.deepEqual(ids(result), ["one", "two"]); }
});

test("a previously unlinked device joining while the profile refresh is pending is included", {timeout: 3000}, async () => {
  const f = registerFixture({devices: devices("phone"), profiles: profile("two"), memberships: [room("phone", "one"), room("old-desktop", "two")]});
  const hold = gate(), started = gate();
  f.before = async q => { if (q.op === "update" && q.values.display_name === "phone") { started.resolve(); await hold.promise; } };
  const first = f.call("phone");
  await started.promise;
  try { const other = await f.call("old-desktop"); assert.equal(other.status, 200); }
  finally { hold.resolve(); }
  const result = await first;
  assert.deepEqual(ids(result), ["one", "two"]); assert.equal(result.data.activeRoomId, "two");
});

test("final authorized membership read wins when a room disappears during registration", async () => {
  const f = registerFixture({devices: devices("phone"), profiles: profile(), memberships: [room("phone", "one")]});
  f.before = q => { if(q.table === "wishlist_members" && q.op === "select" && q.where[0][0] === "user_id" && q.single === false && q.cols === "room_id" && f.history.filter(p => p.table === "wishlist_members").length > 1) f.memberships.splice(0); };
  const r = await f.call("phone");
  assert.deepEqual(ids(r), []); assert.equal(r.data.activeRoomId, null);
});

test("registration reports read and mirror failures rather than a partial successful room list", async () => {
  for (const fail of [q => q.op === "upsert", q => q.table === "wishlist_device_identities" && q.cols === "user_id", q => q.table === "wishlist_profiles" && q.op === "update", q => q.table === "wishlist_members" && q.cols === "room_id" && q.op === "select"]) {
    const f = registerFixture({devices: devices("phone", "pc"), profiles: profile(), memberships: [room("pc", "one")]});
    f.before = q => fail(q) ? {code: "fixture_db_unavailable"} : null;
    const result = await f.call("phone"); assert.equal(result.status, 500); assert.equal(result.data.rooms, undefined);
  }
});
