const FINAL = /พี่ส้มจำลอง/;
// FR-15, FR-16.1, FR-16.2, FR-30.3, FR-30.4 ระดับ server: คำตอบสุดท้ายผ่าน sanitize ก่อนส่งเข้ากลุ่ม
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, sleep, waitFor, waitText } from '../helpers/harness.js';
import { ACK_PHRASES } from '../../src/messages.js';

const finals = (h) => h.line.sent.filter((s) => !ACK_PHRASES.includes(s.text));

test('AC-FR-16.2 agy ตอบเป็น markdown พร้อมพาธเครื่อง → ข้อความที่ส่งเข้ากลุ่มสะอาด', () => withHarness({ control: { default: { mode: 'dirty' } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitFor(() => h.jobs().some((j) => j.status === 'done') && finals(h).length >= 1, { timeout: 15000 });
  for (const s of finals(h)) {
    assert.doesNotMatch(s.text, /C:\\|C:\/|file:\/\/|Jirasin/);
    assert.doesNotMatch(s.text, /\*\*|\]\(/);
  }
}));

test('AC-FR-30.3 ข้อความตอบที่ส่งทุกข้อความไม่เกิน 1,000 ตัวอักษร', () => withHarness({ control: { default: { mode: 'long' }, shortenWorks: true } }, async (h) => {
  await h.text('ส้ม ช่วยเขียนยาวๆ');
  await waitFor(() => h.jobs().some((j) => j.status === 'done'), { timeout: 15000 });
  for (const s of h.line.sent) assert.ok(s.text.length <= 1000, 'ยาว ' + s.text.length);
}));

test('AC-FR-30.4 (stub) ตอบยาวเกิน → ขอให้ย่อ 1 ครั้งใน conversation เดิม', () => withHarness({ control: { default: { mode: 'long' }, shortenWorks: true } }, async (h) => {
  await h.text('ส้ม ช่วยเขียนยาวๆ');
  await waitText(h, /สรุปสั้นๆ/, { timeout: 15000 });
  const starts = h.jobStarts();
  assert.equal(starts.length, 2, 'ต้องเรียกเพิ่ม 1 ครั้งเพื่อย่อ');
  assert.match(starts[1].prompt, /ย่อ/);
  assert.equal(starts[1].conversation, h.jobs()[0].conversation_id);
}));

test('AC-FR-30.4 (stub) ย่อแล้วยังยาว → ตัดและต่อท้ายว่าตัดแล้ว ข้อความที่ส่งไม่เกิน 1,000', () => withHarness({ control: { default: { mode: 'long' }, shortenWorks: false } }, async (h) => {
  await h.text('ส้ม ช่วยเขียนยาวๆ');
  const m = await waitText(h, /ตัดข้อความแล้ว/, { timeout: 15000 });
  assert.ok(m.text.length <= 1000);
  assert.equal(h.jobStarts().length, 2, 'ย่อแค่ 1 ครั้ง');
}));

test('AC-FR-15.1 (stub) งานนานเกินเกณฑ์ → มีข้อความอัปเดตความคืบหน้า ห่างจากข้อความก่อนหน้าอย่างน้อยตามที่ตั้ง', () => withHarness({
  env: { PROGRESS_FIRST_MS: '400', PROGRESS_GAP_MS: '900' },
  control: { default: { mode: 'steps', steps: [{ tool: 'search_web', delayMs: 1500 }, { tool: 'write_file', delayMs: 1500 }] } },
}, async (h) => {
  await h.text('ส้ม ช่วยค้นหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const s = h.line.sent;
  assert.ok(s.length >= 3, 'ต้องมี ack + ความคืบหน้า + ผลลัพธ์ แต่มี ' + s.length);
  const progress = s.slice(1, -1);
  assert.ok(progress.length >= 1);
  for (let i = 1; i < s.length - 1; i++) assert.ok(s[i].t - s[i - 1].t >= 900 - 50, 'ห่างกันน้อยเกินไป');
}));

test('AC-FR-15.2 (stub) งานนานมาก → ข้อความอัปเดตไม่เกิน 2 ข้อความต่องาน', () => withHarness({
  env: { PROGRESS_FIRST_MS: '200', PROGRESS_GAP_MS: '300' },
  control: { default: { mode: 'slow', ms: 4000 } },
}, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const progress = h.line.sent.slice(1, -1);
  assert.ok(progress.length <= 2, 'อัปเดต ' + progress.length + ' ข้อความ');
}));

test('AC-FR-16.1 งานสำเร็จ: ผลลัพธ์พร้อมลิงก์อยู่ในข้อความเดียว', () => withHarness({ control: { default: { mode: 'web' } } }, async (h) => {
  await h.text('ส้ม ทำเว็บให้หน่อย');
  await waitText(h, /\/s\//, { timeout: 15000 });
  await sleep(500);
  const withLink = h.line.sent.filter((s) => /\/s\/[A-Za-z0-9_-]{32,}/.test(s.text));
  assert.equal(withLink.length, 1);
  assert.ok(FINAL.test(withLink[0].text) || withLink[0].text.length > 10);
}));
