// FR-01, FR-02, FR-03, FR-05, NFR-02, NFR-03.2: เก็บข้อมูลที่เข้ามา
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, startHarness, cleanup, sleep, waitFor, STUB_PATH } from '../helpers/harness.js';
import { TEST_TOKEN, TEST_SECRET } from '../tools/fake-line.js';

const ws = (h, rel) => path.join(h.liveDir, 'workspace', rel);

test('AC-FR-01.1 ข้อความที่ไม่มี "ส้ม" ถูกเก็บ (ผู้ส่ง เวลา เนื้อหา) ไม่เรียก agy ไม่ตอบ', () => withHarness(async (h) => {
  const ts = Date.now() - 5000;
  const r = await h.text('วันนี้กินอะไรดี', { userId: 'Uann', ts });
  await sleep(600);
  const rows = h.messages();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, 'วันนี้กินอะไรดี');
  assert.equal(rows[0].sender_id, 'Uann');
  assert.equal(rows[0].ts, ts);
  assert.equal(rows[0].id, r.id);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-01.2 ขณะ agy กำลังทำงาน ข้อความใหม่ถูกเก็บครบ', () => withHarness({ control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  await h.text('ส้ม ช่วยทำอะไรสักอย่าง');
  await waitFor(() => h.jobStarts().length === 1, { what: 'agy เริ่มทำงาน' });
  await h.text('ข้อความระหว่างรอ 1');
  await h.text('ข้อความระหว่างรอ 2');
  await sleep(300);
  const texts = h.messages().map((m) => m.text);
  assert.ok(texts.includes('ข้อความระหว่างรอ 1') && texts.includes('ข้อความระหว่างรอ 2'));
  assert.equal(h.jobs().at(-1).status, 'running');
}));

