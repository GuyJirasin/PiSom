// FR-16.2, FR-30.3, FR-30.4 และ AC-FR-19.5 (ข้อความ error ไม่มี stack/พาธ/secret)
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

const BAD_PATH = /C:\\|C:\/|file:\/\/|Jirasin/i;
const MD = /\*\*|__|`|\[[^\]]+\]\([^)]*\)|^#{1,6}\s/m;

test('AC-FR-16.2 ไม่มีพาธเครื่องและ markdown ในข้อความที่ส่ง', async () => {
  const { sanitize } = await load('sanitize.js');
  const dirty = [
    'ผลงานอยู่ที่ **file:///C:/Users/Jirasin/PiSom/live/workspace/public/x/index.html** เรียบร้อย',
    'ดู [รายงาน](C:\\Users\\Jirasin\\a.html) และ `โค้ด` ด้วย',
    '# หัวข้อ\n__ตัวหนา__ ที่ D:\\Uni\\year2\\ms2026\\PiSom\\live\\x.txt',
  ];
  for (const d of dirty) {
    const out = sanitize(d);
    assert.doesNotMatch(out, BAD_PATH, out);
    assert.doesNotMatch(out, MD, out);
    assert.doesNotMatch(out, /[A-Z]:\\/, out);
  }
});

test('AC-FR-16.2 ลิงก์ markdown ของเว็บจริงถูกแปลงเป็น "ข้อความ: ลิงก์" ไม่เสียลิงก์', async () => {
  const { sanitize } = await load('sanitize.js');
  const out = sanitize('อ่านต่อที่ [ข่าว](https://example.com/a?b=1) ค่ะ');
  assert.match(out, /ข่าว: https:\/\/example\.com\/a\?b=1/);
  assert.doesNotMatch(out, /\]\(/);
});

test('AC-FR-30.3 ข้อความที่ไม่ยาวเกิน 1,000 ตัวอักษรส่งต่อได้ตามเดิม และไม่เรียกย่อ', async () => {
  const { finalize } = await load('sanitize.js');
  let shorten = 0;
  const r = await finalize('สวัสดีค่ะ', { shorten: async () => { shorten++; return 'x'; } });
  assert.equal(r.text, 'สวัสดีค่ะ');
  assert.equal(shorten, 0);
  assert.ok(r.text.length <= 1000);
});

test('AC-FR-30.4 ยาวเกิน 1,000 → ขอให้ย่อ 1 ครั้ง ถ้าย่อสำเร็จใช้ฉบับย่อ', async () => {
  const { finalize } = await load('sanitize.js');
  let calls = 0;
  const r = await finalize('ก'.repeat(1500), { shorten: async () => { calls++; return 'สรุปสั้นๆ ค่ะ'; } });
  assert.equal(calls, 1);
  assert.equal(r.text, 'สรุปสั้นๆ ค่ะ');
});

test('AC-FR-30.4 ถ้ายังยาวเกิน → ตัดและต่อท้ายว่าตัดแล้ว ยาวไม่เกิน 1,000 และย่อแค่ 1 ครั้ง', async () => {
  const { finalize } = await load('sanitize.js');
  let calls = 0;
  const r = await finalize('ก'.repeat(1500), { shorten: async () => { calls++; return 'ข'.repeat(1200); } });
  assert.equal(calls, 1);
  assert.ok(r.text.length <= 1000, `ยาว ${r.text.length}`);
  assert.match(r.text, /ตัดข้อความแล้ว/);
});

test('AC-FR-19.5 ข้อความ error ที่ส่งเข้ากลุ่มไม่มี stack trace พาธเครื่อง หรือ secret', async () => {
  const { describeError } = await load('sanitize.js');
  const raw = 'Error: internal tool failure at C:\\Users\\Jirasin\\x.js:10\n    at run (file:///C:/Users/Jirasin/y.js:5:1)\n token=test-channel-access-token-ABCDEFGHIJKLMNOP';
  const out = describeError(raw, { secrets: ['test-channel-access-token-ABCDEFGHIJKLMNOP'] });
  assert.doesNotMatch(out, /\n\s+at /);
  assert.doesNotMatch(out, BAD_PATH);
  assert.doesNotMatch(out, /test-channel-access-token/);
  assert.ok(out.length > 0 && out.length <= 300);
});
