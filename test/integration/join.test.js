// FR-06, FR-07, FR-08: เข้ากลุ่มด้วยลิงก์+ชื่อ ตัวตนจาก session ข้อความระบบ
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHarness, startHarness, cleanup, sleep, waitFor } from '../helpers/harness.js';
import { FakeClient } from '../tools/fake-client.js';

const fresh = async (h, name, opt = {}) => { const c = new FakeClient(h.baseUrl, { name, ...opt }); await c.connect(); h.clients.set('raw-' + Math.random(), c); return c; };
const sysRows = (h) => h.messages().filter((m) => m.kind === 'system');

test('AC-FR-06.1 เปิดลิงก์แล้วกรอกชื่อที่ถูกต้อง เข้ากลุ่มได้ทันที ไม่ต้องสมัคร ไม่ต้องใส่รหัส', () => withHarness(async (h) => {
  const c = await fresh(h, 'แอน');
  const e = await c.join();
  assert.equal(e.t, 'joined');
  assert.equal(e.you.name, 'แอน');
  assert.ok(Array.isArray(e.messages));
}));

test('AC-FR-06.2 ชื่อว่าง ยาวเกิน 30 หรือ "พี่ส้ม" ถูกปฏิเสธ (error bad_name) และไม่ถูกนับเป็นสมาชิก', () => withHarness(async (h) => {
  for (const bad of ['', '   ', 'ก'.repeat(31), 'พี่ส้ม']) {
    const c = await fresh(h, bad);
    const e = await c.join({ name: bad });
    assert.equal(e.t, 'error', JSON.stringify(bad));
    assert.equal(e.code, 'bad_name');
    const r = await c.send({ text: 'ลองส่ง' });
    assert.equal(r.error?.code, 'not_joined');
  }
  assert.equal(h.query('select count(*) c from members')[0].c, 0);
  assert.equal(h.messages().length, 0);
}));

test('AC-FR-06.3 ชื่อซ้ำต่อเลข "แอน 2" "แอน 3" ไม่ซ้ำกับใคร', () => withHarness(async (h) => {
  const names = [];
  for (let i = 0; i < 3; i++) { const c = await fresh(h, 'แอน'); names.push((await c.join()).you.name); }
  assert.deepEqual(names, ['แอน', 'แอน 2', 'แอน 3']);
  assert.equal(new Set(h.query('select name from members').map((r) => r.name)).size, 3);
}));

test('AC-FR-06.4 เชื่อมต่อใหม่ด้วย clientId เดิม ได้ชื่อเดิม ไม่มีข้อความ "เข้าร่วม" ซ้ำ และไม่นับเป็นสมาชิกใหม่', () => withHarness(async (h) => {
  const c = await fresh(h, 'แอน');
  await c.join();
  c.drop(); await sleep(200);
  const c2 = await fresh(h, undefined, { clientId: c.clientId });
  const e = await c2.join({ name: undefined });
  assert.equal(e.t, 'joined');
  assert.equal(e.you.name, 'แอน');
  assert.equal(sysRows(h).length, 1);
  assert.equal(h.query('select count(*) c from members')[0].c, 1);
}));

test('AC-FR-06.5 การเชื่อมต่อที่ยังไม่ได้ join ส่งข้อความ อ่านประวัติ อัปโหลด unsend read ไม่ได้ และไม่เห็นข้อมูลกลุ่ม', () => withHarness(async (h) => {
  await h.text('ข้อความลับของกลุ่ม');
  const c = await fresh(h, 'ผู้บุกรุก');
  c.fire({ t: 'send', cmid: 'x1', kind: 'text', text: 'แทรก' });
  c.fire({ t: 'unsend', id: 'whatever' });
  c.fire({ t: 'read', upTo: 99 });
  c.fire({ t: 'history' });
  await sleep(400);
  assert.ok(c.events.every((e) => e.t === 'error' && e.code === 'not_joined'), JSON.stringify(c.events));
  assert.ok(!JSON.stringify(c.events).includes('ข้อความลับของกลุ่ม'));
  const up = await c.upload();
  assert.ok([401, 403].includes(up.status), 'อัปโหลดโดยไม่ได้ join ต้องถูกปฏิเสธ ได้ ' + up.status);
  assert.ok(!h.messages().some((m) => m.text === 'แทรก'));
}));

