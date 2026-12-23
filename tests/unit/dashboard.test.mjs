import test from "node:test";
import assert from "node:assert/strict";
import { subscribeDashboard, updateDashboard } from "../../react-preview/src/dashboard.ts";

test("dashboard publishes changed text, order and counts, not equivalent snapshots", () => {
  let commits = 0;
  const unsubscribe = subscribeDashboard(() => { commits += 1; });
  try {
    const a = { id: "a", text: "Первая мечта" };
    const b = { id: "b", text: "Вторая мечта" };
    const state = { total: 2, completed: 0, featured: [a], recent: [b] };
    updateDashboard(state);
    assert.equal(commits, 1);
    for (let i = 0; i < 10; i += 1) {
      updateDashboard({ ...state, featured: [{ ...a }], recent: [{ ...b }] });
    }
    assert.equal(commits, 1);

    a.text = "Изменённая мечта";
    updateDashboard(state);
    assert.equal(commits, 2);
    a.text = "Первая мечта";
    updateDashboard(state);
    assert.equal(commits, 3);
    updateDashboard({ ...state, recent: [b, a] });
    assert.equal(commits, 4);
    updateDashboard({ ...state, recent: [b, a], completed: 1 });
    assert.equal(commits, 5);
    a.planned_for = "2026-12-25";
    updateDashboard({ ...state, recent: [b, a], completed: 1 });
    assert.equal(commits, 6);
    updateDashboard({ total: 0, completed: 0, featured: [], recent: [] });
    assert.equal(commits, 7);
  } finally { unsubscribe(); }
});
