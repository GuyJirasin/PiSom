// ฉากเดโม D1-D4 + FR-13.1 ด้วย agy จริง ตรวจเฉพาะสิ่งที่เช็กได้แน่นอน (เนื้อหา/คุณภาพเป็น [HUMAN])
// ฉาก D2-D4 ที่เปิดลิงก์: ต้องตั้ง PUBLIC_BASE_URL และ PORT ให้ตรง tunnel ก่อน เช่น
//   $env:PUBLIC_BASE_URL='https://xxxx.ngrok-free.dev'; $env:PORT='8787'; npm run test:live
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanup } from '../helpers/harness.js';
import { startLive, fixture, ask, sendScript, URL_RE } from '../helpers/live.js';

const cmd = fixture('scene-commands.json');
const d1 = fixture('d1-chat-script.json');
const fetchOk = (u) => fetch(u, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (PiSom-test)' }, signal: AbortSignal.timeout(20_000) });

async function scene(opts, fn) {
  const h = await startLive(opts);
  try { return await fn(h); } finally { await cleanup(h); }
}

test('AC-FR-13.1 คำสั่งใดๆ ที่ถูกเรียก ต้องมีข้อความตอบ (ผลหรือคำขอโทษ) ไม่เงียบ', () => scene({}, async (h) => {
  const replies = await ask(h, cmd.any);
  assert.ok(replies.length >= 1 && replies.some((t) => t.trim().length > 0));
}));

test('AC-FR-24.1 / 24.2 D1: สั่งสรุปแชทโดยไม่ระบุช่วง → ตอบ 1 ข้อความที่ระบุช่วงเวลา (วันนี้)', () => scene({}, async (h) => {
  await sendScript(h, d1.messages);
  const replies = await ask(h, cmd.d1Summary);
  const finals = replies.filter((t) => t.trim());
  assert.equal(finals.length, 1, 'ต้องมีข้อความตอบ 1 ข้อความ แต่ได้ ' + finals.length);
  assert.match(finals[0], /วันนี้/);
  assert.ok(finals[0].length <= 1000);
}));

test('AC-FR-24.3 D1: ระบุช่วงเอง "20 ข้อความล่าสุด" → คำตอบระบุช่วงนั้น', () => scene({}, async (h) => {
  const many = Array.from({ length: 30 }, (_, i) => ({ user: i % 2 ? 'Ubbb' : 'Uaaa', text: `ข้อความทดสอบหมายเลข ${i + 1}` }));
  await sendScript(h, many);
  const replies = await ask(h, cmd.d1Last20);
  assert.ok(replies.join('\n').includes('20'), 'คำตอบต้องระบุช่วง 20 ข้อความ: ' + replies.join(' | '));
}));

test('AC-FR-24.4 D1: วันนี้ยังไม่มีข้อความอื่น → คำตอบบอกตรงๆ ว่ายังไม่มีข้อความให้สรุป', () => scene({}, async (h) => {
  const replies = await ask(h, cmd.d1Summary);
  assert.match(replies.join('\n'), /ยังไม่มี|ไม่มีข้อความ|ไม่มีอะไร|ไม่พบ/);
}));

test('AC-FR-25.1 / 25.2 / 25.3 D2: สร้างเว็บ → มี https 1 ลิงก์ขึ้นไป เปิดได้ HTTP 200 เป็น HTML และมีข้อความที่สั่ง', () => scene({ needPublic: true }, async (h) => {
  const replies = await ask(h, cmd.d2Web);
  const urls = replies.join('\n').match(URL_RE) ?? [];
  const https = urls.filter((u) => u.startsWith('https://'));
  assert.ok(https.length >= 1, 'ต้องมีลิงก์ https: ' + replies.join(' | '));
  const res = await fetchOk(https[0]);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/html/);
  assert.ok((await res.text()).includes(cmd.d2Required), 'หน้าเว็บต้องมี ' + cmd.d2Required);
}));

test('AC-FR-26.1 / 26.2 D3: ทำสไลด์ → ลิงก์ https เปิดได้ 200 เป็น HTML หรือ PDF ไม่ใช่ .pptx', () => scene({ needPublic: true }, async (h) => {
  const replies = await ask(h, cmd.d3Slides);
  const https = (replies.join('\n').match(URL_RE) ?? []).filter((u) => u.startsWith('https://'));
  assert.ok(https.length >= 1, 'ต้องมีลิงก์ https: ' + replies.join(' | '));
  const res = await fetchOk(https[0]);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/html|application\/pdf/);
  assert.doesNotMatch(https[0], /\.pptx?($|\?)/i);
}));

test('AC-FR-27.1 / 27.2 D4: ค้นข้อมูล → มีลิงก์ต้นทางอย่างน้อย 1 ลิงก์ และทุกลิงก์ได้ HTTP 2xx', () => scene({}, async (h) => {
  const replies = await ask(h, cmd.d4Search);
  const urls = [...new Set(replies.join('\n').match(URL_RE) ?? [])];
  assert.ok(urls.length >= 1, 'ต้องมีลิงก์ต้นทาง: ' + replies.join(' | '));
  for (const u of urls) {
    const res = await fetchOk(u);
    assert.ok(res.status >= 200 && res.status < 300, `${u} → ${res.status}`);
  }
}));
