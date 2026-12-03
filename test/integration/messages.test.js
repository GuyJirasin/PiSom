// FR-01, FR-02, FR-03, FR-05, NFR-01.1, NFR-02.1, NFR-03.2: เก็บข้อความ รูป สติกเกอร์ ยกเลิก
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withHarness, startHarness, cleanup, sleep, waitFor } from '../helpers/harness.js';
import { joined, TEST_IMAGE } from '../tools/fake-client.js';
import { load } from '../unit/_load.js';

const ws = (h, rel) => path.join(h.liveDir, 'workspace', rel);

test('AC-FR-01.1 ข้อความที่ไม่มี "ส้ม" ถูกเก็บ (ผู้ส่ง เวลา เนื้อหา) ไม่เรียก agy ไม่มีข้อความจากพี่ส้ม', () => withHarness(async (h) => {
  const t0 = Date.now();
  const r = await h.text('วันนี้กินอะไรดี', { name: 'แอน' });
  await sleep(600);
  const row = h.messages().find((m) => m.id === r.id);
  assert.equal(row.text, 'วันนี้กินอะไรดี');
  assert.equal(row.sender_name, 'แอน');
  assert.ok(row.ts >= t0 - 50 && row.ts <= Date.now());
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.line.sent.length, 0);
}));

test('AC-FR-01.2 ขณะ agy กำลังทำงาน ข้อความใหม่ถูกเก็บครบ', () => withHarness({ control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  await h.text('ส้ม ช่วยทำอะไรสักอย่าง');
  await waitFor(() => h.jobStarts().length === 1, { what: 'agy เริ่มทำงาน' });
  await h.text('ข้อความระหว่างรอ 1', { name: 'บอย' });
  await h.text('ข้อความระหว่างรอ 2', { name: 'บอย' });
  const texts = h.messages().map((m) => m.text);
  assert.ok(texts.includes('ข้อความระหว่างรอ 1') && texts.includes('ข้อความระหว่างรอ 2'));
  assert.equal(h.jobs().at(-1).status, 'running');
}));

test('AC-FR-01.3 (stub) agy ล้มเหลวแล้ว ข้อความใหม่ยังถูกเก็บครบ', () => withHarness({ control: { default: { mode: 'error' } } }, async (h) => {
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  await h.text('ข้อความหลังเกิด error', { name: 'บอย' });
  assert.ok(h.messages().some((m) => m.text === 'ข้อความหลังเกิด error'));
}));

test('AC-FR-01.4 ข้อความจาก 2 client ที่ส่งติดกัน ทุก client เห็นลำดับเดียวกันตาม seq ที่ server กำหนด', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).send({ text: 'ข้อความ ' + i })));
  await waitFor(() => a.messages().filter((m) => /^ข้อความ \d$/.test(m.text)).length === 10 && b.messages().filter((m) => /^ข้อความ \d$/.test(m.text)).length === 10);
  const order = (c) => c.messages().filter((m) => /^ข้อความ \d$/.test(m.text)).map((m) => m.id);
  assert.deepEqual(order(a), order(b));
  const seqs = h.messages().map((m) => m.seq);
  assert.deepEqual(seqs, [...seqs].sort((x, y) => x - y));
  assert.equal(new Set(seqs).size, seqs.length);
}));

test('AC-FR-01.5 ส่งข้อความเดิม (cmid เดิม) ซ้ำเพราะเชื่อมต่อใหม่ เก็บแค่ 1 รายการ และ ack ชี้ข้อความเดิม', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const r1 = await a.send({ text: 'ส่งซ้ำ', cmid: 'dup-1' });
  const r2 = await a.send({ text: 'ส่งซ้ำ', cmid: 'dup-1' });
  assert.equal(r2.ack.id, r1.ack.id);
  assert.equal(h.messages().filter((m) => m.text === 'ส่งซ้ำ').length, 1);
}));

