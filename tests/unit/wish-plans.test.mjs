import test from 'node:test';
import assert from 'node:assert/strict';
import {isPlanDay,formatDay,localMonth,missingPlanColumn,planMonths,sortMonth,weekDays,weekAgenda,shiftDay} from '../../react-preview/src/wish-plans.ts';
import {planWishEdit} from '../../react-preview/src/wish-edit.ts';
import {readWishSnapshot,resolveWishChange} from '../../react-preview/src/wish-sync.ts';

test('civil date matches four-digit years and Gregorian leap days without calendar overflow',()=>{
 for(const value of ['0001-01-01','2000-02-29','2028-02-29','9999-12-31'])assert.equal(isPlanDay(value),true);
 for(const value of [null,'','0000-03-01','1900-02-29','2100-02-29','2026-02-29','2026-04-31','2026-00-15','2026-02-00','2026-2-2','2026-01-01T00:00:00Z','infinity'])assert.equal(isPlanDay(value),false);
 assert.match(formatDay('2028-02-29'),/^29 февраля 2028/);
 assert.equal(localMonth(new Date(2028,1,1,0,1)),'2028-02');
});
test('group active wishes only, by local day/month and stable ID including empty/legacy and tied dates',()=>{
 const rows=[['c','2028-02-29'],['b','2028-02-01'],['a','2028-02-01'],['other','2029-01-01'],['invalid','no'],['old'],['empty',null]].map(([id,planned_for])=>({id,planned_for,text:id,done:false}));
 rows.push({...rows[0],id:'done',done:true});const groups=planMonths(rows);
 assert.deepEqual([...groups.keys()],['2028-02','2029-01']);
 assert.deepEqual(sortMonth(groups.get('2028-02')).map(r=>r.id),['a','b','c']);assert.equal(rows[0].id,'c');
});
test('independent migration fallback and compare-and-set merge semantics',()=>{
 assert.equal(missingPlanColumn({code:'PGRST204',message:"missing 'planned_for' from cache"}),true);
 for(const e of [{code:'42501',message:'planned_for'},{code:'42703',message:'priority'},{code:'NETWORK',message:'planned_for'}])assert.equal(missingPlanColumn(e),false);
 const base={text:'Прогулка',planned_for:'2028-02-29'},remote={...base,planned_for:'2028-03-01'};
 assert.deepEqual(planWishEdit(base,{text:'После обеда'},remote),{kind:'update',patch:{text:'После обеда'}});
 assert.deepEqual(planWishEdit(base,{...base,planned_for:null},remote),{kind:'conflict',field:'planned_for'});
 assert.deepEqual(planWishEdit(base,{...base,planned_for:null},base),{kind:'update',patch:{planned_for:null}});
 const cur=readWishSnapshot([{id:'a',...base}],new Set());
 assert.equal(resolveWishChange(cur,{eventType:'UPDATE',new:{id:'a',text:base.text}},true,true).kind,'unchanged');
 assert.equal(resolveWishChange(cur,{eventType:'UPDATE',new:{id:'a',text:base.text,planned_for:null}},true,true).kind,'replace');
});

test('week boundaries are civil Monday–Sunday across DST, leap years and year changes',()=>{
  for(const [anchor,first,last] of [
    ['2027-01-01','2026-12-28','2027-01-03'],
    ['2028-02-29','2028-02-28','2028-03-05'],
    ['2026-03-29','2026-03-23','2026-03-29'],
    ['0001-01-01','0001-01-01','0001-01-07'],
    ['9999-12-31','9999-12-27','9999-12-31'],
  ]){const days=weekDays(anchor);assert.equal(days[0],first);assert.equal(days.at(-1),last);assert.ok(days.every(isPlanDay));}
  assert.equal(shiftDay('0001-01-01',-7),null);
  assert.equal(shiftDay('9999-12-31',7),null);
});
test('weekly agenda uses actual active dated wishes, stable ties and real next plan across month',()=>{
  const make=(id,planned_for,done=false)=>({id,text:id,done,planned_for});
  const groups=planMonths([make('c','2028-03-01'),make('b','2028-02-29'),make('a','2028-02-29'),
    make('later','2029-01-01'),make('next-b','2028-05-04'),make('next-a','2028-05-04'),
    make('undated',null),make('done','2028-03-04',true),make('past','2028-02-25')]);
  const agenda=weekAgenda(groups,weekDays('2028-03-02'));
  assert.deepEqual(agenda.rows.map(x=>x.id),['a','b','c']);assert.equal(agenda.next?.id,'next-a');
  assert.deepEqual(weekAgenda(groups,weekDays('2030-01-02')),{rows:[],next:null});
});
