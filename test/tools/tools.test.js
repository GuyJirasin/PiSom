// ตรวจตัวช่วยทดสอบเอง (ต้องผ่านตั้งแต่ก่อนมี src) เพื่อให้มั่นใจว่า test ของจริงที่ล้ม ล้มเพราะ src ยังไม่มี ไม่ใช่เพราะเครื่องมือพัง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { startFakeLine, sign, textEvent, TEST_TOKEN, TEST_SECRET } from './fake-line.js';
import { STUB_PATH } from '../helpers/harness.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' };

test('tools: sign() ตรงกับ HMAC-SHA256 base64 ของ LINE', () => {
  const s = sign('{"a":1}');
  assert.match(s, /^[A-Za-z0-9+/]+=*$/);
  assert.equal(s, sign('{"a":1}', TEST_SECRET));
  assert.notEqual(s, sign('{"a":2}'));
});

test('tools: fake-line reply token ใช้ได้ครั้งเดียว และ push บันทึกข้อความ', async () => {
  const line = await startFakeLine();
  try {
    const e = textEvent('x');
    line.registerToken(e.replyToken);
    const post = (p, b) => fetch(line.url + p, { method: 'POST', headers: auth, body: JSON.stringify(b) });
    const r1 = await post('/v2/bot/message/reply', { replyToken: e.replyToken, messages: [{ type: 'text', text: 'a' }] });
    assert.equal(r1.status, 200);
    const r2 = await post('/v2/bot/message/reply', { replyToken: e.replyToken, messages: [{ type: 'text', text: 'b' }] });
    assert.equal(r2.status, 400);
    const r3 = await post('/v2/bot/message/push', { to: 'C1', messages: [{ type: 'text', text: 'c' }] });
    assert.equal(r3.status, 200);
    assert.deepEqual(line.sent.map((s) => [s.channel, s.text]), [['reply', 'a'], ['push', 'c']]);
    line.faults.push.push(500);
    const r4 = await post('/v2/bot/message/push', { to: 'C1', messages: [{ type: 'text', text: 'd' }] });
    assert.equal(r4.status, 500);
    const bad = await fetch(line.url + '/v2/bot/message/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(bad.status, 401);
  } finally { await line.close(); }
});

function runStub(args, control) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stubchk-'));
  const ctl = path.join(dir, 'c.json');
  const lg = path.join(dir, 'l.log');
  fs.writeFileSync(ctl, JSON.stringify(control));
  const r = spawnSync(process.execPath, [STUB_PATH, ...args], { cwd: dir, env: { ...process.env, STUB_CONTROL: ctl, STUB_LOG: lg, AGY_CLI_AUTO_COMPACT_OVERRIDE: '80%' }, encoding: 'utf8', input: '' });
  return { ...r, lines: r.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)), log: fs.existsSync(lg) ? fs.readFileSync(lg, 'utf8') : '' };
}

test('tools: agy-stub โหมด ok ส่ง init/step/result และบันทึก log', () => {
  const r = runStub(['-p', 'สวัสดี', '--output-format', 'stream-json'], { default: { mode: 'steps', steps: [{ tool: 'search_web' }] } });
  assert.equal(r.status, 0);
  assert.deepEqual(r.lines.map((l) => l.event), ['init', 'step_update', 'result']);
  assert.equal(r.lines[2].result.status, 'SUCCESS');
  assert.match(r.log, /"autoCompact":"80%"/);
});

test('tools: agy-stub โหมด error/quota ออกด้วย exit 1 และ rejectConversation ทำงาน', () => {
  assert.equal(runStub(['-p', 'x'], { default: { mode: 'error' } }).status, 1);
  const q = runStub(['-p', 'x'], { default: { mode: 'quota' } });
  assert.equal(q.status, 1);
  assert.match(q.lines.at(-1).result.error, /quota/i);
  const c = runStub(['-p', 'x', '--conversation', 'abc'], { default: { mode: 'ok' }, rejectConversation: true });
  assert.equal(c.status, 1);
});

test('tools: agy-stub โหมด warm classifier ตอบ YES/NO ตามข้อความ', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stubchk-'));
  const ctl = path.join(dir, 'c.json'); fs.writeFileSync(ctl, '{}');
  const p = spawn(process.execPath, [STUB_PATH], { env: { ...process.env, STUB_CONTROL: ctl }, stdio: ['pipe', 'pipe', 'inherit'] });
  const got = [];
  p.stdout.on('data', (d) => got.push(...d.toString().split('\n').filter(Boolean).map((l) => JSON.parse(l).result.response)));
  p.stdin.write(JSON.stringify({ event: 'user', message: { content: 'ส้มตำเผ็ดไหม' } }) + '\n');
  p.stdin.write(JSON.stringify({ event: 'user', message: { content: 'ส้ม ช่วยสรุปหน่อย' } }) + '\n');
  await new Promise((r) => setTimeout(r, 800));
  p.kill();
  assert.deepEqual(got, ['NO', 'YES']);
});
