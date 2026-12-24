import test from "node:test";
import assert from "node:assert/strict";
import {TrashController} from "../../react-preview/src/wish-trash.ts";

test("only an acknowledged move identifies a departing row; retries and restores stay neutral", async () => {
  const hints = [], outcomes = [{data:"conflict"}, {data:"unavailable"}, {error:{}}, {data:"restored"}, {data:"moved"}, {data:"restored"}];
  const trash = new TrashController({context:()=>({room:"r",session:1}),id:()=>"entry",
    rpc:async name=>name === "wish_trash_available" ? {data:true} : outcomes.shift(), sync:async id=>hints.push(id)});
  await trash.probe();
  const row = {id:"wish",text:"Прогулка",done:false,priority:3};
  for(let i=0;i<5;i++){trash.ask(row);await trash.move();}
  await trash.restore("entry");
  assert.deepEqual(hints,[undefined,undefined,undefined,undefined,"wish",undefined]);
});
