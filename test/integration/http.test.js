// FR-14 (เวลาตอบรับ), FR-38.1, FR-38.6, FR-39 ระดับ server: หน้าเว็บ /share และการแสดงข้อความ
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, waitFor, waitText, ROOT } from '../helpers/harness.js';

test('AC-FR-14.1 งานที่ถูกเรียก (รวมที่ผ่านชั้น 2) มีข้อความตอบรับจากพี่ส้มภายใน 10 วินาทีนับจากที่ server ได้รับข้อความ', async () => {
  for (const text of ['ส้ม ช่วยสรุปหน่อย', 'ส่งต่อให้พี่ส้มหน่อย']) {
    await withHarness({ control: { default: { mode: 'slow', ms: 2500 } } }, async (h) => {
      const r = await h.text(text);
      const ack = await h.waitSent(1).then((s) => s[0]);
      assert.match(ack.text, /รับทราบ/);
      assert.ok(ack.t - r.t0 < 10000, `ตอบรับช้า ${ack.t - r.t0} ms`);
    });
  }
});

test('AC-FR-14.4 บันทึกเวลารับข้อความและเวลาตอบรับของทุกงาน', () => withHarness(async (h) => {
  const r = await h.text('ส้ม ช่วยหน่อย');
  await waitText(h, /พี่ส้มจำลอง/, { timeout: 15000 });
  const j = h.jobs()[0];
  assert.ok(j.received_at >= r.t0 - 50 && j.received_at <= Date.now());
  assert.ok(j.ack_at >= j.received_at, 'ack ต้องไม่เกิดก่อนรับข้อความ');
  assert.ok(j.ack_at - j.received_at < 10000);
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
