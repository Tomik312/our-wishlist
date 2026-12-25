import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,TTL,STATES} from './model.mjs';
const s=initial();
test('all six synthetic previews and unknown input',()=>{for(const kind of STATES)assert.equal(step(s,{type:'preview',kind},0).kind,kind); assert.equal(step(s,{type:'preview',kind:'owner'},0),s);});
test('retries are single-flight and only accept enumerated matching answers',()=>{const p=step(s,{type:'retry'},0);assert.equal(p.kind,'checking');assert.equal(step(p,{type:'retry'},1),p);for(const kind of ['member','not_member','unavailable'])assert.equal(step(p,{type:'answer',kind,epoch:p.epoch},450).kind,kind);assert.equal(step(p,{type:'answer',kind:'granted',epoch:p.epoch},450),p);});
test('stale callback cannot override a newer preview',()=>{const p=step(s,{type:'retry'},0), newer=step(p,{type:'preview',kind:'checking'},10);assert.equal(step(newer,{type:'answer',kind:'member',epoch:p.epoch},20),newer);});
test('membership expires at the exact synthetic deadline',()=>{const m=step(s,{type:'preview',kind:'member'},10);assert.equal(step(m,{type:'tick'},9+TTL),m);const exp=step(m,{type:'tick'},10+TTL);assert.equal(exp.kind,'expired');assert.equal(exp.deadline,null);assert.equal(step(exp,{type:'retry'},90+TTL).kind,'checking');});
test('disabled does not start a check, never holds a preceding result',()=>{const p=step(s,{type:'preview',kind:'member'},0),d=step(p,{type:'preview',kind:'disabled'},4);assert.equal(d.deadline,null);assert.equal(step(d,{type:'retry'},9),d);});
