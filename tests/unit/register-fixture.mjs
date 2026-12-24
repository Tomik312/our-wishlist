// Exercise the Edge handler itself without importing a network SDK or contacting a service.
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../../supabase/functions/ourwishlist-api/index.ts", import.meta.url), "utf8");
const script = stripTypeScriptTypes(source.replace(/^import .+;$/gm, ""));
export const gate = () => Promise.withResolvers();
const disabledNetwork = () => { throw new Error("This local fixture cannot use the network"); };
const syntheticKey = randomBytes(32).toString("base64url");
export function registerFixture({devices = [], profiles = [], memberships = [], onError = () => {}, getUser = async id => ({data: {user: {id}}, error: null})} = {}) {
  const tables = {wishlist_device_identities: devices, wishlist_profiles: profiles, wishlist_members: memberships};
  const history = [];
  const fixture = {devices, profiles, memberships, history, before: null, after: null};
  const uniques = {wishlist_device_identities: ["user_id"], wishlist_profiles: ["telegram_id"], wishlist_members: ["user_id", "room_id"]};
  const from = table => {
    const r = {table, op: "select", cols: "", where: [], values: null, single: false};
    const query = {
      select(cols) { r.cols = cols; return query; },
      insert(values) { r.op = "insert"; r.values = values; return query; },
      upsert(values) { r.op = "upsert"; r.values = values; return query; },
      update(values) { r.op = "update"; r.values = values; return query; },
      eq(key, value) { r.where.push([key, [value]]); return query; },
      is(key, value) { return query.eq(key, value); },
      in(key, values) { r.where.push([key, values]); return query; },
      maybeSingle() { r.single = true; return query; },
      async then(resolve, reject) {
        try {
          history.push(r);
          const error = await fixture.before?.(r);
          if (error) return resolve({data: null, error});
          const matching = tables[table].filter(row => r.where.every(([key, values]) => values.includes(row[key])));
          let returned = matching;
          if (r.op === "update") for (const row of matching) Object.assign(row, r.values);
          if (r.op === "insert" || r.op === "upsert") {
            returned = [];
            for (const row of Array.isArray(r.values) ? r.values : [r.values]) {
              const exists = tables[table].some(existing => uniques[table].every(key => existing[key] === row[key]));
              if (exists && r.op === "insert") return resolve({data: null, error: {code: "23505"}});
              if (!exists) { const stored = {...(table === "wishlist_profiles" ? {active_room_id: null} : {}), ...row}; tables[table].push(stored); returned.push(stored); }
            }
          }
          const rows = r.cols ? returned.map(row => Object.fromEntries(r.cols.split(/,\s*/).map(key => [key, row[key]]))) : [];
          let result = {data: r.single ? rows[0] ?? null : rows, error: null};
          if (r.single && rows.length > 1) result = {data: null, error: {code: "unexpected_multiple_rows"}};
          await fixture.after?.(r);
          resolve(result);
        } catch (e) { reject(e); }
      }
    };
    return query;
  };
  let handle;
  runInNewContext(script, {Response, URLSearchParams, TextEncoder, TextDecoder, crypto: globalThis.crypto, fetch: disabledNetwork,
    console: {error: onError, warn() {}}, Deno: {serve: fn => { handle = fn; }, env: {get: key => ({SUPABASE_URL: "https://local.invalid", SUPABASE_SERVICE_ROLE_KEY: "test", TELEGRAM_BOT_TOKEN: syntheticKey})[key]}},
    createClient: () => ({from, auth: {getUser}})});
  fixture.call = async (device, telegramId = 1, body = {}, {authDate = Math.floor(Date.now()/1000)} = {}) => {
    const p = new URLSearchParams({auth_date: String(authDate), user: JSON.stringify({id: telegramId, first_name: device})});
    const secret = createHmac("sha256", "WebAppData").update(syntheticKey).digest();
    p.set("hash", createHmac("sha256", secret).update([...p].map(([key,v]) => `${key}=${v}`).join("\n")).digest("hex"));
    const res = await handle(new Request("https://local.invalid/test", {method: "POST", headers: {authorization: `Bearer ${device}`}, body: JSON.stringify({action: "register", initData: String(p), ...body})}));
    return {status: res.status, headers: res.headers, data: await res.json()};
  };
  return fixture;
}
