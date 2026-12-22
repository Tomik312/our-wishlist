import assert from "node:assert/strict";
import test from "node:test";
import {gate, registerFixture} from "./register-fixture.mjs";

function setup(previous) {
  return registerFixture({devices: ["desktop", "phone"].map(user_id => ({user_id, telegram_id: 1})),
    profiles: [{user_id: "desktop", telegram_id: 1, active_room_id: previous}],
    memberships: ["desktop", "phone"].flatMap(user_id => ["old", "new"].map(room_id => ({user_id, room_id})))});
}

for (const previous of [null, "room-no-longer-in-account"]) {
  test(`saved device choice cannot overwrite an explicit selection on another device (previous: ${previous})`, {timeout: 3000}, async () => {
    const f = setup(previous); const reached = gate(), release = gate();
    f.before = async q => { if (q.op === "update" && q.values.active_room_id === "old") { reached.resolve(); await release.promise; } };
    const restoring = f.call("phone", 1, {activeRoomId: "old"});
    await reached.promise;
    try {
      const explicit = await f.call("desktop", 1, {action: "set_active_room", roomId: "new"});
      assert.equal(explicit.status, 200); assert.equal(explicit.data.activeRoomId, "new");
    } finally { release.resolve(); }
    const result = await restoring;
    assert.equal(result.status, 200); assert.equal(result.data.activeRoomId, "new");
    assert.equal(f.profiles[0].active_room_id, "new");
  });
}

test("single-device registration still initializes a missing or obsolete active room", async () => {
  for (const previous of [null, "obsolete"]) {
    const f = setup(previous); const result = await f.call("phone", 1, {activeRoomId: "old"});
    assert.equal(result.status, 200); assert.equal(result.data.activeRoomId, "old");
    assert.equal(f.profiles[0].active_room_id, "old");
  }
});

test("a competing preference change cannot return a removed room or a fabricated successful write", async () => {
  for (const failRefresh of [false, true]) {
    const f = setup(null);
    f.before = q => {
      if (q.op === "update" && q.values.active_room_id === "old") f.profiles[0].active_room_id = "no-longer-available";
      if (failRefresh && q.op === "select" && q.table === "wishlist_profiles" && q.cols === "active_room_id") return {code: "fixture_db_unavailable"};
    };
    const result = await f.call("phone", 1, {activeRoomId: "old"});
    assert.equal(result.status, failRefresh ? 500 : 200);
    if (!failRefresh) assert.equal(result.data.activeRoomId, null);
    assert.equal(f.profiles[0].active_room_id, "no-longer-available");
  }
});
