import test from "node:test";
import assert from "node:assert/strict";
import { pickWishIdea, wishIdeaThemes } from "../../react-preview/src/wish-ideas.ts";

function exhaust(theme, existing = [], seen = new Set()) {
  const output = [];
  for (let n = 0; n < 128; n++) {
    const title = pickWishIdea(existing, seen, () => 0, theme);
    if (title === null) return output;
    assert.ok(!seen.has(title), "seen titles cannot repeat");
    seen.add(title); output.push(title);
  }
  assert.fail("generator did not exhaust a theme");
}

test("all original suggestions belong to a usable, named collection", () => {
  const all = exhaust("all");
  const parts = wishIdeaThemes.map(theme => exhaust(theme.id));
  assert.ok(all.length >= 64, "keep at least the original assortment");
  assert.ok(parts.every(titles => titles.length >= 5));
  assert.deepEqual(new Set(parts.flat()), new Set(all));
  assert.equal(new Set(wishIdeaThemes.map(theme => theme.id)).size, parts.length);
});

test("global history and owned titles remain excluded after switching collections", () => {
  const seen = new Set();
  const first = pickWishIdea([], seen, () => 0, "all");
  const theme = wishIdeaThemes.find(group => exhaust(group.id).includes(first));
  assert.ok(theme);
  seen.add(first);
  const own = [first, pickWishIdea([], seen, () => 0, theme.id)];
  const owned = own.map(title => title.toUpperCase() + "!!");
  const firstTheme = exhaust(theme.id, owned, seen);
  assert.ok(!firstTheme.includes(own[1]));
  assert.equal(pickWishIdea(owned, seen, () => assert.fail("theme exhausted"), theme.id), null);
  const other = exhaust("all", owned, seen);
  assert.ok(!other.includes(first) && !other.includes(own[1]));
  assert.ok(other.length > 10);
  assert.equal(pickWishIdea(owned, seen, () => assert.fail("catalog exhausted"), "all"), null);
});

test("distance collection offers eight distinct ideas for couples in different places", () => {
  assert.ok(wishIdeaThemes.some(({id, label}) => id === "distance" && label === "На расстоянии"));
  assert.equal(exhaust("distance").length, 8);
});

test("explicit review walks only eligible previews backwards and never resets the new pool", async () => {
  const { previousWishIdea } = await import("../../react-preview/src/wish-ideas.ts");
  const [a,b,c] = exhaust("kitchen"), [walk] = exhaust("walk");
  const seen = new Set([a,walk,b,c]);
  assert.equal(previousWishIdea([b.toUpperCase()+"!!"], seen, c, "kitchen"), a);
  assert.equal(previousWishIdea([], seen, a, "kitchen"), null);
  assert.equal(previousWishIdea([], seen, "", "kitchen"), c);
  assert.equal(previousWishIdea([], seen, "", "all"), c);
  assert.equal(previousWishIdea([c,a,b], seen, "", "kitchen"), null);
  assert.equal(previousWishIdea([], seen, "not-previewed", "all"), null);
  assert.equal(seen.size, 4);
  assert.ok(!seen.has(pickWishIdea([], seen, () => 0)));
});