test('AC-FR-02.1 อัปโหลดรูปแล้วถูกเก็บ มีรายการในลำดับแชทชี้ไปที่ไฟล์ และ client ทุกตัวเห็นรูป', () => withHarness(async (h) => {
  const b = await h.as('บอย');
  const r = await h.image({ name: 'แอน' });
  const row = h.messages().find((m) => m.id === r.id);
  assert.equal(row.kind, 'image');
  assert.ok(fs.existsSync(ws(h, row.file_path)) && fs.statSync(ws(h, row.file_path)).size > 0);
  const e = await b.waitFor((x) => x.t === 'msg' && x.m.id === r.id);
  assert.equal(e.m.kind, 'image');
  assert.ok(e.m.imageUrl, 'client ต้องได้ URL ของรูป');
  const img = await fetch(h.baseUrl + e.m.imageUrl + (e.m.imageUrl.includes('?') ? '&' : '?') + 'c=' + b.clientId);
  assert.equal(img.status, 200);
  assert.match(img.headers.get('content-type'), /^image\//);
}));

test('AC-FR-02.2 ไฟล์ที่ไม่ใช่รูป หรือเกิน 10 MB ถูกปฏิเสธ แจ้งเฉพาะผู้ส่ง ไม่เก็บ ไม่แสดงให้คนอื่น', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const before = h.messages().length;
  const fake = await a.upload(Buffer.from('นี่คือข้อความ ไม่ใช่รูป'), { mime: 'image/png' });
  assert.ok(fake.status >= 400 && fake.status < 500, 'ไฟล์ปลอมชนิด ได้ ' + fake.status);
  const png = fs.readFileSync(TEST_IMAGE);
  const big = Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024 + 1)]);
  const huge = await a.upload(big, { mime: 'image/png' });
  assert.equal(huge.status, 413);
  await sleep(300);
  assert.equal(h.messages().length, before);
  assert.ok(!b.messages().some((m) => m.kind === 'image'));
  assert.ok(!fs.existsSync(ws(h, 'chat/img')) || fs.readdirSync(ws(h, 'chat/img')).length === 0);
}));

test('AC-FR-02.3 (stub) เขียนไฟล์รูปล้มเหลว → แจ้งผู้ส่งว่าส่งไม่สำเร็จ และ server ไม่ล้ม', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  fs.mkdirSync(ws(h, 'chat'), { recursive: true });
  fs.rmSync(ws(h, 'chat/img'), { recursive: true, force: true });
  fs.writeFileSync(ws(h, 'chat/img'), 'ไฟล์ที่ขวางโฟลเดอร์');
  const r = await a.upload();
  assert.ok(r.status >= 500 || r.status === 400 || r.status === 507, 'ต้องแจ้งล้มเหลว ได้ ' + r.status);
  assert.ok(!h.messages().some((m) => m.kind === 'image'));
  fs.rmSync(ws(h, 'chat/img'));
  assert.ok((await a.send({ text: 'ยังทำงานได้' })).ack);
}));

test('AC-FR-03.1 สติกเกอร์ที่อยู่ในชุด เก็บเป็นชนิด sticker client ทุกตัวเห็น และบริบทของ agent แสดง [สติกเกอร์: ชื่อ]', () => withHarness(async (h) => {
  const { STICKERS } = await load('stickers.js');
  assert.equal(STICKERS.length, 12);
  const st = STICKERS[0];
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const r = await a.send({ kind: 'sticker', stickerId: st.id });
  assert.ok(r.ack, JSON.stringify(r));
  const e = await b.waitFor((x) => x.t === 'msg' && x.m.kind === 'sticker');
  assert.equal(e.m.stickerId, st.id);
  const row = h.messages().find((m) => m.kind === 'sticker');
  assert.equal(row.sticker_id, st.id);
  await h.text('ส้ม ช่วยหน่อย', { name: 'แอน' });
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000 });
  const md = fs.readFileSync(ws(h, 'chat/' + new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date()) + '.md'), 'utf8');
  assert.ok(md.includes(`[สติกเกอร์: ${st.name}]`), md);
}));

