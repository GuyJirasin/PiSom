// FR-04, FR-21, FR-22, FR-23.1, FR-29.1 (บริบทมาจากแชทเว็บ): บริบทและ conversation ที่ส่งให้ agy (ตรวจจาก prompt/argv ที่ stub บันทึก)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, sleep, waitFor, waitText, todayBangkok } from '../helpers/harness.js';

const FINAL = /พี่ส้มจำลอง/;
const real = (p) => fs.realpathSync(p);
const ws = (h) => path.join(h.liveDir, 'workspace');

test('AC-FR-04.1 ข้อความที่ไม่ได้เรียกบอท 3 ข้อความ + ข้อความที่เรียก ถูกส่งให้ agy ครบตามลำดับ', () => withHarness(async (h) => {
  const t0 = Date.now() - 20000;
  await h.text('ข้อความแรกที่ไม่ได้เรียก', { ts: t0 });
  await h.text('ข้อความสองที่ไม่ได้เรียก', { ts: t0 + 1000 });
  await h.text('ข้อความสามที่ไม่ได้เรียก', { ts: t0 + 2000 });
  await h.text('ส้ม ช่วยสรุปหน่อย', { ts: t0 + 3000 });
  await waitText(h, FINAL, { timeout: 15000 });
  const p = h.jobStarts()[0].prompt;
  const idx = ['ข้อความแรกที่ไม่ได้เรียก', 'ข้อความสองที่ไม่ได้เรียก', 'ข้อความสามที่ไม่ได้เรียก', 'ส้ม ช่วยสรุปหน่อย'].map((s) => p.indexOf(s));
  assert.ok(idx.every((i) => i >= 0) && idx.every((v, i) => i === 0 || v > idx[i - 1]), 'ลำดับ/ครบไม่ถูก ' + idx);
}));

test('AC-FR-04.2 agent เข้าถึงแชทของวันนี้ทั้งหมดได้ (ไฟล์แชทรายวันมีข้อความเก่ากว่างานก่อนหน้าด้วย)', () => withHarness(async (h) => {
  await h.text('ข้อความเก่าตั้งแต่เช้า');
  await h.text('ส้ม งานแรก');
  await waitText(h, FINAL, { timeout: 15000 });
  await h.text('ข้อความใหม่หลังงานแรก');
  await h.text('ส้ม งานสอง');
  await waitFor(() => h.jobStarts().length === 2, { timeout: 15000 });
  const file = path.join(ws(h), 'chat', todayBangkok() + '.md');
  assert.ok(fs.existsSync(file), 'ต้องมีไฟล์แชทวันนี้');
  const md = fs.readFileSync(file, 'utf8');
  for (const s of ['ข้อความเก่าตั้งแต่เช้า', 'ข้อความใหม่หลังงานแรก', 'ส้ม งานสอง']) assert.ok(md.includes(s), s);
  assert.match(h.jobStarts()[1].prompt, new RegExp(`chat/${todayBangkok()}\\.md`));
}));

test('AC-FR-04.3 / AC-FR-23.1 รูปที่ส่งในกลุ่มถูกอ้างถึงเป็นไฟล์ที่มีอยู่จริง และเป็นไฟล์ของรูปนั้น', () => withHarness(async (h) => {
  const img = await h.image();
  await waitFor(() => h.messages().some((m) => m.id === img.id && m.file_path));
  await h.text('ส้ม รูปนี้คืออะไร');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  const rel = h.messages().find((m) => m.id === img.id).file_path;
  const p = h.jobStarts()[0].prompt;
  assert.ok(p.includes(rel), 'prompt ต้องอ้างถึง ' + rel);
  assert.ok(fs.existsSync(path.join(ws(h), rel)));
  assert.ok(rel.includes(img.id), 'ไฟล์ต้องผูกกับ message id ของรูปนั้น');
}));

test('AC-FR-21.1 งาน 2 งานต่อกัน → งานที่ 2 ใช้ conversation เดิม (ไม่เปิดใหม่)', () => withHarness(async (h) => {
  await h.text('ส้ม งานแรก');
  await waitFor(() => h.jobs().some((j) => j.status === 'done'), { timeout: 15000 });
  await h.text('ส้ม งานสอง');
  await waitFor(() => h.jobStarts().length === 2, { timeout: 15000 });
  const [a, b] = h.jobStarts();
  assert.equal(a.conversation, undefined);
  assert.ok(b.conversation, 'งานที่ 2 ต้องมี --conversation');
  assert.equal(b.conversation, h.jobs()[0].conversation_id);
}));

