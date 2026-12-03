// FR-14 (เวลาตอบรับ), FR-38.1, FR-38.6, FR-39 ระดับ server: หน้าเว็บ /share และการแสดงข้อความ
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, waitFor, waitText, sleep, ROOT } from '../helpers/harness.js';
import { ACK_PHRASES } from '../../src/messages.js';

const isAck = (s) => ACK_PHRASES.includes(s.text);
const FINAL = /พี่ส้มจำลอง/;

test('AC-FR-14.1 AI ช้า (รวมที่ผ่านชั้น 2) → ไม่ตอบรับก่อน 10 วินาที แล้วตอบรับอัตโนมัติ 1 ข้อความ (reply) นับจากที่ server ได้รับข้อความ', async () => {
  for (const text of ['ส้ม ช่วยสรุปหน่อย', 'ส่งต่อให้พี่ส้มหน่อย']) {
    await withHarness({ control: { default: { mode: 'slow', ms: 14000 } } }, async (h) => {
      const r = await h.text(text);
      await sleep(9000);
      assert.equal(h.line.sent.filter((s) => s.reply_to === r.id).length, 0, 'ตอบรับก่อนครบ 10 วินาที: ' + text);
      const acks = await waitFor(() => { const x = h.line.sent.filter((s) => s.reply_to === r.id && isAck(s)); return x.length && x; }, { timeout: 5000, what: 'ตอบรับอัตโนมัติ' });
      assert.equal(acks.length, 1);
      const dt = acks[0].t - r.t0;
      assert.ok(dt >= 9500 && dt < 11500, `ตอบรับเมื่อ ${dt} ms`);
    });
  }
});

test('AC-FR-14.4 บันทึกเวลารับข้อความและเวลาที่พี่ส้มตอบครั้งแรกของทุกงาน', () => withHarness(async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  const j = h.jobs()[0];
  assert.ok(j.received_at >= r.t0 - 50 && j.received_at <= Date.now());
  assert.ok(j.ack_at >= j.received_at, 'ack_at ต้องไม่เกิดก่อนรับข้อความ');
  assert.ok(j.ack_at - j.received_at < 10000);
}));

test('AC-FR-14.4 กรณีตอบรับอัตโนมัติ ack_at คือเวลาของข้อความตอบรับ', () => withHarness({ env: { ACK_DELAY_MS: '1500' }, control: { default: { mode: 'slow', ms: 4000 } } }, async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  const ack = await waitFor(() => h.line.sent.find((s) => s.reply_to === r.id && isAck(s)), { timeout: 8000, what: 'ตอบรับอัตโนมัติ' });
  await waitText(h, FINAL, { timeout: 15000 });
  const j = h.jobs()[0];
  assert.ok(Math.abs(j.ack_at - ack.t) < 500, `ack_at ${j.ack_at} ต่างจากข้อความตอบรับ ${ack.t}`);
}));

test('AC-FR-14.5 AI ตอบทันก่อนครบเวลา → ไม่มีข้อความตอบรับอัตโนมัติของคำสั่งนั้น', () => withHarness({ env: { ACK_DELAY_MS: '3000' }, control: { default: { mode: 'slow', ms: 800 } } }, async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 10000 });
  await sleep(3800);
  const mine = h.line.sent.filter((s) => s.reply_to === r.id);
  assert.equal(mine.length, 1, 'ควรมีเฉพาะผลลัพธ์ แต่ได้ ' + JSON.stringify(mine.map((m) => m.text)));
  assert.ok(!isAck(mine[0]));
}));

test('AC-FR-14.6 นับแยกตามคำสั่ง: A ช้าได้ตอบรับอัตโนมัติ B เร็วไม่ได้ และเวลาของแต่ละคำสั่งนับจากข้อความของตัวเอง', () => withHarness({
  env: { ACK_DELAY_MS: '2500' }, control: { next: [{ mode: 'slow', ms: 7000 }, { mode: 'slow', ms: 300 }], default: { mode: 'ok' } },
}, async (h) => {
  const a = await h.text('ส้ม งานของแอน', { name: 'แอน' });
  await sleep(1200);
  const b = await h.text('ส้ม งานของบอย', { name: 'บอย' });
  await waitFor(() => h.line.sent.find((s) => s.reply_to === b.id && FINAL.test(s.text)), { timeout: 6000, what: 'B ตอบเสร็จ' });
  const ackA = await waitFor(() => h.line.sent.find((s) => s.reply_to === a.id && isAck(s)), { timeout: 6000, what: 'A ตอบรับอัตโนมัติ' });
  const dtA = ackA.t - a.t0;
  assert.ok(dtA >= 2300 && dtA < 4200, `A ตอบรับเมื่อ ${dtA} ms`);
  await sleep(2500);
  assert.equal(h.line.sent.filter((s) => s.reply_to === b.id && isAck(s)).length, 0, 'B ต้องไม่มีตอบรับอัตโนมัติ');
}));

