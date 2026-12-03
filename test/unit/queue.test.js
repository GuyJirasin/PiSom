// FR-18 ระดับหน่วย: รันพร้อมกัน maxRun งาน รอได้ maxWait งาน 1 งานค้างต่อคน FIFO
// submit({ owner, ... }) → { accepted, position, reason }  position 0 = เริ่มทันที, k = ลำดับที่ k ในคิวรอ, reason: 'full' | 'owner_busy'
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

const deferred = () => { let res; const p = new Promise((r) => { res = r; }); return { p, res }; };
const tick = () => new Promise((r) => setTimeout(r, 20));
const mk = async (opts) => (await load('queue.js')).createQueue({ maxRun: 3, maxWait: 5, ...opts });

test('AC-FR-18.1 รันพร้อมกันไม่เกิน 3 งาน งานที่ 4 รอจนมีงานจบ', async () => {
  let running = 0, max = 0; const gates = []; const started = [];
  const q = await mk({ runJob: async (j) => { started.push(j.id); running++; max = Math.max(max, running); const g = deferred(); gates.push(g); await g.p; running--; } });
  for (const o of ['A', 'B', 'C', 'D']) q.submit({ id: o, owner: o });
  await tick();
  assert.deepEqual(started, ['A', 'B', 'C']);
  gates[0].res(); await tick();
  assert.deepEqual(started, ['A', 'B', 'C', 'D']);
  gates.forEach((g) => g.res()); await tick();
  assert.equal(max, 3);
});

test('AC-FR-18.2 งานที่ต้องรอได้ลำดับในคิวรอ (1-based) งานที่เริ่มทันทีได้ 0', async () => {
  const g = deferred();
  const q = await mk({ runJob: async () => g.p });
  assert.deepEqual(q.submit({ id: 1, owner: 'a' }), { accepted: true, position: 0 });
  q.submit({ id: 2, owner: 'b' }); q.submit({ id: 3, owner: 'c' });
  assert.deepEqual(q.submit({ id: 4, owner: 'd' }), { accepted: true, position: 1 });
  assert.deepEqual(q.submit({ id: 5, owner: 'e' }), { accepted: true, position: 2 });
  g.res();
});

test('AC-FR-18.3 รัน 3 + รอ 5 แล้ว งานที่ 9 ถูกปฏิเสธ reason=full และไม่ถูกทำ', async () => {
  const g = deferred(); const ran = [];
  const q = await mk({ runJob: async (j) => { ran.push(j.id); await g.p; } });
  const res = [];
  for (let i = 1; i <= 9; i++) res.push(q.submit({ id: i, owner: 'o' + i }));
  assert.ok(res.slice(0, 8).every((r) => r.accepted));
  assert.deepEqual([res[8].accepted, res[8].reason], [false, 'full']);
  g.res(); await tick(); await tick(); await tick(); await tick();
  assert.ok(!ran.includes(9));
  assert.equal(ran.length, 8);
});

test('AC-FR-18.4 เริ่มตามลำดับที่เข้ามา (FIFO) และงานที่ throw ไม่ขวางงานถัดไป', async () => {
  const ran = [];
  const q = await mk({ maxRun: 1, runJob: async (j) => { ran.push(j.id); if (j.id === 'B') throw new Error('boom'); } });
  for (const o of ['A', 'B', 'C', 'D']) q.submit({ id: o, owner: o });
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(ran, ['A', 'B', 'C', 'D']);
});

test('AC-FR-18.5 owner เดิมมีงานที่ยังไม่จบ → ปฏิเสธ reason=owner_busy คนอื่นสั่งได้ และจบแล้ว (แม้ throw) สั่งใหม่ได้', async () => {
  const g = deferred();
  const q = await mk({ runJob: async (j) => { if (j.id === 'x') throw new Error('boom'); await g.p; } });
  assert.equal(q.submit({ id: 1, owner: 'แอน' }).accepted, true);
  const r = q.submit({ id: 2, owner: 'แอน' });
  assert.deepEqual([r.accepted, r.reason], [false, 'owner_busy']);
  assert.equal(q.submit({ id: 3, owner: 'บอย' }).accepted, true);
  g.res(); await tick(); await tick();
  assert.equal(q.submit({ id: 4, owner: 'แอน' }).accepted, true);
  q.submit({ id: 'x', owner: 'ซี' }); await tick(); await tick();
  assert.equal(q.submit({ id: 5, owner: 'ซี' }).accepted, true, 'งานที่ล้มต้องปล่อยสิทธิ์ของ owner');
});
