// FR-01.4, FR-01.5, FR-05, FR-06.4, FR-36, NFR-02.1 ระดับหน่วย (store = SQLite ตาม DESIGN §6)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './_load.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'store-')), 'store.sqlite');
let n = 0;
const msg = (id, text = 't' + id, extra = {}) => ({ id, cmid: 'c' + (++n), ts: 1000 + n, senderId: 'U1', senderName: 'แอน', kind: 'text', text, ...extra });

test('AC-FR-01.4 ข้อความได้เลข seq เพิ่มต่อเนื่องตามลำดับที่ server รับ และ listMessages เรียงตาม seq', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  const a = s.addMessage(msg('m1', 'a', { ts: 3000 }));
  const b = s.addMessage(msg('m2', 'b', { ts: 1000 })); // เวลาจากนาฬิกาที่ต่างกันไม่มีผลต่อลำดับ
  const c = s.addMessage(msg('m3', 'c', { ts: 2000 }));
  assert.ok(a.seq < b.seq && b.seq < c.seq);
  assert.deepEqual(s.listMessages({}).map((m) => m.id), ['m1', 'm2', 'm3']);
  assert.deepEqual(s.listMessages({ sinceSeq: a.seq }).map((m) => m.id), ['m2', 'm3']);
  s.close();
});

test('AC-FR-01.5 client message id เดิมของผู้ส่งเดิมส่งซ้ำ เก็บแค่ 1 รายการ (ไม่ใช่ผู้ส่งต่างกัน)', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  const first = s.addMessage({ ...msg('d1'), cmid: 'same' });
  const dup = s.addMessage({ ...msg('d2'), cmid: 'same' });
  assert.ok(first && first.seq);
  assert.equal(dup, null);
  const other = s.addMessage({ ...msg('d3'), cmid: 'same', senderId: 'U2' });
  assert.ok(other, 'ผู้ส่งคนอื่นใช้ cmid เดียวกันได้');
  assert.equal(s.listMessages({}).length, 2);
  s.close();
});

test('AC-FR-05.1 unsendMessage เคลียร์เนื้อหา ตั้ง unsent=1 และคืนค่าเดิมของไฟล์ให้ผู้เรียกลบ', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  s.addMessage(msg('a', 'ลับ'));
  s.addMessage(msg('img', '', { kind: 'image', filePath: 'chat/img/img.png' }));
  const r = s.unsendMessage('img');
  assert.equal(r.filePath, 'chat/img/img.png');
  s.unsendMessage('a');
  const rows = s.listMessages({});
  assert.deepEqual(rows.map((m) => [m.id, m.unsent, m.text || '', m.file_path ?? null]), [['a', 1, '', null], ['img', 1, '', null]]);
  s.close();
});

test('AC-FR-05.4 unsend ของข้อความที่ไม่เคยเก็บแล้วไม่เกิด error', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  assert.doesNotThrow(() => s.unsendMessage('never-existed'));
  assert.equal(s.unsendMessage('never-existed'), null);
  s.close();
});

test('AC-FR-06.4 สมาชิก: จับคู่ clientId ↔ ชื่อ และหาด้วย clientId ได้หลังเปิดใหม่', async () => {
  const { openStore } = await load('store.js');
  const p = tmp();
  let s = openStore(p);
  s.addMember({ clientId: 'cid-1', name: 'แอน' });
  s.close();
  s = openStore(p);
  assert.equal(s.getMember('cid-1').name, 'แอน');
  assert.equal(s.getMember('ไม่มี'), undefined);
  assert.deepEqual(s.listMembers().map((m) => m.name), ['แอน']);
  s.close();
});

test('AC-FR-36.3 setRead ไม่ลดลงและไม่เพิ่มซ้ำ', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  s.addMember({ clientId: 'c1', name: 'แอน' });
  assert.equal(s.setRead('c1', 5), true);
  assert.equal(s.setRead('c1', 3), false);
  assert.equal(s.setRead('c1', 5), false);
  assert.equal(s.getMember('c1').read_upto, 5);
  s.close();
});

test('AC-NFR-02.1 ปิดแล้วเปิดใหม่ ข้อความ รูป รายชื่อสมาชิก และสถานะอ่านยังครบและเรียงเหมือนเดิม', async () => {
  const { openStore } = await load('store.js');
  const p = tmp();
  let s = openStore(p);
  s.addMessage(msg('x2')); s.addMessage(msg('x1'));
  s.addMessage(msg('img', '', { kind: 'image', filePath: 'chat/img/img.png' }));
  s.addMember({ clientId: 'c1', name: 'แอน' }); s.setRead('c1', 2);
  s.close();
  s = openStore(p);
  const rows = s.listMessages({});
  assert.deepEqual(rows.map((m) => m.id), ['x2', 'x1', 'img']);
  assert.equal(rows[2].file_path, 'chat/img/img.png');
  assert.equal(s.getMember('c1').read_upto, 2);
  s.close();
});
