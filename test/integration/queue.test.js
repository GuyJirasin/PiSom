// FR-17, FR-18 ระดับ server: เพดานเวลา และคิว (รัน 3 พร้อมกัน รอ 5 งาน 1 งานต่อคน)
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
  await h.text('ส้ม งานแรก', { name: 'แอน' });
  await h.text('ส้ม งานที่สอง', { name: 'บอย' });
  await waitText(h, FINAL, { timeout: 20000 });
  await waitFor(() => h.jobs().every((j) => j.status !== 'running'), { timeout: 10000, what: 'งานแรกถูกยุติ' });
  assert.deepEqual(h.jobs().map((j) => j.status), ['failed', 'done']);
}));

const members = (n) => Array.from({ length: n }, (_, i) => 'สมาชิก' + (i + 1));
const botTexts = (h) => h.line.sent.map((s) => s.text);

test('AC-FR-18.1 มีงาน 3 งานพร้อมกัน งานที่ 4 ไม่เริ่มจนกว่าจะมีงานจบ และ agy ไม่เกิน 3 ตัวพร้อมกัน', () => withHarness({ control: { default: { mode: 'slow', ms: 2500 } } }, async (h) => {
  for (const n of members(4)) await h.text('ส้ม งานของ ' + n, { name: n });
  await waitFor(() => h.jobStarts().length === 3, { timeout: 8000, what: '3 งานเริ่ม' });
  await sleep(600);
  assert.equal(h.jobStarts().length, 3, 'งานที่ 4 ต้องยังไม่เริ่ม');
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 4, { timeout: 25000, what: '4 งานจบ' });
  assert.equal(h.maxConcurrent(), 3);
}));

test('AC-FR-18.2 งานที่ต้องรอ ผู้สั่งได้ข้อความทันทีว่ารับคิวแล้ว พร้อมลำดับที่', () => withHarness({ control: { default: { mode: 'slow', ms: 4000 } } }, async (h) => {
  for (const n of members(3)) await h.text('ส้ม งานของ ' + n, { name: n });
  await waitFor(() => h.jobStarts().length === 3);
  const d = await h.text('ส้ม งานที่รอ', { name: 'สมาชิก4' });
  const q = await waitFor(() => h.line.sent.find((s) => s.reply_to === d.id && /คิว/.test(s.text)), { timeout: 3000, what: 'ข้อความรับคิว' });
  assert.match(q.text, /1/);
}));

test('AC-FR-18.3 รัน 3 + รอ 5 แล้วมีคำสั่งใหม่ → ได้ข้อความว่าคิวเต็ม และคำสั่งนั้นไม่ถูกทำ', () => withHarness({ control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  for (const n of members(8)) await h.text('ส้ม งานของ ' + n, { name: n });
  const last = await h.text('ส้ม งานที่เกินคิว', { name: 'สมาชิก9' });
  const m = await waitFor(() => h.line.sent.find((s) => s.reply_to === last.id && /เต็ม/.test(s.text)), { timeout: 3000, what: 'ข้อความคิวเต็ม' });
  assert.ok(m);
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 8, { timeout: 40000, what: '8 งานจบ' });
  await sleep(500);
  assert.equal(h.jobStarts().length, 8);
  assert.ok(!h.jobStarts().some((s) => (s.prompt.split('## คำสั่งที่ต้องทำตอนนี้')[1] ?? '').includes('งานที่เกินคิว')));
}));

test('AC-FR-18.4 งานที่รออยู่เริ่มตามลำดับที่เข้ามา (FIFO)', () => withHarness({ env: { MAX_CONCURRENT: '1' }, control: { default: { mode: 'slow', ms: 500 } } }, async (h) => {
  const ns = members(4);
  for (const n of ns) await h.text('ส้ม ลำดับ ' + n, { name: n });
  await waitFor(() => h.jobStarts().length === 4, { timeout: 20000 });
  const order = h.jobStarts().map((s) => ns.find((n) => s.prompt.includes('ลำดับ ' + n)));
  assert.deepEqual(order, ns);
}));

test('AC-FR-18.5 สมาชิกที่มีงานค้างสั่งซ้ำ → ได้ข้อความให้รอก่อน คำสั่งนั้นไม่ถูกทำ แต่คนอื่นสั่งได้ตามปกติ', () => withHarness({ control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  await h.text('ส้ม งานแรกของแอน', { name: 'แอน' });
  await waitFor(() => h.jobStarts().length === 1);
  const again = await h.text('ส้ม งานที่สองของแอน', { name: 'แอน' });
  const m = await waitFor(() => h.line.sent.find((s) => s.reply_to === again.id && /รอ/.test(s.text) && /ก่อน/.test(s.text)), { timeout: 3000, what: 'ข้อความให้รอ' });
  assert.ok(m);
  await h.text('ส้ม งานของบอย', { name: 'บอย' });
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 2, { timeout: 15000 });
  await sleep(400);
  assert.equal(h.jobStarts().length, 2);
  assert.ok(!h.jobStarts().some((s) => (s.prompt.split('## คำสั่งที่ต้องทำตอนนี้')[1] ?? '').includes('งานที่สองของแอน')));
}));

test('AC-FR-18.6 3 งานพร้อมกันของสมาชิกต่างกัน → ผลของแต่ละงานกลับไปที่ผู้สั่ง (อ้างถึงข้อความคำสั่งนั้น) ไม่ปนกัน', () => withHarness({ control: { default: { mode: 'slow', ms: 1200 } } }, async (h) => {
  const cmds = [];
  for (const n of members(3)) cmds.push(await h.text('ส้ม งานของ ' + n, { name: n }));
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 3, { timeout: 20000 });
  await sleep(500);
  for (const c of cmds) {
    const replies = h.line.sent.filter((s) => s.reply_to === c.id);
    assert.equal(replies.filter((s) => /พี่ส้มจำลอง/.test(s.text)).length, 1, 'ผลของคำสั่ง ' + c.id);
  }
  assert.equal(h.line.sent.filter((s) => /พี่ส้มจำลอง/.test(s.text)).length, 3);
}));
