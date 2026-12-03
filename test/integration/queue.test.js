// FR-17, FR-18 ระดับ server: เพดานเวลา และคิว
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, sleep, waitFor, waitText } from '../helpers/harness.js';

const FINAL = /พี่ส้มจำลอง/;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('AC-FR-17.1 (stub) งานเกินเวลา → ถูกยุติ และมีข้อความขอโทษว่านานเกิน', () => withHarness({
  env: { JOB_TIMEOUT_MS: '1500' }, control: { default: { mode: 'hang' } },
}, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  const m = await waitText(h, /ขอโทษ/, { timeout: 15000 });
  assert.match(m.text, /นาน|เวลา/);
  assert.equal(h.jobs()[0].status, 'failed');
}));

test('AC-FR-17.2 (stub) งานถูกยุติเพราะเวลา → ไม่มี agy process (และ process ลูก) ค้าง', () => withHarness({
  env: { JOB_TIMEOUT_MS: '1500' }, control: { default: { mode: 'hang' } },
}, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, /ขอโทษ/, { timeout: 15000 });
  await sleep(1000);
  const ev = h.stubEvents();
  const pid = ev.find((e) => e.event === 'start').pid;
  const child = ev.find((e) => e.event === 'child')?.childPid;
  assert.equal(alive(pid), false, 'agy ยังค้าง pid ' + pid);
  if (child) assert.equal(alive(child), false, 'process ลูกยังค้าง pid ' + child);
}));

test('AC-FR-17.3 (stub) งานถูกยุติ → งานถัดไปในคิวเริ่มทำได้', () => withHarness({
  env: { JOB_TIMEOUT_MS: '1500' }, control: { next: [{ mode: 'hang' }], default: { mode: 'ok' } },
}, async (h) => {
  await h.text('ส้ม งานแรก');
  await h.text('ส้ม งานที่สอง');
  await waitText(h, FINAL, { timeout: 20000 });
  assert.deepEqual(h.jobs().map((j) => j.status), ['failed', 'done']);
}));

test('AC-FR-18.1 ไม่รัน agy 2 ตัวพร้อมกัน', () => withHarness({ control: { default: { mode: 'slow', ms: 1200 } } }, async (h) => {
  await h.text('ส้ม งาน A'); await h.text('ส้ม งาน B'); await h.text('ส้ม งาน C');
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 3, { timeout: 25000, what: '3 งานจบ' });
  let running = 0, max = 0;
  for (const e of h.stubEvents().filter((x) => x.event === 'start' || x.event === 'end')) {
    running += e.event === 'start' ? 1 : -1; max = Math.max(max, running);
  }
  assert.equal(max, 1);
}));

test('AC-FR-18.2 คำสั่ง B เข้าขณะ A ทำอยู่ → ได้ข้อความทันทีว่ารับคิวแล้ว พร้อมลำดับที่', () => withHarness({ control: { default: { mode: 'slow', ms: 4000 } } }, async (h) => {
  await h.text('ส้ม งาน A');
  await waitFor(() => h.jobStarts().length === 1);
  const b = await h.text('ส้ม งาน B');
  const q = await waitFor(() => h.line.sent.find((s) => s.replyToken === b.event.replyToken), { timeout: 3000, what: 'ข้อความรับคิว' });
  assert.match(q.text, /2/);
  assert.match(q.text, /คิว/);
}));

test('AC-FR-18.3 คิวเต็ม 3 งาน → งานที่ 4 ได้ข้อความว่าคิวเต็ม และไม่ถูกทำ', () => withHarness({ control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  await h.text('ส้ม งาน A'); await h.text('ส้ม งาน B'); await h.text('ส้ม งาน C');
  const d = await h.text('ส้ม งาน D');
  const m = await waitFor(() => h.line.sent.find((s) => s.replyToken === d.event.replyToken), { timeout: 3000, what: 'ข้อความคิวเต็ม' });
  assert.match(m.text, /เต็ม/);
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 3, { timeout: 25000 });
  await sleep(500);
  assert.equal(h.jobStarts().length, 3);
  // งาน D ยังอยู่ในแชทเป็นข้อความใหม่ได้ (เป็นข้อความของกลุ่ม) แต่ต้องไม่เป็นคำสั่งที่ถูกทำ
  assert.ok(!h.jobStarts().some((s) => (s.prompt.split('## คำสั่งที่ต้องทำตอนนี้')[1] ?? '').includes('งาน D')));
}));

test('AC-FR-18.4 หลายงานทำตามลำดับที่เข้ามา (FIFO)', () => withHarness({ control: { default: { mode: 'slow', ms: 800 } } }, async (h) => {
  for (const n of ['หนึ่ง', 'สอง', 'สาม']) await h.text('ส้ม ลำดับ' + n);
  await waitFor(() => h.jobStarts().length === 3, { timeout: 20000 });
  const order = h.jobStarts().map((s) => ['หนึ่ง', 'สอง', 'สาม'].find((n) => s.prompt.includes('ลำดับ' + n)));
  assert.deepEqual(order, ['หนึ่ง', 'สอง', 'สาม']);
}));
