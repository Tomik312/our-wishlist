// Run: node scripts/bench-wish-rows.mjs (optional OWL_CHROMIUM_PATH).
// Synthetic component test, not network, paint, phone or full app latency.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chromium } from "@playwright/test";

const component = fileURLToPath(new URL("../react-preview/src/components/WishList.tsx", import.meta.url));
const icon = fileURLToPath(new URL("../react-preview/src/components/DuetIcon.tsx", import.meta.url));
async function bundle(countIcons) {
  // The counted pass is separate so instrumentation never affects reported timings.
  const result = await build({ configFile: false, logLevel: "error", esbuild: { jsx: "automatic" },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: countIcons ? [{ name: "count-row-badges", enforce: "pre",
      resolveId(source, importer) { if (source === "./DuetIcon" && importer === component) return "\0count-icons"; },
      load(id) { if (id === "\0count-icons") return `import {createElement} from "react";
        import {DuetIcon as Actual} from ${JSON.stringify(icon)};
        export function DuetIcon(props) {
          if (["flag", "heart", "clock", "check"].includes(props.name)) window.badgeRenders++;
          return createElement(Actual, props);
        }`; }
    }] : [],
    build: { write: false, lib: { entry: component, name: "WishRegion", formats: ["iife"] } } });
  return (Array.isArray(result) ? result[0] : result).output.find(chunk => chunk.type === "chunk").code;
}

const browser = await chromium.launch(process.env.OWL_CHROMIUM_PATH ? { executablePath: process.env.OWL_CHROMIUM_PATH } : {});
try {
  for (const counted of [false, true]) {
    const script = await bundle(counted);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    // The test intentionally never loads the app entry, remote libraries or Supabase.
    await page.route("**/*", route => route.abort());
    await page.addScriptTag({ content: script });
    const output = await page.evaluate(async ({ counted }) => {
      const host = document.createElement("section"); document.body.append(host);
      const paint = window.WishRegion.paintWishList;
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const quantile = (a, q) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * q) - 1];
      const noop = () => {};
      const actions = Object.fromEntries(["toggle", "edit", "save", "cancel", "remove", "prioritize", "openLink"].map(k => [k, noop]));
      const results = [];
      for (const n of counted ? [100] : [100, 250, 1000]) {
        paint(host, { kind:"loading", message:"Тест" });
        const items = Array.from({ length:n }, (_, i) => ({ id:i, text:"Желание " + i,
          description: i % 3 === 0 ? "Описание желания " + i : "", done:i % 5 === 0, priority:1 + i % 3 }));
        const render = () => paint(host, { kind:"rows", rows:items.map(wish => ({
          wish, editing:false, pending:false, url:""
        })), actions:{ ...actions } });
        window.badgeRenders = 0; render();
        if (counted && window.badgeRenders !== n) throw Error("Instrumentation failed to count mounted badges: " + window.badgeRenders);
        const original = host.querySelector('[data-wish-id="1"]');
        original.querySelector(".check-button").focus();
        const samples = [], counts = [];
        for (let i=0; i<(counted ? 2 : 18); i++) {
          await frame();
          // The controller can mutate a row in place, then reconstruct all wrappers.
          items[0].text = "Изменено " + i;
          window.badgeRenders = 0;
          const start = performance.now(); render();
          if (i>=3) samples.push(performance.now()-start);
          if (counted) counts.push(window.badgeRenders);
        }
        const updated = host.querySelector('[data-wish-id="0"] .wish-text').textContent === items[0].text;
        const keptFocus = document.activeElement === original.querySelector(".check-button");
        let handled = false; actions.toggle = id => { if (id === 1) handled = true; };
        render(); original.querySelector(".check-button").click();
        results.push({ n, updated, keptFocus, handled, counts,
          ...(samples.length ? { medianMs:quantile(samples,.5), p95Ms:quantile(samples,.95) } : {}) });
      }
      return results;
    }, { counted });
    console.log(counted ? "deterministic row-reuse check" : "production React synchronous update; 3 warm-ups, 15 samples", JSON.stringify(output));
    for (const row of output) {
      assert.ok(row.updated && row.keptFocus && row.handled, "updated text, retained focus and latest handler");
      if (counted) assert.deepEqual(row.counts, [1, 1], "only changed wish should render its priority icon");
    }
    await page.close();
  }
} finally { await browser.close(); }
