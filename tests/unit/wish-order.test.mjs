import test from "node:test";
import assert from "node:assert/strict";
import { compareWishes, randomWishIds, pickWishId, summarizeWishes } from "../../react-preview/src/wish-order.ts";

const wish = (id, created_at, priority = 2, done = false) => ({ id, text: id, done, priority, created_at });
const same = "2026-01-01T10:00:00.123900Z";
const rows = [
  wish("c", "2026-01-01T10:00:00.123100Z", 3),
  wish("b", "2026-01-01T12:00:00.1239+02:00", 3),
  wish("a", same, 3),
  wish("d", "2026-01-01T10:00:00.124Z", 1),
  wish("e", "2026-01-01T10:00:01Z", 3, true)
];
const ids = rows => rows.map(w => w.id);
const orders = {
  "priority-first": ["a", "b", "c", "d", "e"],
  newest: ["e", "d", "a", "b", "c"],
  oldest: ["c", "a", "b", "d", "e"],
  "active-first": ["c", "a", "b", "d", "e"],
  "done-first": ["e", "c", "a", "b", "d"]
};

test("all five sort modes order equal milliseconds by precise instant, then by ID", () => {
  for (const [mode, expected] of Object.entries(orders)) {
    for (const sequence of [rows, rows.toReversed()]) {
      assert.deepEqual(ids(sequence.toSorted((a, b) => compareWishes(a, b, mode))), expected, mode);
    }
  }
});

test("dashboard priority matches default list; recent excludes its winner and is deterministic", () => {
  for (const sequence of [rows.slice(0, 3), rows.slice(0, 3).reverse(), rows, rows.toReversed()]) {
    const summary = summarizeWishes(sequence);
    const sorted = sequence.toSorted((a, b) => compareWishes(a, b, "priority-first"));
    assert.equal(summary.priority?.id, "a");
    assert.equal(summary.priority?.id, sorted[0].id);
    assert.deepEqual(ids(summary.recent), sequence.length === 3 ? ["b", "c"] : ["e", "d"]);
    assert.equal(summary.total, sequence.length);
    assert.equal(summary.completed, sequence.length === 3 ? 0 : 1);
  }
  assert.equal(summarizeWishes([rows[4]]).priority, undefined);
  assert.deepEqual(summarizeWishes([]).recent, []);
});

test("random selection is read-only, scoped to visible active wishes, and skips pending changes", () => {
  const view = Object.freeze([rows[1], rows[4], rows[2], rows[0]].map(row => Object.freeze({ ...row })));
  const pool = Object.freeze(randomWishIds(view, new Set(["c"])));
  assert.deepEqual(pool, ["b", "a"]);
  assert.equal(pickWishId(pool, () => 0), "b");
  assert.equal(pickWishId(pool, () => 0.99999), "a");
  assert.equal(pickWishId(randomWishIds([rows[4]], new Set()), () => assert.fail()), undefined);
  assert.deepEqual(view.map(wish => wish.id), ["b", "e", "a", "c"]);
});

test("timestamps missing or invalid keep the epoch fallback", () => {
  const values = [wish("b", null), wish("a", "broken"), wish("c", "1970-01-01T00:00:00.000001Z")];
  assert.deepEqual(ids(values.toSorted((a, b) => compareWishes(a, b, "newest"))), ["c", "a", "b"]);
});