test('AC-FR-01.3 (stub) agy ล้มเหลวแล้ว ข้อความใหม่ยังถูกเก็บครบ', () => withHarness({ control: { default: { mode: 'error' } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  const r = await h.text('ข้อความหลังเกิด error');
  assert.equal(r.status, 200);
  await sleep(300);
  assert.ok(h.messages().some((m) => m.text === 'ข้อความหลังเกิด error'));
}));

test('AC-FR-02.1 รูปถูกดาวน์โหลดและเก็บ มีรายการในลำดับแชทที่ชี้ไปยังไฟล์', () => withHarness(async (h) => {
  const r = await h.image();
  await waitFor(() => h.messages().some((m) => m.id === r.id && m.file_path), { what: 'รูปถูกเก็บ' });
  const row = h.messages().find((m) => m.id === r.id);
  assert.equal(row.kind, 'image');
  assert.ok(fs.existsSync(ws(h, row.file_path)), 'ไฟล์รูปต้องอยู่ใน workspace: ' + row.file_path);
  assert.ok(fs.statSync(ws(h, row.file_path)).size > 0);
}));

test('AC-FR-02.2 รูปที่ไม่มีคำว่า "ส้ม" ถูกดาวน์โหลดทันที โดยไม่ต้องรอถูกเรียก', () => withHarness(async (h) => {
  const r = await h.image();
  await waitFor(() => h.line.calls.some((c) => c.path === `/v2/bot/message/${r.id}/content`), { timeout: 3000, what: 'เรียกดาวน์โหลดรูป' });
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-02.3 (stub) ดาวน์โหลดรูปล้มเหลว → เก็บรายการ "รูปภาพ (โหลดไม่ได้)" และ server ไม่ล้ม', () => withHarness(async (h) => {
  const r = await h.imageNoContent();
  await waitFor(() => h.messages().some((m) => m.id === r.id), { what: 'บันทึกรายการรูป' });
  const row = h.messages().find((m) => m.id === r.id);
  assert.equal(row.kind, 'image');
  assert.ok(!row.file_path);
  const after = await h.text('ข้อความถัดมา');
  assert.equal(after.status, 200);
}));

test('AC-FR-03.1 สติกเกอร์/ไฟล์/เสียง/วิดีโอ เก็บเป็นรายการตามเวลา โดยไม่ดาวน์โหลดเนื้อหา', () => withHarness(async (h) => {
  const t0 = Date.now() - 10000;
  const ids = [];
  for (const [i, k] of ['sticker', 'file', 'audio', 'video'].entries()) ids.push((await h.other(k, { ts: t0 + i * 1000 })).id);
  await sleep(500);
  assert.deepEqual(h.messages().map((m) => m.kind), ['sticker', 'file', 'audio', 'video']);
  assert.equal(h.line.calls.filter((c) => /\/content$/.test(c.path)).length, 0);
}));

test('AC-FR-05.1 unsend → ข้อความและรูปถูกลบ ไม่ปรากฏในบริบทของงานต่อๆ ไป', () => withHarness(async (h) => {
  const t = await h.text('ข้อความลับที่จะถูกยกเลิก');
  const img = await h.image();
  await waitFor(() => h.messages().some((m) => m.id === img.id && m.file_path));
  const imgPath = ws(h, h.messages().find((m) => m.id === img.id).file_path);
  await h.unsend(t.id); await h.unsend(img.id);
  await waitFor(() => h.messages().length === 0, { what: 'ลบข้อความ' });
  assert.ok(!fs.existsSync(imgPath), 'ไฟล์รูปต้องถูกลบ');
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  const prompt = h.jobStarts()[0].prompt;
  assert.ok(!prompt.includes('ข้อความลับที่จะถูกยกเลิก'));
  const chatDir = ws(h, 'chat');
  for (const f of fs.existsSync(chatDir) ? fs.readdirSync(chatDir).filter((x) => x.endsWith('.md')) : []) {
    assert.ok(!fs.readFileSync(path.join(chatDir, f), 'utf8').includes('ข้อความลับที่จะถูกยกเลิก'));
  }
}));

test('AC-FR-05.2 unsend ของข้อความที่ไม่เคยเก็บ ไม่เกิด error', () => withHarness(async (h) => {
  const r = await h.unsend('never-seen-id');
  assert.equal(r.status, 200);
  assert.equal((await h.text('ยังทำงานปกติ')).status, 200);
}));

test('AC-NFR-02.1 รีสตาร์ท server → ข้อความและรูปยังอยู่ครบและเรียงตามเดิม', async () => {
  const h1 = await startHarness();
  const t0 = Date.now() - 10000;
  await h1.text('แรก', { ts: t0 + 2000 });
  await h1.text('สอง', { ts: t0 + 1000 });
  const img = await h1.image({ ts: t0 + 3000 });
  await waitFor(() => h1.messages().some((m) => m.id === img.id && m.file_path));
  const before = h1.messages().map((m) => [m.id, m.text, m.file_path]);
  await h1.closeKeepData();
  const h2 = await startHarness({ liveDir: h1.liveDir, agyHome: h1.agyHome, line: h1.line });
  try {
    assert.deepEqual(h2.messages().map((m) => [m.id, m.text, m.file_path]), before);
    assert.deepEqual(h2.messages().map((m) => m.text).slice(0, 2), ['สอง', 'แรก']);
    assert.ok(fs.existsSync(ws(h2, h2.messages().at(-1).file_path)));
  } finally { await cleanup(h2); }
});

test('AC-NFR-03.2 log และข้อความที่ส่งเข้ากลุ่มไม่มี secret', () => withHarness({ control: { default: { mode: 'error' } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  await sleep(500);
  const logDir = path.join(h.liveDir, 'logs');
  const logs = fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => fs.readFileSync(path.join(logDir, f), 'utf8')).join('\n') : '';
  for (const s of [TEST_TOKEN, TEST_SECRET]) {
    assert.ok(!logs.includes(s), 'log มี secret');
    assert.ok(!h.line.texts().join('\n').includes(s), 'ข้อความที่ส่งมี secret');
  }
}));
