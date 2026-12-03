// ตรวจตัวช่วยทดสอบเอง (ต้องผ่านตั้งแต่ก่อนมี src) เพื่อให้ test จริงที่ล้ม ล้มเพราะ src ยังไม่มี ไม่ใช่เพราะเครื่องมือพัง
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { FakeClient, TEST_IMAGE } from './fake-client.js';
import { STUB_PATH } from '../helpers/harness.js';

test('tools: fake-client join/send/ack กับ server จำลองตามโปรโตคอล DESIGN §7', async () => {
  const srv = http.createServer();
  const wss = new WebSocketServer({ server: srv, path: '/ws' });
  let seq = 0;
  wss.on('connection', (ws) => ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t === 'join') ws.send(JSON.stringify({ t: 'joined', you: { name: m.name }, messages: [], reads: {} }));
    if (m.t === 'send') { seq++; ws.send(JSON.stringify({ t: 'ack', cmid: m.cmid, id: 'id' + seq, seq })); ws.send(JSON.stringify({ t: 'msg', m: { id: 'id' + seq, seq, text: m.text, name: 'a' } })); }
  }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const c = new FakeClient('http://127.0.0.1:' + srv.address().port, { name: 'a' });
  try {
    await c.connect();
    assert.equal((await c.join()).t, 'joined');
    const r = await c.send({ text: 'hi' });
    assert.equal(r.ack.seq, 1);
    await c.waitFor((e) => e.t === 'msg');
    assert.deepEqual(c.messages().map((m) => m.text), ['hi']);
    assert.ok(fs.statSync(TEST_IMAGE).size > 0);
  } finally { await c.close(); wss.close(); srv.close(); }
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
