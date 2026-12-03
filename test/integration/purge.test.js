// FR-09, FR-28.3: คำสั่งลบข้อมูลหลังเดโม (purge) ทำงานตอน server หยุด
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startHarness, cleanup, waitFor, waitText, makeAgyHome, agyHomeState, ROOT } from '../helpers/harness.js';

const runPurge = async (h) => (await import(pathToFileURL(path.join(ROOT, 'src', 'purge.js')).href)).purge({ env: h.env });

async function seeded() {
  const h = await startHarness({ control: { default: { mode: 'web' } } });
  await h.text('ข้อความเก่า');
  const img = await h.image();
  await waitFor(() => h.messages().some((m) => m.id === img.id && m.file_path));
  await h.text('ส้ม ทำเว็บหน่อย');
  const m = await waitText(h, /\/s\/[A-Za-z0-9_-]{32,}/, { timeout: 15000 });
  const url = m.text.match(/https?:\/\/\S+\/s\/[A-Za-z0-9_-]{32,}\/?/)[0].replace(h.env.PUBLIC_BASE_URL, h.baseUrl);
  const convId = h.jobs()[0].conversation_id;
  makeAgyHome(h.agyHome, [convId, 'conversation-ของเจ้าของเครื่อง']);
  assert.equal((await fetch(url)).status, 200, 'ก่อนลบลิงก์ต้องเปิดได้');
  return { h, url, convId };
}

test('AC-FR-09.1 / AC-FR-09.2 purge ลบข้อความ รูป ผลงาน และ conversation ของบอท พร้อมรายงานจำนวน โดยไม่แตะของเจ้าของเครื่อง', async () => {
  const { h, convId } = await seeded();
  await h.closeKeepData();
  try {
    const report = await runPurge(h);
    assert.ok(!fs.existsSync(h.liveDir), 'live/ ต้องหายไป');
    const st = agyHomeState(h.agyHome);
    assert.ok(!st.files.some((f) => f.includes(convId)), 'ไฟล์ของ conversation บอทต้องถูกลบ');
    assert.ok(st.files.some((f) => f.includes('conversation-ของเจ้าของเครื่อง')), 'ของเจ้าของเครื่องต้องไม่ถูกลบ');
    assert.ok(!st.rows.summaries.includes(convId) && !st.rows.fts.includes(convId));
    assert.ok(st.rows.summaries.includes('conversation-ของเจ้าของเครื่อง') && st.rows.fts.includes('conversation-ของเจ้าของเครื่อง'));
    // รายงาน
    assert.ok(report.messages >= 3 && report.images >= 1 && report.artifacts >= 1 && report.conversations === 1, JSON.stringify(report));
    assert.match(String(report.text), /\d/);
  } finally { await h.line.close(); fs.rmSync(h.agyHome, { recursive: true, force: true }); }
});

test('AC-FR-09.3 / AC-FR-28.3 หลัง purge ลิงก์ผลงานเดิมเปิดไม่ได้', async () => {
  const { h, url } = await seeded();
  await h.closeKeepData();
  await runPurge(h);
  const h2 = await startHarness({ line: h.line, agyHome: h.agyHome });
  try {
    const res = await fetch(url.replace(/^http:\/\/127\.0\.0\.1:\d+/, h2.baseUrl));
    assert.equal(res.status, 404);
  } finally { await cleanup(h2); }
});

test('AC-FR-28.3 ปิดระบบ → เปิดลิงก์เดิมไม่ได้', async () => {
  const { h, url } = await seeded();
  await h.closeKeepData();
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(3000) }));
  await h.line.close();
});

test('AC-FR-09.4 ลบแล้วมีข้อความใหม่เข้ามา → ระบบทำงานต่อได้ปกติจาก store ว่าง', async () => {
  const { h } = await seeded();
  await h.closeKeepData();
  await runPurge(h);
  const h2 = await startHarness({ line: h.line, agyHome: h.agyHome, liveDir: h.liveDir });
  try {
    assert.equal(h2.messages().length, 0);
    await h2.text('ข้อความหลัง purge');
    await waitFor(() => h2.messages().length === 1);
    assert.equal(h2.messages()[0].text, 'ข้อความหลัง purge');
  } finally { await cleanup(h2); }
});
