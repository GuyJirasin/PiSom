// FR-19: แจ้ง error พร้อมขอโทษ และอยู่รอด
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, startHarness, cleanup, sleep, waitFor, waitText } from '../helpers/harness.js';

const BAD = /C:\\|file:\/\/|Jirasin|\n\s+at /;

test('AC-FR-19.1 (stub) agy ออกด้วย error → ภายใน 30 วินาทีมีข้อความขอโทษและบอกสั้นๆ ว่าพังเพราะอะไร', () => withHarness({ control: { default: { mode: 'error' } } }, async (h) => {
  const t0 = Date.now();
  await h.text('ส้ม ช่วยหน่อย');
  const m = await waitText(h, /ขอโทษ/, { timeout: 30000 });
  assert.ok(m.t - t0 < 30000);
  assert.ok(m.text.length > 15);
}));

test('AC-FR-19.2 (stub) โควตาหมด → ข้อความขอโทษระบุว่าโควตาหมด', () => withHarness({ control: { default: { mode: 'quota' } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  const m = await waitText(h, /ขอโทษ/, { timeout: 30000 });
  assert.match(m.text, /โควตา|โควต้า/);
}));

test('AC-FR-19.3 (stub) push ล้มเหลวชั่วคราว → ลองส่งใหม่ และ server ไม่ล้ม', () => withHarness({ env: { OUTBOX_RETRY_MS: '300' }, control: { default: { mode: 'slow', ms: 500 } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitSent(1); // ack ด้วย reply
  h.line.faults.push.push(500, 500); // push ที่ตามมาล้ม 2 ครั้งแรก
  await waitText(h, /พี่ส้มจำลอง/, { timeout: 15000 });
  assert.ok(h.line.calls.filter((c) => c.path.endsWith('/push')).length >= 2, 'ต้องลองส่งซ้ำ');
  assert.equal((await h.text('ยังรับ webhook ได้')).status, 200);
}));

test('AC-FR-19.4 (stub) ไม่มีอินเทอร์เน็ตแล้วกลับมา → ส่งข้อความขอโทษที่ค้างอยู่เท่าที่ทำได้', () => withHarness({ env: { OUTBOX_RETRY_MS: '300' }, control: { default: { mode: 'error' } } }, async (h) => {
  h.line.setOffline(true);
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  assert.equal(h.line.sent.length, 0);
  h.line.setOffline(false);
  await waitText(h, /ขอโทษ/, { timeout: 15000 });
}));

test('AC-FR-19.5 (stub) error ทุกกรณี → ข้อความที่ส่งไม่มี stack trace พาธเครื่อง หรือ secret', async () => {
  for (const mode of ['error', 'quota', 'empty']) {
    await withHarness({ control: { default: { mode } } }, async (h) => {
      await h.text('ส้ม ช่วยหน่อย');
      await waitText(h, /ขอโทษ/, { timeout: 30000 });
      for (const t of h.line.texts()) {
        assert.doesNotMatch(t, BAD, `mode ${mode}: ${t}`);
        assert.ok(!t.includes('test-channel-'), 'มี secret');
      }
    });
  }
});

test('AC-FR-19.6 (stub) error ใน 1 งาน → server ยังรับ webhook และทำงานถัดไปได้โดยไม่ต้องรีสตาร์ท', () => withHarness({ control: { next: [{ mode: 'error' }], default: { mode: 'ok' } } }, async (h) => {
  await h.text('ส้ม งานที่พัง');
  await waitText(h, /ขอโทษ/, { timeout: 15000 });
  await h.text('ส้ม งานที่ดี');
  await waitText(h, /พี่ส้มจำลอง/, { timeout: 15000 });
  assert.deepEqual(h.jobs().map((j) => j.status), ['failed', 'done']);
}));

test('AC-FR-19.7 (stub) รีสตาร์ทขณะมีงานค้าง → งานเป็นล้ม ขอโทษ 1 ข้อความ ไม่ทำซ้ำ ข้อความที่เก็บไว้ยังครบ', async () => {
  const h1 = await startHarness({ control: { default: { mode: 'hang' } } });
  await h1.text('ข้อความธรรมดาก่อนงาน');
  await h1.text('ส้ม งานที่ค้าง');
  await h1.text('ส้ม งานที่รอคิว');
  await waitFor(() => h1.jobStarts().length === 1, { what: 'งานแรกเริ่ม' });
  const sentBefore = h1.line.sent.length;
  const msgsBefore = h1.messages().filter((m) => !m.is_bot).map((m) => m.id);
  await h1.app.close({ abandonJobs: true }); // จำลอง server ดับกลางงาน (ไม่ปิดงานให้เรียบร้อย)
  h1.setControl({ default: { mode: 'ok' } });
  const h2 = await startHarness({ liveDir: h1.liveDir, agyHome: h1.agyHome, line: h1.line });
  try {
    await waitFor(() => h2.line.sent.slice(sentBefore).some((s) => /ขอโทษ/.test(s.text)), { timeout: 10000, what: 'ขอโทษหลังรีสตาร์ท' });
    await sleep(800);
    assert.ok(h2.jobs().every((j) => j.status === 'failed'), JSON.stringify(h2.jobs().map((j) => j.status)));
    assert.equal(h2.line.sent.slice(sentBefore).filter((s) => /ขอโทษ/.test(s.text)).length, 1);
    assert.equal(h2.jobStarts().length, 1, 'ห้ามทำงานซ้ำเอง');
    assert.deepEqual(h2.messages().filter((m) => !m.is_bot).map((m) => m.id), msgsBefore); // ข้อความของสมาชิกยังครบ (ข้อความของบอทไม่นับ เพราะอาจส่งเพิ่มระหว่างทาง)
  } finally { await cleanup(h2); }
});
