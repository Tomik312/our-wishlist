import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeCategory,categoryLabel,missingCategoryColumn} from "../../react-preview/src/wish-categories.ts";
import {resolveWishChange,readWishSnapshot,sameWishSnapshot} from "../../react-preview/src/wish-sync.ts";
import {planWishEdit} from "../../react-preview/src/wish-edit.ts";

test("only fixed ids are accepted; the old projection is retried only for a missing category column",()=>{
  for (const id of ["outdoors","food","culture","creative","travel","things"]) assert.equal(normalizeCategory(id),id);
  for (const id of [null,"","FOOD","toString",7]) assert.equal(categoryLabel(id),"Без категории");
  assert.equal(missingCategoryColumn({code:"42703",message:"column wishlist_items.category_id does not exist"}),true);
  assert.equal(missingCategoryColumn({code:"PGRST204",message:"Could not find the 'category_id' column in the schema cache"}),true);
  for (const error of [{code:"42501",message:"category_id"},{code:"42703",message:"unknown priority"},{message:"network"},{code:"PGRST204",message:"missing created_at"}]) assert.equal(missingCategoryColumn(error),false);
});
test("three-way edit preserves category when omitted or untouched; both seen conflict and convergence are handled",()=>{
  const base={text:"Ужин",category_id:"food"};
  assert.deepEqual(planWishEdit(base,{text:"Новый текст"},{...base,category_id:"travel"}),{kind:"update",patch:{text:"Новый текст"}});
  assert.deepEqual(planWishEdit(base,{...base,text:"Новый текст"},{...base,category_id:"travel"}),{kind:"update",patch:{text:"Новый текст"}});
  assert.deepEqual(planWishEdit(base,{...base,category_id:null},base),{kind:"update",patch:{category_id:null}});
  assert.deepEqual(planWishEdit(base,{...base,category_id:"things"},{...base,category_id:"travel"}),{kind:"conflict",field:"category_id"});
  assert.deepEqual(planWishEdit(base,{...base,category_id:"things"},{...base,category_id:"things"}),{kind:"unchanged"});
});
test("category-only events repaint the affected row only when enabled; missing is not an explicit clear",()=>{
  const row={id:"x",text:"Кино",category_id:"culture"};
  const current=readWishSnapshot([row],new Set());
  const partial={id:"x",text:"Кино"};
  assert.equal(resolveWishChange(current,{eventType:"UPDATE",new:partial},true).kind,"unchanged");
  assert.equal(resolveWishChange(current,{eventType:"UPDATE",new:{...partial,category_id:null}},true).kind,"replace");
  assert.equal(resolveWishChange(readWishSnapshot([partial],new Set()),{eventType:"UPDATE",new:row},false).kind,"unchanged");
  assert.equal(sameWishSnapshot(current,readWishSnapshot([{...row,category_id:"creative"}],new Set())),false);
});
