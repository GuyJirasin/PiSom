// FR-21.5 (DEC-06) ระดับหน่วย: สล็อต conversation — ไม่มีสองงานใช้สล็อตเดียวกันพร้อมกัน
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

test('AC-FR-21.5 acquire ได้สล็อตว่างต่ำสุดไม่ซ้ำ หมดแล้วได้ null คืนแล้วใช้ซ้ำได้', async () => {
  const { createSlots } = await load('slots.js');
  const s = createSlots(3);
  const got = [s.acquire(), s.acquire(), s.acquire()];
  assert.deepEqual(got, [0, 1, 2]);
  assert.equal(s.acquire(), null);
  s.release(1);
  assert.equal(s.acquire(), 1);
  s.release(0); s.release(0); // คืนซ้ำไม่พัง
  assert.equal(s.acquire(), 0);
});
