import test from "node:test";
import assert from "node:assert/strict";
import { readWishSnapshot, sameWishSnapshot, resolveWishChange, missingCompletionDateColumn } from "../../react-preview/src/wish-sync.ts";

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

test("completion date is opt-in, participates in equality, and is never copied from a prior completed cycle", () => {
  const date="2026-12-24T11:00:00+00:00", newer="2026-12-25T13:30:00+00:00";
  const record={...first,done:true,completed_at:date};
  const options={withCompletionDate:true};
  assert.equal(readWishSnapshot([record],new Set())[0].completed_at,undefined);
  const old=readWishSnapshot([record],new Set(),options);
  assert.equal(old[0].completed_at,date);
  assert.equal(sameWishSnapshot(old,readWishSnapshot([{...record,completed_at:newer}],new Set(),options)),false);
  assert.equal(resolveWishChange(old,{eventType:"UPDATE",new:{...record,completed_at:newer}},false,false,options).wish.completed_at,newer);
  assert.equal(resolveWishChange(old,{eventType:"UPDATE",new:{...first,done:true}},false,false,options).kind,"refresh");
  assert.equal(resolveWishChange(old,{eventType:"UPDATE",new:{...record,done:false}},false,false,options).wish.completed_at,null);
  assert.equal(resolveWishChange([], {eventType:"INSERT",new:record},false,false,options).wish.completed_at,date);
  assert.equal(resolveWishChange([], {eventType:"INSERT",new:record}).wish.completed_at,undefined);
  assert.equal(readWishSnapshot([{...record,done:false}],new Set(),options)[0].completed_at,null);
  assert.equal(readWishSnapshot([{...first,done:true}],new Set(),options)[0].completed_at,null);
});
test("date fallback handles only known missing column errors", () => {
  for (const code of ["42703","PGRST204"]) assert.equal(missingCompletionDateColumn({code,message:"column completed_at does not exist"}),true);
  assert.equal(missingCompletionDateColumn({code:"42501",message:"completed_at denied"}),false);
  assert.equal(missingCompletionDateColumn({code:"42703",message:"category_id missing"}),false);
  assert.equal(missingCompletionDateColumn({message:"Failed to fetch completed_at"}),false);
});