test('AC-FR-03.2 รหัสสติกเกอร์ที่ไม่มีในชุด ถูกปฏิเสธ (bad_sticker) ไม่เก็บ', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const r = await a.send({ kind: 'sticker', stickerId: 'ไม่มีอันนี้' });
  assert.equal(r.error?.code, 'bad_sticker');
  assert.ok(!h.messages().some((m) => m.kind === 'sticker'));
}));

test('AC-FR-03.3 ข้อความที่มี emoji ส่งและอ่านกลับครบ ไม่เพี้ยน', () => withHarness(async (h) => {
  const b = await h.as('บอย');
  const a = await h.as('แอน');
  await a.send({ text: '😀 โอเค 👍🏽 ❤️' });
  const e = await b.waitFor((x) => x.t === 'msg' && /โอเค/.test(x.m.text));
  assert.equal(e.m.text, '😀 โอเค 👍🏽 ❤️');
  assert.equal(h.messages().find((m) => /โอเค/.test(m.text)).text, '😀 โอเค 👍🏽 ❤️');
}));

test('AC-FR-05.1 ผู้ส่งยกเลิกข้อความและรูป → เนื้อหาและไฟล์ถูกลบ ไม่ปรากฏในบริบทของงานต่อๆ ไป', () => withHarness(async (h) => {
  const t = await h.text('ข้อความลับที่จะถูกยกเลิก');
  const img = await h.image();
  const imgPath = ws(h, h.messages().find((m) => m.id === img.id).file_path);
  await h.unsend(t.id); await h.unsend(img.id);
  await waitFor(() => h.messages().filter((m) => m.unsent === 1).length === 2, { what: 'ยกเลิก' });
  assert.ok(!fs.existsSync(imgPath), 'ไฟล์รูปต้องถูกลบ');
  assert.ok(!h.messages().some((m) => (m.text ?? '').includes('ข้อความลับ')));
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  assert.ok(!h.jobStarts()[0].prompt.includes('ข้อความลับที่จะถูกยกเลิก'));
  const chatDir = ws(h, 'chat');
  for (const f of fs.existsSync(chatDir) ? fs.readdirSync(chatDir).filter((x) => x.endsWith('.md')) : []) {
    assert.ok(!fs.readFileSync(path.join(chatDir, f), 'utf8').includes('ข้อความลับที่จะถูกยกเลิก'));
  }
}));

test('AC-FR-05.2 ข้อความที่ถูกยกเลิก client ทุกตัวที่ต่ออยู่เห็นเป็นยกเลิกทันที และคนที่เข้าทีหลังไม่เห็นเนื้อหาเดิม', () => withHarness(async (h) => {
  const b = await h.as('บอย');
  const t = await h.text('จะถูกลบ', { name: 'แอน' });
  await b.waitFor((x) => x.t === 'msg' && x.m.id === t.id);
  await h.unsend(t.id);
  await b.waitFor((x) => x.t === 'unsent' && x.id === t.id);
  const late = await joined(h.baseUrl, 'คนมาทีหลัง');
  h.clients.set('late', late);
  const m = late.messages().find((x) => x.id === t.id);
  assert.ok(m && m.unsent === true && !m.text, JSON.stringify(m));
}));

test('AC-FR-05.3 สมาชิกอื่นยกเลิกข้อความของเรา → ถูกปฏิเสธ (not_owner) ข้อความยังอยู่', () => withHarness(async (h) => {
  const t = await h.text('ของแอน', { name: 'แอน' });
  const b = await h.as('บอย');
  const from = b.events.length;
  b.unsend(t.id);
  const e = await b.waitFor((x) => x.t === 'error', { from });
  assert.equal(e.code, 'not_owner');
  const row = h.messages().find((m) => m.id === t.id);
  assert.equal(row.unsent, 0);
  assert.equal(row.text, 'ของแอน');
}));

