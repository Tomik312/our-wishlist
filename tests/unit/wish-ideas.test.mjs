import test from "node:test";
import assert from "node:assert/strict";
import { pickWishIdea } from "../../react-preview/src/wish-ideas.ts";

// Walk the entire session through the public entry point; no shared fixture catalog.
function drawAll(existing = [], first = []) {
  const seen = new Set(first);
  const drawn = [];
  for (let i = 0; i < 500; i++) {
    const title = pickWishIdea(existing, seen, () => 0);
    if (title === null) return drawn;
    assert.equal(typeof title, "string");
    assert.ok(title.trim().length > 0 && title.length <= 500);
    assert.ok(!seen.has(title), "an idea cannot repeat in the same session");
    seen.add(title);
    drawn.push(title);
  }
  assert.fail("generator did not stop after exhausting the catalog");
}

test("empty lists get a varied finite set without session repeats", () => {
  const ideas = drawAll();
  assert.ok(ideas.length >= 50);
  assert.notEqual(pickWishIdea([], [], () => 0), pickWishIdea([], [], () => 0.99999));
  assert.deepEqual(drawAll([], [ideas[0]]), ideas.slice(1));
});

test("existing and already-previewed titles are matched case-, spacing- and punctuation-insensitively", () => {
  const ideas = drawAll();
  const accent = ideas.find(title => title.includes("ё"));
  assert.ok(accent);
  const alternate = title => ("  " + title.replaceAll("ё", "е").toUpperCase().replaceAll(" ", "   ") + "! 💗");
  const existing = Object.freeze([alternate(ideas[0]), alternate(accent), "Моё собственное желание"]);
  const seen = Object.freeze([alternate(ideas.at(-1))]);
  const remaining = drawAll(existing, seen);
  assert.deepEqual(remaining, ideas.filter(title => ![ideas[0], accent, ideas.at(-1)].includes(title)));
});

test("existing wishes alone can exhaust the catalog; no random draw or reset on exhaustion", () => {
  const all = drawAll();
  const existing = Object.freeze(all.slice(0, -1));
  assert.equal(pickWishIdea(existing, [], () => 0.5), all.at(-1));
  assert.equal(pickWishIdea(existing, new Set([all.at(-1)]), () => assert.fail("no candidates")), null);
  assert.equal(pickWishIdea(all, [], () => assert.fail("all already saved")), null);
});

test("separate lists and generator sessions share no mutable history", () => {
  const random = () => 0;
  const first = pickWishIdea([], [], random);
  const history = new Set([first]);
  assert.notEqual(pickWishIdea([], history, random), first);
  assert.equal(pickWishIdea([], [], random), first);
  assert.deepEqual([...history], [first]);
});
