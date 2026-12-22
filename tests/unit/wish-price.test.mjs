import test from "node:test";
import assert from "node:assert/strict";
import {parseWishPrice,formatWishPrice,editWishPrice,isWishPrice,missingPriceColumn} from "../../react-preview/src/wish-price.ts";
import {planWishEdit} from "../../react-preview/src/wish-edit.ts";
import {readWishSnapshot,sameWishSnapshot,resolveWishChange} from "../../react-preview/src/wish-sync.ts";

test("nullable approximate RUB uses exact, bounded integer kopecks",()=>{
  for(const [text,expected] of [["",null],["   ",null],["0",0],["0,00",0],["0.04",4],["215,5",21550],["9 999 999,99",999999999],["1\u202f200",120000],["1\u00a0000.14",100014]])assert.equal(parseWishPrice(text),expected);
  for(const invalid of ["1,","-4","12.345","1e4","12 34","10 000 000","99999999.99","12₽","Infinity","4$"])assert.equal(parseWishPrice(invalid),undefined);
  for(const value of [0,1,1250,999999999]){assert.ok(isWishPrice(value));assert.equal(parseWishPrice(editWishPrice(value)),value);}
  for(const val of [null,NaN,false,-1,1.5,"100",1e9])assert.equal(formatWishPrice(val),"");
  assert.match(formatWishPrice(0),/^0\s*₽$/);assert.match(formatWishPrice(10),/^0,10\s*₽$/);
  for(const e of [null,{code:"42501",message:"estimated_price_kopecks"},{code:"42703",message:"category_id"},{code:"PGRST204",message:"estimated_price_kopecks_extra"}])assert.equal(missingPriceColumn(e),false);
  assert.ok(missingPriceColumn({code:"PGRST204",message:"Missing 'estimated_price_kopecks'"}));
});
test("editing: zero, clearing, unrelated partner edits, baseline conflict",()=>{
  const base={text:"w",category_id:"food",estimated_price_kopecks:null};
  assert.deepEqual(planWishEdit(base,{...base,estimated_price_kopecks:0},{...base,category_id:"travel"}),{kind:"update",patch:{estimated_price_kopecks:0}});
  assert.deepEqual(planWishEdit({...base,estimated_price_kopecks:0},base,{...base,estimated_price_kopecks:0}),{kind:"update",patch:{estimated_price_kopecks:null}});
  assert.deepEqual(planWishEdit(base,{...base,text:"new"},{...base,estimated_price_kopecks:80}),{kind:"update",patch:{text:"new"}});
  assert.deepEqual(planWishEdit(base,{...base,estimated_price_kopecks:1},{...base,estimated_price_kopecks:2}),{kind:"conflict",field:"estimated_price_kopecks"});
  assert.deepEqual(planWishEdit(base,{text:"w"},{...base,estimated_price_kopecks:200}),{kind:"unchanged"});
});
test("partial Realtime preserves price; deliberate null and zero are different; disabled clients ignore new field",()=>{
  const row={id:"a",text:"A",category_id:"food",estimated_price_kopecks:0};
  const items=readWishSnapshot([row],new Set());
  const update=value=>({eventType:"UPDATE",new:value});
  const partial={id:"a",text:"A"};
  assert.equal(resolveWishChange(items,update(partial),true,false,{withPrice:true}).kind,"unchanged");
  const clear=resolveWishChange(items,update({...partial,estimated_price_kopecks:null}),true,false,{withPrice:true});
  assert.equal(clear.kind,"replace");assert.equal(clear.wish.estimated_price_kopecks,null);assert.equal(clear.wish.category_id,"food");
  assert.equal(sameWishSnapshot(items,[clear.wish]),false);
  assert.equal(resolveWishChange(readWishSnapshot([partial],new Set()),update(row),false).kind,"unchanged");
});
