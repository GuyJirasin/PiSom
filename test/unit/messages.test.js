// FR-14: คลังคำตอบรับอัตโนมัติ
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

test('AC-FR-14.8 คลังคำตอบรับมีอย่างน้อย 20 ประโยค ไม่ซ้ำ ไม่ว่าง และไม่เกิน 100 ตัวอักษร', async () => {
  const { ACK_PHRASES } = await load('messages.js');
  assert.ok(ACK_PHRASES.length >= 20, 'มี ' + ACK_PHRASES.length);
  assert.equal(new Set(ACK_PHRASES).size, ACK_PHRASES.length, 'มีประโยคซ้ำ');
  for (const p of ACK_PHRASES) assert.ok(p.trim() && [...p].length <= 100, 'ไม่ผ่าน: ' + p);
});
