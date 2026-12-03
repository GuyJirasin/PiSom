// FR-06, FR-07, FR-08, NFR-01: ทางเข้า webhook
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, sleep } from '../helpers/harness.js';
import { textEvent, OTHER_GROUP_ID, GROUP_ID, joinEvent } from '../tools/fake-line.js';

test('AC-FR-06.1 webhook จากกลุ่มอื่น ไม่เก็บ ไม่เรียก agy ไม่ตอบ', () => withHarness(async (h) => {
  const r = await h.text('ส้ม ช่วยสรุปหน่อย', { groupId: OTHER_GROUP_ID });
  assert.equal(r.status, 200);
  await sleep(600);
  assert.equal(h.messages().length, 0);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-06.2 webhook จากแชท 1:1 และห้องหลายคน ไม่เก็บ ไม่เรียก agy ไม่ตอบ', () => withHarness(async (h) => {
  await h.text('ส้ม ช่วยหน่อย', { sourceType: 'user' });
  await h.text('ส้ม ช่วยหน่อย', { sourceType: 'room' });
  await sleep(600);
  assert.equal(h.messages().length, 0);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-06.3 ยังไม่ได้ตั้ง groupId → ไม่เก็บข้อความใดเลย', () => withHarness({ noGroup: true }, async (h) => {
  await h.text('ข้อความธรรมดา', {});
  await h.text('ส้ม ช่วยหน่อย', { groupId: OTHER_GROUP_ID });
  await sleep(600);
  assert.equal(h.messages().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-06.4 ยังไม่ได้ตั้ง groupId → log แสดง groupId แต่ไม่บันทึกเนื้อหาข้อความ', () => withHarness({ noGroup: true }, async (h) => {
  const secretText = 'เนื้อหาลับห้ามอยู่ใน-log-' + Date.now();
  await h.text(secretText, {});
  await sleep(600);
  const logDir = path.join(h.liveDir, 'logs');
  const all = fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => fs.readFileSync(path.join(logDir, f), 'utf8')).join('\n') : '';
  assert.ok(all.includes(GROUP_ID), 'log ต้องมี groupId');
  assert.ok(!all.includes(secretText), 'log ต้องไม่มีเนื้อหาข้อความ');
}));

test('AC-FR-07.1 signature ผิดหรือไม่มี → ปฏิเสธ ไม่เก็บ ไม่เรียก agy', () => withHarness(async (h) => {
  const wrong = await h.send(textEvent('ส้ม ช่วยหน่อย'), { secret: 'secret-ผิด' });
  const missing = await h.send(textEvent('ส้ม ช่วยหน่อย'), { signature: null });
  for (const r of [wrong, missing]) assert.ok(r.status >= 400 && r.status < 500, 'status ' + r.status);
  await sleep(500);
  assert.equal(h.messages().length, 0);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-07.2 signature ถูก → ประมวลผลตามปกติ', () => withHarness(async (h) => {
  const r = await h.text('สวัสดีทุกคน');
  assert.equal(r.status, 200);
  await sleep(300);
  assert.equal(h.messages().length, 1);
}));

test('AC-NFR-01.1 webhook ที่ทำให้เกิดงานนานตอบ 200 ภายใน 2 วินาที ไม่รอ agy', () => withHarness({ control: { default: { mode: 'slow', ms: 6000 } } }, async (h) => {
  const r = await h.text('ส้ม ช่วยหาข้อมูลให้หน่อย');
  assert.equal(r.status, 200);
  assert.ok(r.ms < 2000, `ตอบช้า ${r.ms} ms`);
}));

test('AC-FR-08.1 join event ของกลุ่มเป้าหมาย → ส่งข้อความแจ้ง 1 ข้อความ ว่าข้อความและรูปถูกเก็บและส่งให้ AI', () => withHarness(async (h) => {
  await h.join();
  await h.waitSent(1);
  await sleep(500);
  assert.equal(h.line.sent.length, 1);
  const t = h.line.sent[0].text;
  assert.match(t, /เก็บ/);
  assert.match(t, /รูป/);
  assert.match(t, /AI|เอไอ/);
}));

test('AC-FR-08.3 join กลุ่มที่ไม่ใช่กลุ่มเป้าหมาย → แจ้งได้ แต่ไม่เก็บข้อความใดของกลุ่มนั้น', () => withHarness(async (h) => {
  await h.join({ groupId: OTHER_GROUP_ID });
  await h.text('ข้อความในกลุ่มอื่น', { groupId: OTHER_GROUP_ID });
  await sleep(600);
  assert.equal(h.messages().length, 0);
  assert.ok(h.line.sent.length <= 1);
}));
