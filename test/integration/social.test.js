// FR-32, FR-33, FR-34, FR-36, FR-37, FR-19.3: เรียลไทม์ mention reply อ่านแล้ว ประวัติ
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, startHarness, cleanup, sleep, waitFor, waitText } from '../helpers/harness.js';
import { FakeClient, joined } from '../tools/fake-client.js';

test('AC-FR-32.1 สมาชิก A, B ต่ออยู่ A ส่ง → B และ A ได้รับเองโดยไม่รีเฟรช ภายใน 2 วินาที', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const t0 = Date.now();
  const r = await a.send({ text: 'สวัสดีทุกคน' });
  const eb = await b.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id, { timeout: 2000 });
  const ea = await a.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id, { timeout: 2000 });
  assert.ok(eb.at - t0 < 2000 && ea.at - t0 < 2000);
  assert.equal(eb.m.name, 'แอน'); assert.equal(eb.m.text, 'สวัสดีทุกคน');
}));

test('AC-FR-32.2 ข้อความของพี่ส้ม (ตอบรับ อัปเดต ผลลัพธ์) client ทุกตัวเห็นเป็นสมาชิกชื่อ "พี่ส้ม" ในลำดับเดียวกับข้อความอื่น', () => withHarness({ env: { ACK_DELAY_MS: '1000' }, control: { default: { mode: 'slow', ms: 3000 } } }, async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  await a.send({ text: 'ส้ม ช่วยหน่อย' });
  await waitText(h, /พี่ส้มจำลอง/, { timeout: 15000 });
  await waitFor(() => b.messages().some((m) => /พี่ส้มจำลอง/.test(m.text)));
  const bots = b.messages().filter((m) => m.name === 'พี่ส้ม');
  assert.ok(bots.length >= 2 && bots.every((m) => m.isBot === true), 'ต้องมี ack + ผลลัพธ์ ได้ ' + bots.length);
  const seqs = b.messages().map((m) => m.seq);
  assert.deepEqual(seqs, [...seqs].sort((x, y) => x - y));
  const cmd = b.messages().find((m) => m.text === 'ส้ม ช่วยหน่อย');
  assert.ok(bots[0].seq > cmd.seq);
}));

test('AC-FR-32.3 client หลุดแล้วมีข้อความใหม่ → เชื่อมต่อใหม่ด้วย client id เดิม ได้ข้อความที่พลาดครบ ไม่ขาดไม่ซ้ำ', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  await a.send({ text: 'ก่อนหลุด' });
  await b.waitFor((x) => x.t === 'msg' && x.m.text === 'ก่อนหลุด');
  const last = b.lastSeq; const id = b.clientId;
  b.drop(); await sleep(200);
  const sent = [];
  for (const t of ['พลาด 1', 'พลาด 2', 'พลาด 3']) sent.push((await a.send({ text: t })).ack.id);
  const b2 = new FakeClient(h.baseUrl, { clientId: id });
  await b2.connect(); h.clients.set('b2', b2);
  const e = await b2.join({ name: undefined, since: last });
  assert.deepEqual(e.messages.map((m) => m.id), sent);
  assert.equal(new Set(e.messages.map((m) => m.id)).size, e.messages.length);
}));

test('AC-FR-32.4 สมาชิก 10 คนต่อพร้อมกัน คนหนึ่งส่ง ทุกคนได้รับครบ', () => withHarness(async (h) => {
  const cs = [];
  for (let i = 0; i < 10; i++) cs.push(await h.as('สมาชิก' + i));
  const r = await cs[0].send({ text: 'ประกาศถึงทุกคน' });
  await Promise.all(cs.map((c) => c.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id, { timeout: 3000 })));
}));

test('AC-FR-19.3 client หลุดระหว่างที่ผลของงานออกมา → เชื่อมต่อกลับแล้วได้ข้อความของพี่ส้มที่พลาดไป', () => withHarness({ env: { ACK_DELAY_MS: '1000' }, control: { default: { mode: 'slow', ms: 3500 } } }, async (h) => {
  const a = await h.as('แอน');
  await a.send({ text: 'ส้ม ช่วยหน่อย' });
  await a.waitFor((x) => x.t === 'msg' && x.m.isBot);
  const id = a.clientId, last = a.lastSeq;
  a.drop();
  await waitText(h, /พี่ส้มจำลอง/, { timeout: 15000 });
  const a2 = new FakeClient(h.baseUrl, { clientId: id });
  await a2.connect(); h.clients.set('a2', a2);
  const e = await a2.join({ name: undefined, since: last });
  assert.ok(e.messages.some((m) => /พี่ส้มจำลอง/.test(m.text)));
  assert.equal(new Set(e.messages.map((m) => m.id)).size, e.messages.length);
}));

