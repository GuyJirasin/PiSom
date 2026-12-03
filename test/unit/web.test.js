// FR-28.2 ระดับหน่วย: token ของผลงานสุ่มและเดายาก
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

test('AC-FR-28.2 token ไม่ซ้ำกัน ยาวพอ และเป็น base64url ที่เดาไม่ได้', async () => {
  const { newToken } = await load('web.js');
  const set = new Set(Array.from({ length: 200 }, () => newToken()));
  assert.equal(set.size, 200);
  for (const t of set) assert.match(t, /^[A-Za-z0-9_-]{32,}$/);
});
