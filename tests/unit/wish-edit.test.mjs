import { test } from "node:test";
import assert from "node:assert/strict";
import { planWishEdit } from "../../react-preview/src/wish-edit.ts";

const initial = { text: "Пикник", description: "", url: null };
test("merges edits to different fields and normalizes optional cleared fields", () => {
  assert.deepEqual(planWishEdit(initial, { ...initial, text: "Поход" }, { ...initial, description: "С пледом" }),
    { kind: "update", patch: { text: "Поход" } });
  const withUrl = { ...initial, url: "https://example.test/a" };
  assert.deepEqual(planWishEdit(withUrl, { ...withUrl, url: "" }, withUrl), { kind: "update", patch: { url: null } });
});
test("conflicting field cancels the entire patch; exact convergence needs no write", () => {
  for (const field of ["text", "description", "url"]) {
    assert.deepEqual(planWishEdit(initial, { ...initial, text: "Моя прогулка", [field]: "Мой вариант" }, { ...initial, [field]: "Вариант партнёра" }),
      { kind: "conflict", field });
    const updated = { ...initial, [field]: "Совпадающий вариант" };
    assert.deepEqual(planWishEdit(initial, updated, updated), { kind: "unchanged" });
  }
});
