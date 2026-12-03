// FR-14, FR-15, FR-16.1, FR-20: ตอบรับ อัปเดตความคืบหน้า ผลลัพธ์รวม จำนวน push
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, sleep, waitFor, waitText } from '../helpers/harness.js';

const FINAL = /พี่ส้มจำลอง/;
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('AC-FR-14.1 งานที่ถูกเรียก (รวมที่ผ่านชั้น 2) มีข้อความตอบรับด้วย reply ภายใน 10 วินาทีนับจากรับ webhook', async () => {
  for (const text of ['ส้ม ช่วยสรุปหน่อย', 'ส่งต่อให้พี่ส้มหน่อย']) {
    await withHarness({ control: { default: { mode: 'slow', ms: 2500 } } }, async (h) => {
      const r = await h.text(text);
      await h.waitSent(1);
      const ack = h.line.sent[0];
      assert.equal(ack.channel, 'reply');
      assert.equal(ack.replyToken, r.event.replyToken);
      assert.ok(ack.t - r.t0 < 10000, `ตอบรับช้า ${ack.t - r.t0} ms`);
    });
  }
});

test('AC-FR-14.2 ตอบรับทันในช่วง reply → ใช้ reply ไม่ใช้ push', () => withHarness(async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  assert.equal(h.line.sent[0].channel, 'reply');
  assert.equal(h.jobs()[0].ack_channel, 'reply');
}));

test('AC-FR-14.3 (stub) reply ใช้ไม่ได้แล้ว (หมดอายุ) → ถอยไปส่งแบบ push ได้โดยไม่ล้มเหลว', () => withHarness({ fakeLine: { replyTokenTtlMs: 0 } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  assert.equal(h.line.sent[0].channel, 'push');
  assert.equal(h.jobs()[0].ack_channel, 'push');
  assert.equal(h.jobs()[0].status, 'done');
}));

test('AC-FR-14.4 บันทึกเวลารับ webhook เวลาตอบรับ ช่องทาง และเวลาที่ใช้', () => withHarness(async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const j = h.jobs()[0];
  assert.ok(j.webhook_received_at >= r.t0 - 5 && j.webhook_received_at <= Date.now());
  assert.ok(j.ack_sent_at >= j.webhook_received_at, 'ack ต้องไม่เกิดก่อนรับ webhook');
  assert.ok(['reply', 'push'].includes(j.ack_channel));
  assert.ok(j.ack_sent_at - j.webhook_received_at < 10000);
}));

test('AC-FR-15.1 (stub) งานนานเกินเกณฑ์ → มีข้อความอัปเดตความคืบหน้า ห่างจากข้อความก่อนหน้าอย่างน้อยตามที่ตั้ง', () => withHarness({
  env: { PROGRESS_FIRST_MS: '400', PROGRESS_GAP_MS: '900' },
  control: { default: { mode: 'steps', steps: [{ tool: 'search_web', delayMs: 1500 }, { tool: 'write_file', delayMs: 1500 }] } },
}, async (h) => {
  await h.text('ส้ม ช่วยค้นหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const s = h.line.sent;
  assert.ok(s.length >= 3, 'ต้องมี ack + ความคืบหน้า + ผลลัพธ์ แต่มี ' + s.length);
  const progress = s.slice(1, -1);
  assert.ok(progress.length >= 1);
  for (let i = 1; i < s.length - 1; i++) assert.ok(s[i].t - s[i - 1].t >= 900 - 50, 'ห่างกันน้อยเกินไป');
}));

test('AC-FR-15.2 (stub) งานนานมาก → ข้อความอัปเดตไม่เกิน 2 ข้อความต่องาน', () => withHarness({
  env: { PROGRESS_FIRST_MS: '200', PROGRESS_GAP_MS: '300' },
  control: { default: { mode: 'slow', ms: 4000 } },
}, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const progress = h.line.sent.slice(1, -1);
  assert.ok(progress.length <= 2, 'อัปเดต ' + progress.length + ' ข้อความ');
}));

test('AC-FR-16.1 งานสำเร็จ: ผลลัพธ์พร้อมลิงก์อยู่ในข้อความเดียว', () => withHarness({ control: { default: { mode: 'web' } } }, async (h) => {
  await h.text('ส้ม ทำเว็บให้หน่อย');
  await waitText(h, /\/s\//, { timeout: 15000 });
  await sleep(500);
  const withLink = h.line.sent.filter((s) => /\/s\/[A-Za-z0-9_-]{32,}/.test(s.text));
  assert.equal(withLink.length, 1);
  assert.ok(FINAL.test(withLink[0].text) || withLink[0].text.length > 10);
}));

test('AC-FR-20.1 งานปกติที่ตอบรับด้วย reply: push ต่องานไม่เกิน 3 (อัปเดตไม่เกิน 2 + ผลสุดท้าย 1)', () => withHarness({
  env: { PROGRESS_FIRST_MS: '200', PROGRESS_GAP_MS: '300' },
  control: { default: { mode: 'slow', ms: 4000 } },
}, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  assert.equal(h.line.sent[0].channel, 'reply');
  assert.ok(h.line.sent.filter((s) => s.channel === 'push').length <= 3);
}));
