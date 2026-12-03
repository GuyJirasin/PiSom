// FR-38.6, FR-39.1 ระดับหน่วย: หน้าเว็บไม่ใช้วิธีแทรก HTML จากข้อความ และสร้าง QR ได้
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from './_load.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('AC-FR-38.6 โค้ดหน้าเว็บ (ui/*.js) ไม่ใช้ innerHTML / outerHTML / insertAdjacentHTML / document.write / eval กับข้อความ', () => {
  const dir = path.join(root, 'ui');
  assert.ok(fs.existsSync(dir), 'ต้องมีโฟลเดอร์ ui/');
  const js = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(js.length >= 1, 'ต้องมีสคริปต์หน้าเว็บอย่างน้อย 1 ไฟล์');
  for (const f of js) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(src, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(|\beval\(|new Function\(/, f);
  }
});

test('AC-FR-39.1 makeQr คืน SVG ที่แทนลิงก์ (ลิงก์ต่างกันได้ภาพต่างกัน)', async () => {
  const { makeQr } = await load('qr.js');
  const a = await makeQr('https://a.trycloudflare.com/');
  const b = await makeQr('https://b.trycloudflare.com/');
  assert.match(a, /^\s*<svg/);
  assert.notEqual(a, b);
});
