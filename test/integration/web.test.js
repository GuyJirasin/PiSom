// FR-28.1, FR-28.2 ระดับ server: ลิงก์ผลงาน
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, waitFor, waitText } from '../helpers/harness.js';

const urlOf = (h, t) => t.match(/https?:\/\/\S+\/s\/[A-Za-z0-9_-]{32,}\/?/)[0];
const local = (h, u) => u.replace(h.env.PUBLIC_BASE_URL, h.baseUrl);

test('AC-FR-28.1 ผลงานที่เคยสร้างเปิดได้ตลอดช่วงที่ระบบทำงาน (HTTP 200 เป็น HTML)', () => withHarness({ control: { default: { mode: 'web', html: 'ร้านกาแฟส้มสด' } } }, async (h) => {
  await h.text('ส้ม ทำเว็บร้านกาแฟส้มสด');
  const m = await waitText(h, /\/s\/[A-Za-z0-9_-]{32,}/, { timeout: 15000 });
  const u = local(h, urlOf(h, m.text));
  for (let i = 0; i < 2; i++) {
    const r = await fetch(u);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(await r.text(), /ร้านกาแฟส้มสด/);
  }
}));

test('AC-FR-28.2 ผลงาน 2 ชิ้นมี URL ที่มีส่วนสุ่มต่างกันและเดาไม่ได้', () => withHarness({ control: { default: { mode: 'web' } } }, async (h) => {
  await h.text('ส้ม ทำเว็บหนึ่ง');
  await waitFor(() => h.line.sent.filter((s) => /\/s\//.test(s.text)).length === 1, { timeout: 15000 });
  await h.text('ส้ม ทำเว็บสอง');
  await waitFor(() => h.line.sent.filter((s) => /\/s\//.test(s.text)).length === 2, { timeout: 15000 });
  const [a, b] = h.line.sent.filter((s) => /\/s\//.test(s.text)).map((s) => urlOf(h, s.text));
  assert.notEqual(a, b);
  assert.doesNotMatch(a, /\/s\/(index|slides|web|site|1|test)\/?$/i);
  assert.equal((await fetch(local(h, a).replace(/\/s\/[^/]+\//, '/s/guess-wrong-token-0000000000000000/'))).status, 404);
}));
