// Design preview packaging only. Never copy this output into GitHub Pages.
// Builds from the already-compiled app; replaces external SDKs with the exact
// in-memory browser-test mock and removes live endpoints before publication.
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const repo = fileURLToPath(new URL("../", import.meta.url));
const source = join(repo, "react-preview/dist");
const out = join(repo, "react-preview/dist-design-fixture");
const tests = await readFile(join(repo, "tests/browser/ourwishlist.spec.mjs"), "utf8");
const opening = "await page.addInitScript(";
const ending = "}, { simulateTelegramAccountSwitch";
assert.equal(tests.split(opening).length > 1, true, "Browser mock not found");
const init = tests.split(opening)[1].split(ending)[0] + "}";
assert(init.includes("window.Telegram =") && init.includes("window.supabase =") &&
  init.includes("window.__ourWishlistTestState"), "Unexpected mock shape");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(source, out, { recursive: true });
const assets = await readdir(join(out, "react-assets"));
let replaced = 0;
for (const name of assets) {
  assert(/^[\w.-]+\.(?:js|css)$/.test(name), "Unexpected preview asset");
  const path = join(out, "react-assets", name);
  const old = await readFile(path, "utf8");
  const next = old
    .replaceAll("https://ehfwenpvztiqcvojkzun.supabase.co", "https://isolated-design-preview.invalid")
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g, "fixture-only")
    .replaceAll("https://t.me/OurWishlist812Bot", "https://example.invalid/ourwishlist-demo");
  if (old !== next) { replaced++; await writeFile(path, next); }
  assert(!/ehfwenpvztiqcvojkzun|sb_(?:secret|publishable)_|t\.me\/OurWishlist812Bot/i.test(next), "Live endpoint or key in preview");
}
assert(replaced > 0, "Expected to remove production endpoint");
const mock = "(" + init.replace("Первый аккаунт", "Маша").replace("Второй аккаунт", "Лёша") +
  ")({simulateCanonicalProfiles:true,simulateSavedCurrentRoom:true});\n" + `
(() => {
  const state = window.__ourWishlistTestState;
  state.roomId = "phone-selected-room";
  for (const [index, text, priority, category_id, done] of [
    [0, "Встретить рассвет у озера", 3, "outdoors", false],
    [1, "Устроить вечер винила", 2, null, false],
    [2, "Испечь вместе чизкейк", 2, null, true],
    [3, "Париж на выходные", 3, "travel", false]
  ]) state.addRemoteWish({ text, priority, category_id, description:index===0?"Взять плед и термос":null, done, created_at:"2026-10-"+(10+index)+"T12:00:00Z" });
  // System share sheet must never be reached from this simulated app.
  try { Object.defineProperty(navigator, "share", {value:undefined, configurable:true}); } catch (_) {}
})();
`;
await writeFile(join(out, "fixture.js"), mock);
let html = await readFile(join(out, "index.html"), "utf8");
let removed = 0;
html = html.replace(/<script\b[^>]*\bsrc="https:\/\/(?:telegram\.org|cdn\.jsdelivr\.net)[^"]*"[^>]*>\s*<\/script>/g, () => {removed++; return "";});
assert.equal(removed, 2, "Expected both external SDK scripts");
let inline = 0;
const pending = [];
html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (original, attrs, body) => {
  if (/\bsrc=/.test(attrs) || !body.trim()) return original;
  const filename = "bootstrap-" + (++inline) + ".js";
  pending.push(writeFile(join(out, filename), body));
  return '<script' + attrs + ' src="./' + filename + '"></script>';
});
await Promise.all(pending);
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";
html = html.replace("<head>", '<head>\n<meta http-equiv="Content-Security-Policy" content="' + csp + '">\n<meta name="robots" content="noindex,nofollow">\n<script src="./fixture.js"></script>\n<link rel="stylesheet" href="./fixture.css">');
html = html.replace(/<title>[\s\S]*?<\/title>/, "<title>OurWishlist · Staging (демонстрация)</title>");
html = html.replace("</body>", '<aside id="fixture-badge" role="note">Staging · демо<br>Ничего не отправляется</aside>\n</body>');
assert(!/<script\b[^>]*\bsrc="https?:/.test(html), "Unexpected remote script");
await writeFile(join(out, "fixture.css"), '#fixture-badge{position:fixed;z-index:2147483647;inset:auto auto max(4px,env(safe-area-inset-bottom)) 5px;padding:3px 5px;background:#272829;color:#f5f0e9;border-radius:4px;font:10px/1.2 system-ui,sans-serif;pointer-events:none}');
await writeFile(join(out, "index.html"), html);
await writeFile(join(out, "vercel.json"), JSON.stringify({cleanUrls:true,headers:[{source:"/(.*)",headers:[{key:"Content-Security-Policy",value:csp+"; frame-ancestors 'none'"},{key:"Cache-Control",value:"no-store"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Robots-Tag",value:"noindex, nofollow"}]}]},null,2));
console.log("Isolated design fixture built:", assets.length, "app assets,", inline, "externalized scripts. No production transport.");
