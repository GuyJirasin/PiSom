// FR-16.2, FR-30.3, FR-30.4 ระดับ server: คำตอบสุดท้ายผ่าน sanitize ก่อนส่งเข้ากลุ่ม
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, waitFor, waitText } from '../helpers/harness.js';

const finals = (h) => h.line.sent.slice(1);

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
