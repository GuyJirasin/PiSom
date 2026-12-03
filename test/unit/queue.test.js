// FR-18 ระดับหน่วย: คิวทีละงาน สูงสุด 3 งาน (รวมที่กำลังทำ) FIFO
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

const deferred = () => { let res; const p = new Promise((r) => { res = r; }); return { p, res }; };
const tick = () => new Promise((r) => setTimeout(r, 20));

test('AC-FR-18.1 ไม่รันสองงานพร้อมกัน', async () => {
  const { createQueue } = await load('queue.js');
  let running = 0, maxRunning = 0;
  const gates = [deferred(), deferred(), deferred()];
  let n = 0;
  const q = createQueue({ max: 3, runJob: async () => { running++; maxRunning = Math.max(maxRunning, running); await gates[n++].p; running--; } });
  q.submit({ id: 'A' }); q.submit({ id: 'B' }); q.submit({ id: 'C' });
  await tick();
  assert.equal(running, 1);
  gates.forEach((g) => g.res());
  await tick(); await tick(); await tick();
  assert.equal(maxRunning, 1);
});

test('AC-FR-18.2 คำสั่งที่เข้าขณะมีงานทำอยู่ได้ลำดับที่ในคิว (งานที่กำลังทำ = 1)', async () => {
  const { createQueue } = await load('queue.js');
  const g = deferred();
  const q = createQueue({ max: 3, runJob: async () => g.p });
  assert.deepEqual(q.submit({ id: 'A' }), { accepted: true, position: 1 });
  assert.deepEqual(q.submit({ id: 'B' }), { accepted: true, position: 2 });
  g.res();
});

test('AC-FR-18.3 มีงานครบ 3 งาน (รวมที่กำลังทำ) งานที่ 4 ถูกปฏิเสธและไม่ถูกทำ', async () => {
  const { createQueue } = await load('queue.js');
  const g = deferred(); const ran = [];
  const q = createQueue({ max: 3, runJob: async (j) => { ran.push(j.id); await g.p; } });
  q.submit({ id: 'A' }); q.submit({ id: 'B' }); q.submit({ id: 'C' });
  const r = q.submit({ id: 'D' });
  assert.equal(r.accepted, false);
  g.res();
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(ran, ['A', 'B', 'C']);
});

test('AC-FR-18.4 ทำตามลำดับที่เข้ามา (FIFO) และงานที่ล้มไม่ขวางงานถัดไป', async () => {
  const { createQueue } = await load('queue.js');
  const ran = [];
  const q = createQueue({ max: 3, runJob: async (j) => { ran.push(j.id); if (j.id === 'B') throw new Error('boom'); } });
  q.submit({ id: 'A' }); q.submit({ id: 'B' }); q.submit({ id: 'C' });
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(ran, ['A', 'B', 'C']);
});

test('AC-FR-18.3 พอมีงานจบ คิวว่างพอรับงานใหม่ได้อีก', async () => {
  const { createQueue } = await load('queue.js');
  const q = createQueue({ max: 1, runJob: async () => {} });
  assert.equal(q.submit({ id: 'A' }).accepted, true);
  await tick(); await tick();
  assert.equal(q.submit({ id: 'B' }).accepted, true);
});
