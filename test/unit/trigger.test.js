// FR-10: trigger ชั้นแรก (ไม่ใช้ AI)  คืนค่า 'none' | 'candidate' (ต้องผ่านชั้น 2) | 'direct' (ข้ามชั้น 2)
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

const ctx = { botMessageIds: new Set(['BOTMSG1']) };
const L1 = async (msg) => (await load('trigger.js')).layer1(msg, ctx);

test('AC-FR-10.1 ข้อความที่ไม่มีคำว่า ส้ม ไม่มี @mention ไม่ใช่ reply บอท → none', async () => {
  for (const text of ['วันนี้กินอะไรดี', 'ประชุมกี่โมง', 'hello', 'ขอบคุณนะ', '']) {
    assert.equal(await L1({ text, mentionsBot: false, quotedMessageId: undefined }), 'none', text);
  }
  // reply ข้อความของคนอื่น (ไม่ใช่บอท) ต้องไม่ถือว่าเรียก
  assert.equal(await L1({ text: 'จริงด้วย', mentionsBot: false, quotedMessageId: 'USERMSG9' }), 'none');
});

test('AC-FR-10.2 ข้อความที่มี "พี่ส้ม" หรือ "ส้ม" → candidate (ผ่านเข้าชั้น AI)', async () => {
  for (const text of ['พี่ส้มครับ ค้นให้หน่อย', 'ส้ม ช่วยสรุปหน่อย', 'ส้มตำเผ็ดไหม', 'ซื้อส้มมาฝากหน่อย', 'ขอบคุณพี่ส้มนะ']) {
    assert.equal(await L1({ text, mentionsBot: false }), 'candidate', text);
  }
});

test('AC-FR-10.3 @mention บอท หรือ reply ข้อความของบอท โดยไม่มีคำว่า ส้ม → direct', async () => {
  assert.equal(await L1({ text: '@พี่ส้ม ช่วยหน่อย'.replace('ส้ม', 'bot'), mentionsBot: true }), 'direct');
  assert.equal(await L1({ text: 'ขอบคุณ', mentionsBot: false, quotedMessageId: 'BOTMSG1' }), 'direct');
});