test('AC-FR-06.6 เปิดลิงก์เฉยๆ โดยไม่ส่งชื่อ ได้เฉพาะหน้ากรอกชื่อ ไม่มีข้อความของกลุ่ม', () => withHarness(async (h) => {
  await h.text('ข้อความที่ไม่ควรรั่วไปหน้าแรก');
  const page = await (await fetch(h.baseUrl + '/')).text();
  assert.ok(!page.includes('ข้อความที่ไม่ควรรั่วไปหน้าแรก'));
  const c = await fresh(h, 'ดูเฉยๆ');
  await sleep(400);
  assert.equal(c.events.length, 0, 'ยังไม่ join ต้องไม่ได้รับ event ใดๆ');
}));

test('AC-FR-07.1 ชื่อผู้ส่งมาจาก session เสมอ ไม่ใช้ชื่อที่ client อ้างมาในข้อมูล', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const b = await h.as('บอย');
  a.fire({ t: 'send', cmid: 'forge1', kind: 'text', text: 'ปลอมชื่อ', name: 'บอย', senderName: 'บอย', sender: 'บอย', senderId: b.clientId, isBot: true });
  const e = await b.waitFor((x) => x.t === 'msg' && x.m.text === 'ปลอมชื่อ');
  assert.equal(e.m.name, 'แอน');
  const row = h.messages().find((m) => m.text === 'ปลอมชื่อ');
  assert.equal(row.sender_name, 'แอน');
  assert.equal(row.sender_id, a.clientId);
  assert.equal(row.is_bot, 0);
}));

test('AC-FR-07.2 session/client id ที่ไม่รู้จัก ส่งอะไรเข้ามาไม่ได้ ไม่เก็บ ไม่เรียก agy', () => withHarness(async (h) => {
  const c = await fresh(h, undefined, { clientId: '00000000-0000-4000-8000-000000000000' });
  const e = await c.join({ name: undefined });
  assert.equal(e.t, 'error');
  const r = await c.send({ text: 'ส้ม ช่วยหน่อย' });
  assert.equal(r.error?.code, 'not_joined');
  const up = await c.upload();
  assert.ok([401, 403].includes(up.status));
  await sleep(300);
  assert.equal(h.messages().length, 0);
  assert.equal(h.jobStarts().length, 0);
}));

test('AC-FR-07.3 client ส่งในนามพี่ส้มไม่ได้ (ชื่อสงวน, kind bot/system ถูกปฏิเสธ) มีแต่ server ที่ส่งในนามพี่ส้ม', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  for (const kind of ['bot', 'system', 'image']) {
    const r = await a.send({ text: 'ปลอมเป็นระบบ', kind });
    assert.ok(r.error, 'kind ' + kind + ' ต้องถูกปฏิเสธ');
  }
  assert.ok(!h.messages().some((m) => m.is_bot === 1 || m.text === 'ปลอมเป็นระบบ'));
  const f = await fresh(h, 'พี่ส้ม');
  assert.equal((await f.join()).t, 'error');
}));

test('AC-FR-08.1 คนเข้ากลุ่มครั้งแรก มีข้อความระบบ "<ชื่อ> เข้าร่วมกลุ่ม" เก็บใน store และ client ทุกตัวเห็น', () => withHarness(async (h) => {
  const a = await h.as('แอน');
  const b = await fresh(h, 'บอย');
  await b.join();
  const e = await a.waitFor((x) => x.t === 'msg' && x.m.kind === 'system' && /บอย/.test(x.m.text));
  assert.match(e.m.text, /บอย.*เข้าร่วมกลุ่ม/);
  assert.ok(sysRows(h).some((m) => /บอย.*เข้าร่วมกลุ่ม/.test(m.text)));
  assert.ok(b.messages().some((m) => m.kind === 'system' && /บอย/.test(m.text)));
}));

test('AC-FR-08.2 ข้อความระบบไม่ทำให้พี่ส้มถูกเรียก แม้ชื่อสมาชิกมีคำว่า "ส้ม"', () => withHarness(async (h) => {
  const c = await fresh(h, 'ส้มโอ');
  await c.join();
  await sleep(600);
  assert.ok(sysRows(h).some((m) => /ส้มโอ/.test(m.text)));
  assert.equal(h.jobStarts().length, 0);
  assert.equal(h.stubEvents().filter((e) => e.event === 'classify').length, 0);
  assert.equal(h.line.sent.length, 0);
}));
