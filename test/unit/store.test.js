// FR-01.4, FR-01.5, FR-05, NFR-02.1 ระดับหน่วย (store = SQLite ตาม DESIGN §5)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './_load.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'store-')), 'store.sqlite');
const msg = (id, ts, text = 't' + id, extra = {}) => ({ id, ts, senderId: 'U1', senderName: 'A', kind: 'text', text, ...extra });

test('AC-FR-01.4 เรียงตามเวลาของ event ไม่ใช่ลำดับที่ถึง', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  s.addMessage(msg('m2', 2000));
  s.addMessage(msg('m1', 1000));
  s.addMessage(msg('m3', 3000));
  assert.deepEqual(s.listMessages({}).map((m) => m.id), ['m1', 'm2', 'm3']);
  s.close();
});

test('AC-FR-01.5 message id ซ้ำเก็บแค่ 1 รายการ', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  assert.equal(s.addMessage(msg('dup', 1000)), true);
  assert.equal(s.addMessage(msg('dup', 1000)), false);
  assert.equal(s.listMessages({}).length, 1);
  s.close();
});

test('AC-FR-05.1 deleteMessage ลบข้อความและไม่ปรากฏในรายการอีก', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  s.addMessage(msg('a', 1000));
  s.addMessage(msg('b', 2000));
  s.deleteMessage('a');
  assert.deepEqual(s.listMessages({}).map((m) => m.id), ['b']);
  s.close();
});

test('AC-FR-05.2 ลบข้อความที่ไม่เคยเก็บแล้วไม่เกิด error', async () => {
  const { openStore } = await load('store.js');
  const s = openStore(tmp());
  assert.doesNotThrow(() => s.deleteMessage('never-existed'));
  s.close();
});

test('AC-NFR-02.1 ปิดแล้วเปิดใหม่ ข้อความยังครบและเรียงเหมือนเดิม', async () => {
  const { openStore } = await load('store.js');
  const p = tmp();
  let s = openStore(p);
  s.addMessage(msg('x2', 2000)); s.addMessage(msg('x1', 1000));
  s.addMessage(msg('img', 3000, '', { kind: 'image', filePath: 'chat/img/img.png' }));
  s.close();
  s = openStore(p);
  const rows = s.listMessages({});
  assert.deepEqual(rows.map((m) => m.id), ['x1', 'x2', 'img']);
  assert.equal(rows[2].file_path, 'chat/img/img.png');
  s.close();
});