test('AC-FR-05.4 ยกเลิกข้อความที่ไม่เคยเก็บ (หรือยกเลิกซ้ำ) ไม่เกิด error', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const t = await h.text('x', { name: 'แอน' });
  const from = a.events.length;
  a.unsend('never-seen-id'); a.unsend(t.id); a.unsend(t.id);
  await sleep(500);
  assert.ok(!a.events.slice(from).some((e) => e.t === 'error'), JSON.stringify(a.events.slice(from)));
  assert.equal((await a.send({ text: 'ยังทำงานปกติ' })).ack?.t, 'ack');
}));

test('AC-NFR-01.1 ข้อความที่ทำให้เกิดงานนาน → server ยืนยันรับภายใน 2 วินาที ไม่รอ agy และ client อื่นเห็นทันที', () => withHarness({ control: { default: { mode: 'slow', ms: 5000 } } }, async (h) => {
  const b = await h.as('บอย');
  const a = await h.as('แอน');
  const t0 = Date.now();
  const r = await a.send({ text: 'ส้ม ทำงานนานๆ ให้หน่อย' });
  assert.ok(Date.now() - t0 < 2000, 'ack ช้า ' + (Date.now() - t0));
  const e = await b.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id, { timeout: 2000 });
  assert.ok(e.at - t0 < 2000);
  assert.ok(!h.jobs().some((j) => j.status === 'done'), 'งานต้องยังไม่จบตอนที่ยืนยันรับแล้ว');
}));

test('AC-NFR-02.1 รีสตาร์ท server → ข้อความ รูป รายชื่อสมาชิก และสถานะอ่านยังอยู่ครบและเรียงตามเดิม', async () => {
  const h1 = await startHarness();
  const a = await h1.as('แอน'); const b = await h1.as('บอย');
  await h1.text('แรก', { name: 'แอน' }); await h1.text('สอง', { name: 'แอน' });
  const img = await h1.image({ name: 'แอน' });
  b.read(img.seq);
  await waitFor(() => h1.query('select read_upto from members where name=?', 'บอย')[0]?.read_upto === img.seq);
  const before = h1.messages().map((m) => [m.id, m.text, m.file_path]);
  const ids = { a: a.clientId, b: b.clientId };
  await h1.closeKeepData();
  const h2 = await startHarness({ liveDir: h1.liveDir, agyHome: h1.agyHome });
  try {
    assert.deepEqual(h2.messages().map((m) => [m.id, m.text, m.file_path]), before);
    assert.ok(fs.existsSync(ws(h2, h2.messages().find((m) => m.kind === 'image').file_path)));
    assert.deepEqual(h2.query('select name, read_upto from members order by joined_at').map((r) => r.name), ['แอน', 'บอย']);
    const { FakeClient } = await import('../tools/fake-client.js');
    const back = new FakeClient(h2.baseUrl, { clientId: ids.b });
    await back.connect(); h2.clients.set('back', back);
    const e = await back.join({ name: undefined });
    assert.equal(e.you.name, 'บอย');
    assert.equal(h2.query('select read_upto from members where name=?', 'บอย')[0].read_upto, img.seq);
  } finally { await cleanup(h2); }
});

test('AC-NFR-03.2 log ข้อความที่ส่งเข้ากลุ่ม และ event ที่ส่งถึง client ไม่มี secret', () => withHarness({
  env: { PISOM_SECRET_TOKEN: 'sk-test-very-secret-0123456789' }, control: { default: { mode: 'error' } },
}, async (h) => {
  const a = await h.as('แอน');
  await h.text('ส้ม ช่วยหน่อย');
  await h.waitJobDone();
  await sleep(500);
  const logDir = path.join(h.liveDir, 'logs');
  const logs = fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => fs.readFileSync(path.join(logDir, f), 'utf8')).join('\n') : '';
  const S = 'sk-test-very-secret-0123456789';
  assert.ok(!logs.includes(S), 'log มี secret');
  assert.ok(!h.line.texts().join('\n').includes(S));
  assert.ok(!JSON.stringify(a.events).includes(S));
}));
