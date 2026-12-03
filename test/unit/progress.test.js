// DEC-07 (สนับสนุน FR-15.3 [HUMAN]): ข้อความความคืบหน้าสร้างจากชื่อ tool ใน stream
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

test('AC-FR-15.3 (สนับสนุน) tool ค้นเว็บ → ข้อความบอกว่ากำลังค้นข้อมูล', async () => {
  const { progressText } = await load('progress.js');
  assert.match(progressText('search_web'), /ค้น/);
});

test('AC-FR-15.3 (สนับสนุน) tool ที่ไม่รู้จักได้ข้อความทั่วไป ไม่เปิดเผยชื่อ tool หรือพาธ และไม่ว่าง', async () => {
  const { progressText } = await load('progress.js');
  const t = progressText('some_unknown_tool_xyz');
  assert.ok(t.length > 3);
  assert.doesNotMatch(t, /some_unknown_tool_xyz|C:\\|file:\/\//);
});
