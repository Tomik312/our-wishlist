import test from "node:test";
import assert from "node:assert/strict";
import { readWishSnapshot, sameWishSnapshot, resolveWishChange } from "../../react-preview/src/wish-sync.ts";

const first = { id: "a", text: "Ужин", done: false, priority: "3", created_at: "2026-12-20T14:00:00Z" };
const second = { id: "b", text: "Кино", done: true, description: "В субботу", priority: 1 };

test("snapshots preserve server order, normalize wire fields, and exclude pending deletes", () => {
  const snapshot = readWishSnapshot([second, first], new Set(["b"]));
  assert.deepEqual(snapshot, [{
    id: "a", text: "Ужин", done: false, priority: 3, url: null, description: "", created_at: first.created_at
  }]);
  assert.deepEqual(readWishSnapshot(null, new Set()), []);
  const rows = readWishSnapshot([second, { ...first, priority: 9 }], new Set());
  assert.deepEqual(rows.map(row => row.id), ["b", "a"]);
  assert.equal(rows[1].priority, 2);
  assert.equal(rows[0].created_at, null);
  assert.equal(sameWishSnapshot(rows, rows.map(row => ({ ...row }))), true);
  assert.equal(sameWishSnapshot(rows, rows.slice().reverse()), false);
  assert.equal(sameWishSnapshot(rows, [rows[0], { ...rows[1], url: "https://example.com" }]), false);
});

test("realtime echoes preserve timestamps; changed fields identify the correct replacement", () => {
  const wishes = readWishSnapshot([second, first], new Set());
  const partialTimestamp = { ...first, created_at: null };
  assert.deepEqual(resolveWishChange(wishes, { eventType: "UPDATE", new: partialTimestamp }), { kind: "unchanged" });
  const result = resolveWishChange(wishes, { eventType: "UPDATE", new: { ...partialTimestamp, done: true } });
  assert.deepEqual(result, { kind: "replace", index: 1, wish: { ...wishes[1], done: true } });
  assert.equal(wishes[1].done, false);
  assert.deepEqual(resolveWishChange([], { eventType: "INSERT", new: first }), { kind: "append", wish: wishes[1] });
});

test("deletes only need the old ID and unresolved events request a fresh snapshot", () => {
  assert.deepEqual(resolveWishChange([], { eventType: "DELETE", old: { id: "a" } }), { kind: "delete", id: "a" });
  for (const payload of [null, { eventType: "DELETE", old: {} }, { eventType: "UPDATE", new: first }, { eventType: "INSERT", new: null }]) {
    assert.deepEqual(resolveWishChange([], payload), { kind: "refresh" });
  }
});

test("optional wire values retain null and zero; missing or disabled fields stay absent", () => {
  const values = { planned_for: null, estimated_price_kopecks: 0, category_id: null };
  const full = { ...first, ...values };
  for (const withCategory of [true, false]) for (const withPlans of [true, false]) {
    for (const withPrice of [true, false]) {
      const flags = { category_id: withCategory, planned_for: withPlans, estimated_price_kopecks: withPrice };
      const change = resolveWishChange([], {eventType: "INSERT", new: full}, withCategory, withPlans, {withPrice});
      assert.equal(change.kind, "append");
      for (const [field, enabled] of Object.entries(flags)) {
        assert.equal(Object.hasOwn(change.wish, field), enabled, field);
        if (enabled) assert.equal(change.wish[field], values[field]);
      }
    }
  }
  const [present, absent] = readWishSnapshot([full, second], new Set());
  for (const [field, value] of Object.entries(values)) {
    assert.equal(present[field], value);
    assert.equal(Object.hasOwn(absent, field), false);
  }
});