test('AC-FR-21.2 conversation เดิมโหลดไม่ได้ → เปิดใหม่และทำต่อได้ พร้อมแจ้งสั้นๆ', () => withHarness(async (h) => {
  await h.text('ส้ม งานแรก');
  await waitFor(() => h.jobs().some((j) => j.status === 'done'), { timeout: 15000 });
  h.setControl({ default: { mode: 'ok' }, rejectConversation: true });
  await h.text('ส้ม งานสอง');
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 2, { timeout: 15000, what: 'งานที่ 2 จบหลังเปิด conversation ใหม่' });
  const starts = h.jobStarts();
  assert.ok(starts.some((s) => s.conversation) && starts.at(-1).conversation === undefined, 'ต้องลองใหม่โดยไม่ใช้ --conversation');
  assert.ok(h.line.sent.some((s) => /(เริ่ม|เปิด).*(ใหม่)|คุยต่อ|ความจำ/.test(s.text)), 'ต้องแจ้งในกลุ่ม');
}));

test('AC-FR-21.3 เรียก agy พร้อมตั้ง compact อัตโนมัติที่ 80%', () => withHarness(async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  assert.equal(h.jobStarts()[0].autoCompact, '80%');
}));

test('AC-FR-22.1 agy ทำงานในโฟลเดอร์ทำงานของกลุ่ม และ prompt สั่งให้สร้างผลงานในโฟลเดอร์นี้', () => withHarness(async (h) => {
  await h.text('ส้ม ทำเว็บหน่อย');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  const s = h.jobStarts()[0];
  assert.equal(real(s.cwd), real(ws(h)));
  assert.match(s.prompt, /public\/[A-Za-z0-9_-]{32,}/);
  assert.ok(s.argv.includes('--dangerously-skip-permissions'));
  assert.ok(s.argv.includes('stream-json'));
}));

test('AC-FR-22.2 เคยสร้างผลงานแล้ว → งานถัดไปมีรายการผลงานเดิมพร้อมลิงก์', () => withHarness({ control: { default: { mode: 'web' } } }, async (h) => {
  await h.text('ส้ม ทำเว็บร้านกาแฟ');
  const m = await waitText(h, /\/s\/[A-Za-z0-9_-]{32,}/, { timeout: 15000 });
  const url = m.text.match(/https?:\/\/\S+\/s\/[A-Za-z0-9_-]{32,}\/?/)[0];
  await h.text('ส้ม แก้สีเว็บเป็นฟ้า');
  await waitFor(() => h.jobStarts().length === 2, { timeout: 15000 });
  assert.ok(h.jobStarts()[1].prompt.includes(url.replace(/\/$/, '')), 'prompt ต้องมีลิงก์ผลงานเดิม');
}));

test('AC-FR-29.1 prompt ที่ส่งให้ agy มีข้อห้าม 3 ข้อครบ', () => withHarness(async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  const p = h.jobStarts()[0].prompt;
  assert.match(p, /ไม่จ่ายเงิน/);
  assert.match(p, /ไม่ล็อกอิน/);
  assert.match(p, /ไม่ส่ง\S*ออกนอกกลุ่ม/);
}));

test('AC-FR-24.2 งานสั่งสรุปแชท: prompt ระบุวันนี้ เขตเวลา Asia/Bangkok และไฟล์แชทของวันนี้', () => withHarness(async (h) => {
  await h.text('ส้ม สรุปแชทวันนี้');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  const p = h.jobStarts()[0].prompt;
  assert.match(p, /Asia\/Bangkok/);
  assert.ok(p.includes(todayBangkok()));
}));

test('AC-FR-21.5 งาน 2 งานที่รันพร้อมกันไม่ใช้ conversation เดียวกัน (สล็อตแยก) และทั้งคู่จบสำเร็จ', () => withHarness({ control: { default: { mode: 'slow', ms: 1500 } } }, async (h) => {
  await h.text('ส้ม งานตั้งต้น', { name: 'แอน' });
  await waitFor(() => h.jobs().some((j) => j.status === 'done'), { timeout: 15000 });
  const base = h.jobs()[0].conversation_id;
  assert.ok(base);
  await h.text('ส้ม งานคู่ A', { name: 'แอน' });
  await h.text('ส้ม งานคู่ B', { name: 'บอย' });
  await waitFor(() => h.jobs().filter((j) => j.status === 'done').length === 3, { timeout: 20000, what: '3 งานจบ' });
  const [, x, y] = h.jobStarts();
  const used = [x.conversation, y.conversation].filter(Boolean);
  assert.equal(new Set(used).size, used.length, 'สองงานพร้อมกันใช้ conversation ซ้ำกัน: ' + used);
  assert.ok(h.jobs().every((j) => j.status === 'done'));
}));

test('AC-FR-22.4 สภาพแวดล้อมที่ส่งให้ agy ไม่มี secret ของระบบ (ตัวแปรชื่อ SECRET/TOKEN/PASSWORD/API_KEY)', () => withHarness({ env: { PISOM_SECRET_TOKEN: 'sk-should-not-reach-agent' } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  assert.equal(h.jobStarts()[0].secretEnv, null);
  assert.ok(!h.jobStarts()[0].prompt.includes('sk-should-not-reach-agent'));
}));
