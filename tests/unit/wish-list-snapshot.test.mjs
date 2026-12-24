import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { snapshotWishRows } from '../../react-preview/src/wish-list-snapshot.ts';

const actions = Object.fromEntries(['toggle','edit','save','cancel','remove','prioritize','openLink'].map(k => [k, () => {}]));
function row(id = 'fixture1') {
  return { wish: {id, text:'План', description:'Описание', done:false, priority:2,
    category_id:'outdoors', planned_for:'2027-01-03', estimated_price_kopecks:5000}, editing:false, pending:false, url:'https://example.test/' };
}
function state(rows = [row()]) { return {kind:'rows', groupPriorities:true, rows, actions:{...actions}}; }

test('new controller wrappers for the same visible rows and handlers reuse the exact projection', () => {
  const before = snapshotWishRows(undefined, state(), 7);
  assert.equal(snapshotWishRows(before, state(), 7), before);
  const second = state([row(),row('fixture2')]);
  const updated = snapshotWishRows(before, second, 7);
  assert.notEqual(updated, before);
  assert.equal(updated.rows[0], before.rows[0]);
  assert.equal(snapshotWishRows(updated,state([row(),row('fixture2')]),7),updated);
});

test('each rendered scalar and in-place mutation invalidates only actual changes', () => {
  const changes = {id:'replacement',text:'Иной план',description:'Новая заметка',done:true,priority:3,
    category_id:'culture',planned_for:'2027-01-04',estimated_price_kopecks:0};
  for(const [key,value] of Object.entries(changes)) {
    const source=state([row(),row('fixture2')]);
    const before=snapshotWishRows(undefined,source,7);
    const old=before.rows[1].wish[key];
    source.rows[1].wish[key]=value;
    const after=snapshotWishRows(before,source,7);
    assert.notEqual(after,before,key);assert.equal(before.rows[1].wish[key],old,key);
    assert.equal(after.rows[1].wish[key],value,key);assert.equal(after.rows[0],before.rows[0],key);
  }
  for(const [key,value] of Object.entries({url:'https://example.test/replacement',editing:true,pending:true})) {
    const source=state();const before=snapshotWishRows(undefined,source,7);
    source.rows[0][key]=value;
    const after=snapshotWishRows(before,source,7);
    assert.notEqual(after,before,key);assert.equal(after.rows[0][key],value,key);
  }
});

test('order, group headings, restriction flags and every individual callback invalidate the projection', () => {
  const source=state([row(),row('fixture2')]);const before=snapshotWishRows(undefined,source,7);
  const reversed=state([row('fixture2'),row()]);
  assert.deepEqual(snapshotWishRows(before,reversed,7).rows.map(r=>r.wish.id), ['fixture2','fixture1']);
  assert.notEqual(snapshotWishRows(before,{...source,groupPriorities:false},7),before);
  for(const flags of [6,5,3,0])assert.notEqual(snapshotWishRows(before,source,flags),before);
  for(const key of Object.keys(actions)) {
    const fn=()=>key;const after=snapshotWishRows(before,{...source,actions:{...source.actions,[key]:fn}},7);
    assert.notEqual(after,before);assert.equal(after.actions[key],fn);
  }
});

test('removing and restoring a filtered row uses only the requested visible rows', () => {
  const before=snapshotWishRows(undefined,state([row(),row('fixture2'),row('fixture3')]),7);
  const current=snapshotWishRows(before,state([row(),row('fixture3')]),7);
  assert.deepEqual(current.rows.map(r=>r.wish.id),['fixture1','fixture3']);
  assert.equal(current.rows[0],before.rows[0]);
  const restored=snapshotWishRows(current,state([row('fixture2'),row(),row('fixture3')]),7);
  assert.deepEqual(restored.rows.map(r=>r.wish.id),['fixture2','fixture1','fixture3']);
});

test('changing a reused controller callback object cannot retain a stale action', () => {
  const source=state();const before=snapshotWishRows(undefined,source,7);
  source.actions.toggle=()=>123;
  const after=snapshotWishRows(before,source,7);
  assert.notEqual(after,before);assert.equal(after.actions.toggle(),123);
  assert.notEqual(after.actions.toggle,before.actions.toggle);
});

test('moving rows changes the order but reuses their independent scalar snapshots', () => {
  const before=snapshotWishRows(undefined,state([row(),row('fixture2'),row('fixture3')]),7);
  const after=snapshotWishRows(before,state([row('fixture3'),row(),row('fixture2')]),7);
  assert.notEqual(after,before);
  assert.equal(after.rows[0],before.rows[2]);
  assert.equal(after.rows[1],before.rows[0]);
  assert.equal(after.rows[2],before.rows[1]);
});