test('AC-FR-33.1 ข้อความ mention สมาชิกอื่น เก็บรายการ mention ส่งถึงทุก client และไม่ทำให้เรียก agy', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  await a.send({ text: '@บอย ไปกินข้าวกัน', mentions: ['บอย'] });
  const e = await b.waitFor((x) => x.t === 'msg' && /ไปกินข้าว/.test(x.m.text));
  assert.deepEqual(e.m.mentions, ['บอย']);
  assert.deepEqual(JSON.parse(h.messages().find((m) => /ไปกินข้าว/.test(m.text)).mentions), ['บอย']);
  await sleep(500);
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.stubEvents().filter((x) => x.event === 'classify').length, 0);
}));

test('AC-FR-33.2 ข้อความที่ mention พี่ส้ม (ไม่มีคำว่า ส้ม ในตัวอักษร) นับเป็นการเรียกโดยตรง ข้ามชั้น 2', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  await a.send({ text: '@bot ช่วยดูให้หน่อย', mentions: ['พี่ส้ม'] });
  await waitFor(() => h.jobStarts().length === 1, { timeout: 15000, what: 'งานจาก mention' });
  assert.equal(h.stubEvents().filter((x) => x.event === 'classify').length, 0);
}));

test('AC-FR-34.1 ตอบกลับข้อความ → เก็บอ้างอิง และ client ได้ตัวอย่างข้อความ (ไม่เกิน 100 ตัวอักษร พร้อมชื่อผู้ส่ง)', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const long = 'นัดกินข้าว '.repeat(40);
  const m = await a.send({ text: long });
  const r = await b.send({ text: 'ตกลง', replyTo: m.ack.id });
  const e = await a.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id);
  assert.equal(e.m.replyTo, m.ack.id);
  assert.equal(e.m.replyPreview.name, 'แอน');
  assert.ok(e.m.replyPreview.text.length > 0 && e.m.replyPreview.text.length <= 100, 'ยาว ' + e.m.replyPreview.text.length);
  assert.equal(h.messages().find((x) => x.id === r.ack.id).reply_to, m.ack.id);
}));

test('AC-FR-34.2 อ้างถึงข้อความที่ไม่มี/ถูกยกเลิกแล้ว → ส่งได้ตามปกติ ไม่มีตัวอย่างข้อความ ไม่ error', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const gone = await a.send({ text: 'จะลบ' });
  a.unsend(gone.ack.id);
  await b.waitFor((x) => x.t === 'unsent');
  for (const target of ['ไม่มีข้อความนี้', gone.ack.id]) {
    const r = await b.send({ text: 'ตอบถึง ' + target.slice(0, 4), replyTo: target });
    assert.ok(r.ack, JSON.stringify(r));
    const e = await a.waitFor((x) => x.t === 'msg' && x.m.id === r.ack.id);
    assert.ok(!e.m.replyPreview);
  }
}));

test('AC-FR-36.1 สมาชิก B รายงานอ่านถึง M → จำนวนผู้อ่านของ M และข้อความก่อนหน้าเพิ่ม และผู้ส่งเห็นตัวเลขใหม่ทันที', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย'); await h.as('ซี');
  const m1 = await a.send({ text: 'หนึ่ง' }); const m2 = await a.send({ text: 'สอง' });
  b.read(m2.ack.seq);
  const e = await a.waitFor((x) => x.t === 'reads' && x.counts[m2.ack.seq] === 1, { what: 'reads' });
  assert.equal(e.counts[m1.ack.seq], 1, 'ข้อความก่อนหน้านับด้วย');
}));

