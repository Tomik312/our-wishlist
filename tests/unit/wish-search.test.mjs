import test from "node:test";
import assert from "node:assert/strict";
import {createWishSearchMatcher, wishMatchesSearch} from "../../react-preview/src/wish-search.ts";

test("cached search preserves the locale-aware combined title/description semantics", () => {
  const fixtures = [
    {text:"Встретить РАССВЕТ",description:"У О́зера 🍂"},
    {text:"İstanbul I",description:"ΟΣ ΣΙ"},
    {text:"Title",description:"description"},
    {text:null,description:null},
    {text:"",description:"  "},
  ];
  const matcher=createWishSearchMatcher();
  for(const wish of fixtures) for(const q of ["рассвет у","о́зера","🍂","title desc","İ","ΟΣ"," ", "нет",""]) {
    const term=q.toLocaleLowerCase();
    assert.equal(matcher(wish,term),wishMatchesSearch(wish,term));
    assert.equal(matcher(wish,term),wishMatchesSearch(wish,term));
  }
  assert.equal(matcher(fixtures[2],"title desc"),true);
});

test("in-place edits and new Realtime objects invalidate only their own normalization", () => {
  const matcher=createWishSearchMatcher();
  const wish={text:"ПЛАН",description:"День"};
  assert.equal(matcher(wish,"план день"),true);
  wish.description="Вечер";
  assert.equal(matcher(wish,"план день"),false);
  assert.equal(matcher(wish,"план вечер"),true);
  const remote={...wish,text:"ДРУГОЙ"};
  assert.equal(matcher(remote,"план"),false);
  assert.equal(matcher(remote,"другой"),true);
  assert.equal(matcher(wish,"план"),true);
});

test("the active query reuses its folded strings only within the configured budget", () => {
  const lower=String.prototype.toLocaleLowerCase;
  let calls=0;
  String.prototype.toLocaleLowerCase=function(...args){calls++;return lower.apply(this,args)};
  try {
    const matcher=createWishSearchMatcher(9); const near={text:"ПЛАН",description:"ДЕНЬ"};
    const far={text:"Moon"};
    assert.ok(matcher(near,"план"));assert.ok(matcher(near,"день"));assert.equal(calls,1);
    assert.ok(matcher(far,"moon"));assert.ok(matcher(far,"moon"));assert.equal(calls,3);
    near.text="ВЕЧЕР";
    assert.equal(matcher(near,"план"),false);assert.ok(matcher(near,"вечер"));assert.equal(calls,5);
    // New matcher after clearing or changing rooms cannot retain the old projection.
    assert.ok(createWishSearchMatcher()(near,"вечер"));assert.equal(calls,6);
  } finally {String.prototype.toLocaleLowerCase=lower;}
});
