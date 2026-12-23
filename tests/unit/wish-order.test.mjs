import test from "node:test";
import assert from "node:assert/strict";
import { compareWishes, summarizeWishes } from "../../react-preview/src/wish-order.ts";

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

test("the shelf contains two actual top-priority active wishes; recents exclude both", () => {
  for (const sequence of [rows.slice(0, 3), rows.slice(0, 3).reverse(), rows, rows.toReversed()]) {
    const summary = summarizeWishes(sequence);
    assert.deepEqual(ids(summary.featured), ["a", "b"]);
    assert.deepEqual(ids(summary.recent), sequence.length === 3 ? ["c"] : ["e", "d"]);
    assert.equal(summary.total, sequence.length);
    assert.equal(summary.completed, sequence.length === 3 ? 0 : 1);
  }
  for (const single of [[], [rows[4]], [rows[3]], [rows[1]]]) {
    const s = summarizeWishes(single);
    assert.deepEqual(ids(s.featured), single[0] === rows[1] ? ["b"] : []);
    assert.deepEqual(ids(s.recent), single[0] && single[0] !== rows[1] ? [single[0].id] : []);
  }
  const many = Array.from({length:100}, (_,i) => wish(String(i).padStart(3,"0"), new Date(1700000000000 + i).toISOString(), i > 50 ? 3 : 1, i % 3 === 0));
  const s = summarizeWishes(many);
  assert.deepEqual(ids(s.featured), ["098", "097"]);
  assert.deepEqual(ids(s.recent), ["099", "096"]);
  assert.equal(s.completed, 34);
});

test("timestamps missing or invalid keep the epoch fallback", () => {
  const values = [wish("b", null), wish("a", "broken"), wish("c", "1970-01-01T00:00:00.000001Z")];
  assert.deepEqual(ids(values.toSorted((a, b) => compareWishes(a, b, "newest"))), ["c", "a", "b"]);
});
