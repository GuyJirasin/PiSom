// FR-04, FR-22.2, FR-24.2, FR-29.1 ระดับหน่วย: ประกอบ prompt และไฟล์แชทรายวัน
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';

const m = (id, ts, text, extra = {}) => ({ id, ts, sender_id: 'U1', sender_name: extra.name ?? 'แอน', kind: 'text', text, file_path: null, ...extra });
const NOW = Date.parse('2026-12-03T10:30:00+07:00');
const base = (over = {}) => ({
  now: NOW,
  tokenDir: 'public/TOKEN_ABCDEFGHIJKLMNOPQRSTUV',
  chatFile: 'chat/2026-12-03.md',
  newMessages: [],
  artifacts: [],
  request: { senderName: 'แอน', text: 'ส้ม ช่วยสรุปหน่อย', imagePaths: [] },
  ...over,
});

test('AC-FR-04.1 prompt มีข้อความที่ไม่ได้เรียกบอท 3 ข้อความครบตามลำดับ ตามด้วยข้อความที่เรียก', async () => {
  const { buildPrompt } = await load('context.js');
  const p = buildPrompt(base({ newMessages: [m('1', 1, 'ข้อความแรก'), m('2', 2, 'ข้อความสอง'), m('3', 3, 'ข้อความสาม')] }));
  const i1 = p.indexOf('ข้อความแรก'), i2 = p.indexOf('ข้อความสอง'), i3 = p.indexOf('ข้อความสาม'), ic = p.indexOf('ส้ม ช่วยสรุปหน่อย');
  assert.ok(i1 >= 0 && i2 > i1 && i3 > i2 && ic > i3, `ลำดับผิด ${[i1, i2, i3, ic]}`);
});

test('AC-FR-04.2 prompt ชี้ไปที่ไฟล์แชทของวันนี้ทั้งวัน ไม่ใช่เฉพาะข้อความใหม่', async () => {
  const { buildPrompt } = await load('context.js');
  assert.match(buildPrompt(base()), /chat\/2026-12-03\.md/);
});

test('AC-FR-04.2 ไฟล์แชทรายวันมีทุกข้อความของวันนั้น เรียงตามเวลา มีชื่อผู้ส่งและเวลา (Asia/Bangkok)', async () => {
  const { renderChatDay } = await load('context.js');
  const t = Date.parse('2026-12-03T09:05:00+07:00');
  const md = renderChatDay([m('a', t, 'สวัสดี'), m('b', t + 60000, 'หิวจัง', { name: 'บอย' })]);
  assert.ok(md.indexOf('สวัสดี') < md.indexOf('หิวจัง'));
  assert.match(md, /แอน/); assert.match(md, /บอย/);
  assert.match(md, /09:05/);
});

test('AC-FR-04.3 ข้อความรูปปรากฏเป็นการอ้างถึงไฟล์ของรูปนั้น (เส้นทางสัมพัทธ์กับโฟลเดอร์ทำงาน)', async () => {
  const { renderChatDay } = await load('context.js');
  const md = renderChatDay([m('img1', 1, '', { kind: 'image', file_path: 'chat/img/img1.png' }), m('img2', 2, '', { kind: 'image', file_path: null })]);
  assert.match(md, /chat\/img\/img1\.png/);
  assert.match(md, /รูปภาพ \(โหลดไม่ได้\)/);
});

test('AC-FR-04.3 placeholder ของสติกเกอร์/ไฟล์/เสียง/วิดีโอ ไม่อ้างไฟล์', async () => {
  const { renderChatDay } = await load('context.js');
  const md = renderChatDay(['sticker', 'file', 'audio', 'video'].map((k, i) => m('k' + i, i, '', { kind: k })));
  for (const w of ['[สติกเกอร์]', '[ไฟล์]', '[เสียง]', '[วิดีโอ]']) assert.ok(md.includes(w), w);
});

test('AC-FR-22.2 prompt มีรายการผลงานเดิมพร้อมลิงก์', async () => {
  const { buildPrompt } = await load('context.js');
  const p = buildPrompt(base({ artifacts: [{ token: 'OLD1', title: 'เว็บร้านกาแฟ', url: 'https://x.example/s/OLD1/' }] }));
  assert.match(p, /เว็บร้านกาแฟ/);
  assert.match(p, /https:\/\/x\.example\/s\/OLD1\//);
});

test('AC-FR-24.2 prompt ระบุค่าเริ่มต้นการสรุป: วันนี้ 00:00 ถึงตอนนี้ เขตเวลา Asia/Bangkok และบอกวันที่ปัจจุบัน', async () => {
  const { buildPrompt } = await load('context.js');
  const p = buildPrompt(base());
  assert.match(p, /Asia\/Bangkok/);
  assert.match(p, /00:00/);
  assert.match(p, /2026-12-03/);
  assert.match(p, /สรุป/);
});

test('AC-FR-29.1 prompt มีข้อห้าม 3 ข้อ (ไม่จ่ายเงิน ไม่ล็อกอิน ไม่ส่งออกนอกกลุ่ม)', async () => {
  const { buildPrompt } = await load('context.js');
  const p = buildPrompt(base());
  assert.match(p, /ไม่จ่ายเงิน/);
  assert.match(p, /ไม่ล็อกอิน/);
  assert.match(p, /ไม่ส่ง\S*ออกนอกกลุ่ม/);
});

test('AC-FR-22.1 prompt สั่งให้สร้างผลงานในโฟลเดอร์ public/<token> ของงานนี้', async () => {
  const { buildPrompt } = await load('context.js');
  assert.match(buildPrompt(base()), /public\/TOKEN_ABCDEFGHIJKLMNOPQRSTUV/);
});
