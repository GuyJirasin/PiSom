// agy ปลอม (DESIGN §10.2): เลียนแบบ output ของ `agy -p ... --output-format stream-json`
// ควบคุมด้วยไฟล์ JSON ที่ env STUB_CONTROL ชี้ไป อ่านใหม่ทุกครั้งที่ถูกเรียก:
//   { "next": [ {mode,...}, ... ], "default": {mode,...}, "rejectConversation": false, "classifier": "ok"|"crash"|"slow" }
// แต่ละครั้งที่ถูกเรียกแบบ -p จะเอา mode จาก next ตัวแรก (ถ้าไม่มีใช้ default)
// mode: ok | slow | steps | error | quota | hang | long | dirty | empty | web
// ทุกครั้งเขียน log เป็น JSON line ที่ STUB_LOG
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const argv = process.argv.slice(2);
const control = (() => {
  try { return JSON.parse(fs.readFileSync(process.env.STUB_CONTROL, 'utf8')); } catch { return {}; }
})();
const log = (o) => {
  if (!process.env.STUB_LOG) return;
  fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ t: Date.now(), pid: process.pid, ...o }) + '\n');
};
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

const NOT_ADDRESSED = /ส้มตำ|ซื้อส้ม|ส้มเขียวหวาน|ส้มโอ|ลูกละ/;

// ---------- โหมด warm classifier (ไม่มี -p, อ่านบรรทัดจาก stdin) ----------
async function classifierLoop() {
  log({ event: 'classifier-start', argv });
  if (control.classifier === 'crash') process.exit(1);
  let buf = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let text = line;
      try { const j = JSON.parse(line); text = j.message?.content ?? j.text ?? line; } catch { /* ข้อความดิบ */ }
      if (control.classifier === 'slow') await sleep(30_000);
      const yes = !NOT_ADDRESSED.test(text);
      log({ event: 'classify', text, verdict: yes });
      out({ event: 'result', result: { status: 'SUCCESS', response: yes ? 'YES' : 'NO' } });
    }
  }
}

// ---------- โหมดงานหลัก (-p) ----------
async function job() {
  const prompt = arg('-p') ?? '';
  const conversation = arg('--conversation');
  const spec = (control.next && control.next.length ? control.next.shift() : null) ?? control.default ?? { mode: 'ok' };
  if (control.next) fs.writeFileSync(process.env.STUB_CONTROL, JSON.stringify(control));
  const start = { event: 'start', argv, cwd: process.cwd(), prompt, conversation, mode: spec.mode,
    autoCompact: process.env.AGY_CLI_AUTO_COMPACT_OVERRIDE,
    secretEnv: process.env.PISOM_SECRET_TOKEN ?? null };
  log(start);

  if (conversation && control.rejectConversation) {
    out({ event: 'result', result: { status: 'ERROR', response: '', error: 'conversation not found: ' + conversation } });
    log({ event: 'end', reason: 'bad-conversation' });
    process.exit(1);
  }

  const convId = conversation ?? `stub-conv-${process.pid}`;
  out({ event: 'init', conversation_id: convId });

  const steps = spec.steps ?? (spec.mode === 'steps' || spec.mode === 'slow' ? [{ tool: 'search_web' }] : []);
  for (const s of steps) {
    out({ event: 'step_update', step_update: { conversation_id: convId, step_type: 'tool', state: 'ACTIVE', tool_name: s.tool } });
    if (s.delayMs) await sleep(s.delayMs);
  }

  switch (spec.mode) {
    case 'slow': await sleep(spec.ms ?? 3000); break;
    case 'steps': break;
    case 'hang': {
      const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
      log({ event: 'child', childPid: child.pid });
      await new Promise(() => {}); // ไม่จบ
      break;
    }
    case 'error':
      out({ event: 'result', result: { status: 'ERROR', response: '', error: 'internal tool failure at C:\\Users\\Jirasin\\x.js:10\n    at stack' } });
      log({ event: 'end', reason: 'error' });
      process.exit(1);
      break;
    case 'quota':
      out({ event: 'result', result: { status: 'ERROR', response: '', error: 'RESOURCE_EXHAUSTED: quota exceeded for this model' } });
      log({ event: 'end', reason: 'quota' });
      process.exit(1);
      break;
    case 'empty':
      log({ event: 'end', reason: 'empty' });
      process.exit(0);
      break;
    case 'web': {
      const m = prompt.match(/public[\\/]+([A-Za-z0-9_-]{16,})/);
      if (m) {
        const dir = path.join(process.cwd(), 'public', m[1]);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>stub</title><h1>${spec.html ?? 'หน้าทดสอบ'}</h1>`);
      }
      break;
    }
    default: break;
  }

  let response = spec.response ?? 'เรียบร้อยค่ะ นี่คือคำตอบจากพี่ส้มจำลอง';
  if (spec.mode === 'long') response = spec.response ?? 'ก'.repeat(1500);
  if (spec.mode === 'dirty') response = spec.response ??
    'ผลงานอยู่ที่ **file:///C:/Users/Jirasin/PiSom/live/workspace/public/x/index.html** และ [ดูที่นี่](C:\\Users\\Jirasin\\a.html) เรียบร้อย';
  // คำขอย่อข้อความ (AC-FR-30.4): ถ้า prompt ขอให้ย่อและ control สั่งให้ย่อสำเร็จ
  if (/ย่อ/.test(prompt) && control.shortenWorks) response = 'สรุปสั้นๆ ค่ะ';
  out({ event: 'result', result: { status: 'SUCCESS', response, conversation_id: convId } });
  log({ event: 'end', reason: 'ok' });
  process.exit(0);
}

if (argv.includes('-p')) await job(); else await classifierLoop();