test('AC-FR-14.7 ตอบรับอัตโนมัติได้ครั้งเดียวต่อคำสั่ง และผลลัพธ์ยังส่งตามปกติ', () => withHarness({ env: { ACK_DELAY_MS: '1200' }, control: { default: { mode: 'slow', ms: 4500 } } }, async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, FINAL, { timeout: 15000 });
  await sleep(1500);
  const mine = h.line.sent.filter((s) => s.reply_to === r.id);
  assert.equal(mine.filter(isAck).length, 1);
  assert.equal(mine.filter((s) => FINAL.test(s.text)).length, 1);
}));

test('AC-FR-38.1 GET / ได้ HTTP 200 เป็น HTML ที่มี viewport meta สำหรับมือถือ และไม่มีข้อความแชทใดในหน้า', () => withHarness(async (h) => {
  await h.text('ข้อความลับของกลุ่ม');
  const r = await fetch(h.baseUrl + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const body = await r.text();
  assert.match(body, /<meta[^>]+name=["']viewport["']/i);
  assert.ok(!body.includes('ข้อความลับของกลุ่ม'));
}));

test('AC-FR-38.6 ข้อความที่มี HTML/สคริปต์ ถูกเก็บและส่งต่อเป็นตัวอักษรตามเดิม (ไม่ถูกแปลงหรือตัดที่ server) เพื่อให้หน้าเว็บแสดงเป็นข้อความล้วน', () => withHarness(async (h) => {
  const b = await h.as('บอย');
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  await h.text(evil, { name: 'แอน' });
  const e = await b.waitFor((x) => x.t === 'msg' && x.m.text === evil);
  assert.equal(e.m.text, evil);
  const ui = fs.readFileSync(path.join(ROOT, 'ui', 'app.js'), 'utf8');
  assert.match(ui, /textContent/, 'หน้าเว็บต้องใช้ textContent แสดงข้อความ');
}));

test('AC-FR-39.1 GET /share ได้หน้าที่แสดงลิงก์เข้ากลุ่มตาม PUBLIC_BASE_URL และรูป QR (SVG) ของลิงก์เดียวกัน', () => withHarness({ env: { PUBLIC_BASE_URL: 'https://demo-abc.trycloudflare.com' } }, async (h) => {
  const r = await fetch(h.baseUrl + '/share');
  assert.equal(r.status, 200);
  const body = await r.text();
  assert.ok(body.includes('https://demo-abc.trycloudflare.com'));
  assert.match(body, /<svg/);
  const { makeQr } = await import('../unit/_load.js').then((m) => m.load('qr.js'));
  const svg = await makeQr('https://demo-abc.trycloudflare.com/');
  const sig = svg.match(/<path[^>]*d="([^"]{40})/)?.[1];
  assert.ok(!sig || body.includes(sig), 'QR ในหน้า /share ต้องเป็นของลิงก์เดียวกัน');
}));

test('AC-FR-39.2 หน้าแชทและการเชื่อมต่อเรียลไทม์ใช้โดเมน/พอร์ตเดียวกัน (ผ่าน tunnel ตัวเดียว)', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  assert.equal(new URL(a.ws.url).host, new URL(h.baseUrl).host);
  const ui = fs.readFileSync(path.join(ROOT, 'ui', 'app.js'), 'utf8');
  assert.match(ui, /location\.(host|origin|hostname)/, 'หน้าเว็บต้องอ้าง origin ปัจจุบัน');
  assert.doesNotMatch(ui, /localhost|127\.0\.0\.1|trycloudflare/);
}));
