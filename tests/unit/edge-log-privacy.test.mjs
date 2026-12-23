import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { registerFixture } from "./register-fixture.mjs";

const source = await readFile(new URL("../../supabase/functions/ourwishlist-telegram/index.ts", import.meta.url), "utf8");
const webhook = stripTypeScriptTypes(source.replace(/^import .+;$/gm, ""));
const fixtureDetail = "fixture-only provider diagnostic";
const capture = () => {
  const events = [];
  return {events, onError: (...args) => events.push(args)};
};

test("API retains an operational error event without serializing upstream data", async () => {
  const {events, onError} = capture();
  const api = registerFixture({onError});
  api.before = () => ({message: fixtureDetail, code: "fixture_db_failure"});
  const result = await api.call("fixture-phone");
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(result.data).includes(fixtureDetail), false);
  assert.deepEqual(events, [["OurWishlist API request failed"]]);
});

async function startWith(fetchStub) {
  const {events, onError} = capture();
  let handler;
  runInNewContext(webhook, {
    Response, TextDecoder, AbortSignal,
    console: {error: onError},
    Deno: {serve: fn => {handler = fn;}, env: {get: key => ({
      TELEGRAM_BOT_TOKEN: "fixture-bot", TELEGRAM_WEBHOOK_SECRET: "fixture-secret"
    })[key]}}, fetch: fetchStub
  });
  const result = await handler(new Request("https://local.invalid", {method:"POST",
    headers:{"x-telegram-bot-api-secret-token":"fixture-secret"},
    body: JSON.stringify({message: {text:"/start",chat:{id:123}}})
  }));
  return {events, result};
}

test("webhook records upstream status, not its free-form response description", async () => {
  const {events,result} = await startWith(async () => Response.json({
    ok:false, description:fixtureDetail
  }, {status:503}));
  assert.equal(result.status, 502);
  assert.deepEqual(events, [
    ["Telegram setChatMenuButton failed:", 503],
    ["Telegram sendMessage failed:", 503]
  ]);
});

test("webhook does not serialize thrown transport errors or their causes", async () => {
  const {events,result} = await startWith(async () => {throw new Error(fixtureDetail);});
  assert.equal(result.status, 400);
  assert.deepEqual(events, [
    ["Telegram menu button update failed"], ["Telegram webhook request failed"]
  ]);
});
