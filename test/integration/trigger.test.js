// FR-10.1, 10.3, FR-11.3, FR-12.1, FR-13.1 ระดับ server (ชั้น 2 ใช้ stub ที่ตัดสินด้วยคำง่ายๆ ส่วนของจริงอยู่ใน test:live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, sleep, waitFor, waitText } from '../helpers/harness.js';

test('AC-FR-10.1 ข้อความที่ไม่ใช่การเรียก ไม่เรียก agy (ทั้งงานหลักและชั้น 2) และไม่ตอบ', () => withHarness(async (h) => {
  for (const t of ['วันนี้ประชุมกี่โมง', 'ขอบคุณนะ', 'ฝนตกอีกแล้ว']) await h.text(t);
  await sleep(800);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.stubEvents().filter((e) => e.event === 'classify').length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-10.3 @mention บอท และ reply ข้อความของบอท โดยไม่มีคำว่า "ส้ม" → เรียกตรงๆ ข้ามชั้น 2', () => withHarness(async (h) => {
  await h.text('ช่วยดูให้หน่อย', { mentionBot: true });
  await waitFor(() => h.jobStarts().length === 1, { what: 'งานจาก @mention' });
  await h.waitJobDone();
  await waitText(h, /พี่ส้มจำลอง/);
  const botMsg = h.line.sent.find((s) => /พี่ส้มจำลอง/.test(s.text));
  await h.text('ขอบคุณ ขอเพิ่มอีกหน่อย', { quotedMessageId: botMsg.id });
  await waitFor(() => h.jobStarts().length === 2, { what: 'งานจาก reply' });
  assert.equal(h.stubEvents().filter((e) => e.event === 'classify').length, 0, 'ต้องข้ามชั้น 2');
}));

test('AC-FR-11.3 ข้อความที่ชั้น 2 ตัดสินว่าไม่ใช่การเรียก ยังถูกเก็บ และไม่มีการตอบ', () => withHarness(async (h) => {
  await h.text('ส้มตำเผ็ดไหม');
  await waitFor(() => h.stubEvents().some((e) => e.event === 'classify'), { what: 'ชั้น 2 ตัดสิน' });
  await sleep(500);
  assert.ok(h.messages().some((m) => m.text === 'ส้มตำเผ็ดไหม'));
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-12.1 คำสั่งเดียวกันจากผู้ส่ง 2 คน ถูกประมวลผลเหมือนกัน ไม่มีรายชื่ออนุญาต', () => withHarness(async (h) => {
  await h.text('ส้ม ช่วยสรุปหน่อย', { userId: 'Uaaa' });
  await h.waitJobDone();
  await h.text('ส้ม ช่วยสรุปหน่อย', { userId: 'Ubbb' });
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 2, { what: 'งานที่ 2 จบ', timeout: 15000 });
  assert.equal(h.jobStarts().length, 2);
  assert.ok(h.line.sent.every((s) => !/ไม่มีสิทธิ์|ไม่อนุญาต/.test(s.text)));
}));

test('AC-FR-13.1 คำสั่งที่ถูกเรียกต้องมีข้อความตอบอย่างน้อย 1 ข้อความที่เป็นผลหรือคำขอโทษ ไม่เงียบ', async () => {
  for (const [mode, re] of [['ok', /พี่ส้มจำลอง/], ['error', /ขอโทษ/]]) {
    await withHarness({ control: { default: { mode } } }, async (h) => {
      await h.text('ส้ม ช่วยหน่อย');
      await waitText(h, re, { timeout: 15000 });
    });
  }
});