test('AC-FR-36.2 ผู้ส่งอ่านข้อความตัวเอง หรืออ่านข้อความของพี่ส้ม ไม่ถูกนับ', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const m = await a.send({ text: 'ของฉัน' });
  a.read(m.ack.seq);
  await sleep(400);
  assert.ok(!a.reads()[m.ack.seq], 'ผู้ส่งไม่นับตัวเอง ได้ ' + a.reads()[m.ack.seq]);
  await a.send({ text: 'ส้ม ช่วยหน่อย' });
  const bot = await b.waitFor((x) => x.t === 'msg' && x.m.isBot);
  b.read(bot.m.seq);
  await sleep(400);
  assert.ok(!(a.reads()[bot.m.seq] > 0), 'ข้อความของพี่ส้มไม่แสดงจำนวนอ่าน');
  const row = h.query('select count(*) c from members where name=?', 'พี่ส้ม')[0].c;
  assert.equal(row, 0, 'พี่ส้มต้องไม่อยู่ในรายชื่อผู้อ่าน');
}));

test('AC-FR-36.3 รายงานซ้ำ หรือรายงานถึงข้อความที่เก่ากว่า จำนวนไม่เพิ่มซ้ำและไม่ลดลง', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const m1 = await a.send({ text: 'หนึ่ง' }); const m2 = await a.send({ text: 'สอง' });
  b.read(m2.ack.seq);
  await a.waitFor((x) => x.t === 'reads' && x.counts[m2.ack.seq] === 1);
  b.read(m2.ack.seq); b.read(m1.ack.seq); b.read(1);
  await sleep(500);
  assert.equal(a.reads()[m2.ack.seq], 1);
  assert.equal(a.reads()[m1.ack.seq], 1);
}));

test('AC-FR-36.4 B ยังไม่เคยรายงานอ่านข้อความที่ใหม่กว่า → ไม่ถูกนับเป็นผู้อ่านข้อความนั้น', () => withHarness(async (h) => {
  const a = await h.as('แอน'); const b = await h.as('บอย');
  const m1 = await a.send({ text: 'หนึ่ง' });
  b.read(m1.ack.seq);
  await a.waitFor((x) => x.t === 'reads' && x.counts[m1.ack.seq] === 1);
  const m2 = await a.send({ text: 'สอง' });
  await sleep(500);
  assert.ok(!a.reads()[m2.ack.seq]);
}));

test('AC-FR-37.1 มีข้อความ 50 ข้อความก่อนหน้า คนใหม่เข้ากลุ่มได้รับประวัติทั้งหมดตามลำดับ รวมช่วงก่อนเข้ามา', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const ids = [];
  for (let i = 0; i < 50; i++) ids.push((await a.send({ text: 'ข้อความที่ ' + i })).ack.id);
  const late = new FakeClient(h.baseUrl, { name: 'มาทีหลัง' }); await late.connect(); h.clients.set('late', late);
  const e = await late.join();
  const got = e.messages.filter((m) => /^ข้อความที่ \d+$/.test(m.text)).map((m) => m.id);
  assert.deepEqual(got, ids);
}));

test('AC-FR-37.2 สมาชิกเดิมกลับมา เห็นประวัติเดิมครบ ข้อความที่ยกเลิกแสดงเป็นยกเลิก ไม่มีเนื้อหา', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const k = await a.send({ text: 'เก็บไว้' }); const g = await a.send({ text: 'ลับ' });
  a.unsend(g.ack.id);
  await a.waitFor((x) => x.t === 'unsent');
  const id = a.clientId; a.drop(); await sleep(200);
  const a2 = new FakeClient(h.baseUrl, { clientId: id }); await a2.connect(); h.clients.set('a2', a2);
  const e = await a2.join({ name: undefined });
  assert.ok(e.messages.some((m) => m.id === k.ack.id && m.text === 'เก็บไว้'));
  const un = e.messages.find((m) => m.id === g.ack.id);
  assert.ok(un.unsent === true && !un.text);
  assert.ok(!JSON.stringify(e).includes('ลับ'));
}));

test('AC-FR-37.3 server รีสตาร์ท → สมาชิกกลับมาเห็นประวัติครบ', async () => {
  const h1 = await startHarness();
  const a = await h1.as('แอน');
  const ids = [];
  for (const t of ['หนึ่ง', 'สอง', 'สาม']) ids.push((await a.send({ text: t })).ack.id);
  const cid = a.clientId;
  await h1.closeKeepData();
  const h2 = await startHarness({ liveDir: h1.liveDir, agyHome: h1.agyHome });
  try {
    const a2 = new FakeClient(h2.baseUrl, { clientId: cid }); await a2.connect(); h2.clients.set('a2', a2);
    const e = await a2.join({ name: undefined });
    assert.deepEqual(e.messages.filter((m) => ids.includes(m.id)).map((m) => m.id), ids);
  } finally { await cleanup(h2); }
});
