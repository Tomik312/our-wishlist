import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeWishUrl } from "../../react-preview/src/wish-url.ts";

test("blank or missing wish links stay optional, not invalid", () => {
  for (const raw of [undefined, null, "", " \t "]) assert.equal(normalizeWishUrl(raw), "");
});

test("wish links preserve http(s), paths, query and fragment; unschemed links default to https", () => {
  for (const [raw, expected] of [
    ["  example.com/gift?id=3#pink  ", "https://example.com/gift?id=3#pink"],
    ["HTTP://EXAMPLE.COM:80/a", "http://example.com/a"],
    ["https://t.me/duet", "https://t.me/duet"],
    ["https://пример.рф", "https://xn--e1afmkfd.xn--p1ai/"],
  ]) assert.equal(normalizeWishUrl(raw), expected);
});

test("wish links refuse other schemes, malformed hosts, and embedded credentials", () => {
  for (const raw of ["javascript:void(0)", "data:text/plain,x", "ftp://example.com/gift", "https://", "not a hostname", "https://member@example.com", "https://member:secret@example.com"]) {
    assert.equal(normalizeWishUrl(raw), null, raw);
  }
});

test("the input length limit applies after trimming and includes the boundary", () => {
  const prefix = "https://example.com/";
  const longest = prefix + "a".repeat(2048 - prefix.length);
  assert.equal(normalizeWishUrl(` ${longest} `), longest);
  assert.equal(normalizeWishUrl(longest + "a"), null);
});
