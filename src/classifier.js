// ชั้น 2 (FR-11): agy ค้างไว้ (warm) แบบ stream-json ตัดสินทีละข้อความ ตอบ YES/NO
// ส่งเข้า stdin: {"event":"user","message":{"content":"..."}} (ตรวจกับ agy 1.5.8 จริงแล้ว)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnAgy, killTree, lineParser } from './agy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const RESTART_EVERY = 20;

export function createClassifier({ cfg, store, log }) {
  const instruction = fs.readFileSync(path.join(here, '..', 'prompts', 'classifier.md'), 'utf8').trim();
  let proc = null;
  let pending = null; // { resolve }
  let count = 0;
  let chain = Promise.resolve();
  let stopped = false;

  function stopProc() {
    if (proc) { const p = proc; proc = null; killTree(p); }
    if (pending) { pending.resolve(null); pending = null; }
  }

  function ensure() {
    if (proc) return proc;
    fs.mkdirSync(cfg.workspaceDir, { recursive: true });
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '-p=', '--effort', 'low', '--dangerously-skip-permissions'];
    const p = spawnAgy(cfg, args, { cwd: cfg.workspaceDir, stdin: 'pipe' });
    proc = p; count = 0;
    p.stdout.on('data', lineParser((e) => {
      if (e.event === 'init' && e.conversationId && !store.closed) store.addConversationId(e.conversationId);
      if (e.event === 'result' && pending) { const r = pending; pending = null; r.resolve(e); }
    }));
    p.stderr.on('data', () => {});
    p.stdin.on('error', () => {});
    p.on('error', () => { if (proc === p) stopProc(); });
    p.on('close', () => { if (proc === p) { proc = null; if (pending) { pending.resolve(null); pending = null; } } });
    return p;
  }

  function ask(content) {
    return new Promise((resolve) => {
      let p;
      try { p = ensure(); } catch { return resolve(null); }
      const timer = setTimeout(() => { log('classifier: หมดเวลา'); stopProc(); }, cfg.classifierTimeoutMs);
      pending = { resolve: (e) => { clearTimeout(timer); resolve(e); } };
      p.stdin.write(JSON.stringify({ event: 'user', message: { content } }) + '\n');
    });
  }

  async function judgeOne(text, context) {
    if (stopped) return null;
    if (count >= RESTART_EVERY) stopProc();
    const ctx = context.length ? `ข้อความก่อนหน้า:\n${context.map((c) => `- ${c}`).join('\n')}\n\n` : '';
    const content = `${instruction}\n\n${ctx}ข้อความล่าสุดที่ต้องตัดสิน: ${text}`;
    count++;
    const r = await ask(content);
    if (!r || r.status !== 'SUCCESS') { if (r) stopProc(); return null; }
    const a = r.response.trim().toUpperCase();
    if (a.startsWith('YES')) return true;
    if (a.startsWith('NO')) return false;
    return null;
  }

  return {
    /** คืน true/false หรือ null ถ้าตัดสินไม่ได้ (ให้ใช้กฎสำรอง) ทำทีละข้อความ */
    judge(text, context = []) {
      const run = chain.then(() => judgeOne(text, context), () => judgeOne(text, context));
      chain = run.catch(() => null);
      return run.catch(() => null);
    },
    warm() { if (!stopped) try { ensure(); } catch { /* ignore */ } },
    stop() { stopped = true; stopProc(); },
  };
}
