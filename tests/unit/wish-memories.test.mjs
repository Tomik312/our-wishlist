import test from "node:test";
import assert from "node:assert/strict";
import { collectMemories, memoryDay } from "../../react-preview/src/wish-memories.ts";

test("the shared album lists only fulfilled wishes, ordered by name rather than a made-up completion date", () => {
  const values = [
    {id:"c",text:"Яблочный пирог",description:"У бабушки",done:true,created_at:"2001-01-01",planned_for:"2030-05-01"},
    {id:"b",text:"Билеты в театр",done:false},
    {id:"z",text:"Автопутешествие",done:true,category_id:"travel"},
    {id:"a",text:"Автопутешествие",done:true}
  ];
  const entries = collectMemories(values);
  assert.deepEqual(entries.map(row=>row.id),["a","z","c"]);
  assert.deepEqual(entries[1],{id:"z",text:"Автопутешествие",description:"",category:"travel",completedAt:null});
  assert.deepEqual(entries[2],{id:"c",text:"Яблочный пирог",description:"У бабушки",category:null,completedAt:null});
  assert.deepEqual(values.map(row=>row.id),["c","b","z","a"]);
  values[0].done=false;
  assert.deepEqual(collectMemories(values).map(row=>row.id),["a","z"]);
});

test("the timeline orders only actual completion instants newest first, then undated wishes", () => {
  const values = [
    {id:"z",text:"Без даты",done:true,created_at:"2099-12-01",planned_for:"2099-12-31"},
    {id:"a",text:"А",done:true,completed_at:"2026-12-12T10:00:00+03:00"},
    {id:"b",text:"Б",done:true,completed_at:"2026-12-20T08:01:00Z"},
    {id:"c",text:"Я",done:false,completed_at:"2026-12-22T12:00:00Z"},
    {id:"d",text:"Некорректная дата",done:true,completed_at:"2026-02-31T12:00:00Z"},
    {id:"e",text:"Дата без часового пояса",done:true,completed_at:"2026-12-23T12:00:00"}
  ];
  const entries = collectMemories(values);
  assert.deepEqual(entries.map(row=>row.id),["b","a","z","e","d"]);
  assert.deepEqual(entries.slice(0,2).map(row=>row.completedAt),[Date.parse(values[2].completed_at),Date.parse(values[1].completed_at)]);
  assert.ok(entries.slice(2).every(row=>row.completedAt == null));
});

test("timeline groups real instants by the reader's calendar day at month boundaries", () => {
  const local = (month,day,hour) => new Date(2026,month-1,day,hour).getTime();
  assert.equal(memoryDay(local(11,30,23)), "2026-11-30");
  assert.equal(memoryDay(local(12,1,0)), "2026-12-01");
  assert.equal(memoryDay(local(12,1,23)), "2026-12-01");
  assert.equal(memoryDay(null), null);
});
