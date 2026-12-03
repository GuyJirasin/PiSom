// FR-06.2, FR-06.3, FR-36 ระดับหน่วย: กฎตั้งชื่อ และการนับ "อ่านแล้ว"
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

test('AC-FR-06.2 validateName: ชื่อว่าง/ยาวเกิน 30/ชื่อสงวน "พี่ส้ม" ถูกปฏิเสธ ชื่อปกติผ่าน', async () => {
  const { validateName } = await load('members.js');
  for (const bad of ['', '   ', 'ก'.repeat(31), 'พี่ส้ม', ' พี่ส้ม ', undefined]) {
    const r = validateName(bad);
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.ok(r.reason, 'ต้องมีเหตุผล');
  }
  for (const good of ['แอน', 'ก'.repeat(30), 'John Smith', 'บอย 😀']) assert.equal(validateName(good).ok, true, good);
});

test('AC-FR-06.3 pickName: ชื่อซ้ำต่อเลข "แอน 2", "แอน 3" และไม่ซ้ำกับใคร', async () => {
  const { pickName } = await load('members.js');
  assert.equal(pickName('แอน', []), 'แอน');
  assert.equal(pickName('แอน', ['แอน']), 'แอน 2');
  assert.equal(pickName('แอน', ['แอน', 'แอน 2']), 'แอน 3');
  assert.equal(pickName('แอน', ['แอน', 'แอน 3']), 'แอน 2');
  assert.equal(pickName('บอย', ['แอน']), 'บอย');
});

test('AC-FR-36.1 readCount นับสมาชิกที่ read_upto >= seq ของข้อความ (รวมข้อความก่อนหน้าที่อ่านผ่านมาแล้ว)', async () => {
  const { readCount } = await load('members.js');
  const members = [{ clientId: 'a', readUpto: 10 }, { clientId: 'b', readUpto: 5 }, { clientId: 'c', readUpto: 0 }];
  assert.equal(readCount({ seq: 3, senderId: 'x' }, members), 2);
  assert.equal(readCount({ seq: 7, senderId: 'x' }, members), 1);
  assert.equal(readCount({ seq: 11, senderId: 'x' }, members), 0);
});

test('AC-FR-36.2 readCount ไม่นับผู้ส่ง และไม่นับพี่ส้ม', async () => {
  const { readCount } = await load('members.js');
  const members = [{ clientId: 'a', readUpto: 10 }, { clientId: 'b', readUpto: 10 }, { clientId: 'bot', readUpto: 10 }];
  assert.equal(readCount({ seq: 3, senderId: 'a' }, members), 1);
  assert.equal(readCount({ seq: 3, senderId: 'bot' }, members.filter((m) => m.clientId !== 'bot')), 2);
});
