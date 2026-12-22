import test from "node:test";
import assert from "node:assert/strict";
import { collectMemories } from "../../react-preview/src/wish-memories.ts";

test("the shared album lists only fulfilled wishes, ordered by name rather than a made-up completion date", () => {
  const values = [
    {id:"c",text:"Яблочный пирог",description:"У бабушки",done:true,created_at:"2001-01-01",planned_for:"2030-05-01"},
    {id:"b",text:"Билеты в театр",done:false},
    {id:"z",text:"Автопутешествие",done:true,category_id:"travel"},
    {id:"a",text:"Автопутешествие",done:true}
  ];
  const entries = collectMemories(values);
  assert.deepEqual(entries.map(row=>row.id),["a","z","c"]);
  assert.deepEqual(entries[1],{id:"z",text:"Автопутешествие",description:"",category:"travel"});
  assert.deepEqual(entries[2],{id:"c",text:"Яблочный пирог",description:"У бабушки",category:null});
  assert.deepEqual(values.map(row=>row.id),["c","b","z","a"]);
  values[0].done=false;
  assert.deepEqual(collectMemories(values).map(row=>row.id),["a","z"]);
});
