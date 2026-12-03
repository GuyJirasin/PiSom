// เรียก agy แบบ headless (DESIGN §6.2) รูปแบบ event ของ agy 1.5.8 ที่ตรวจจริง:
//   {"event":"init","conversation_id":...}
//   {"event":"step_update","step_update":{"step_type":"tool","tool_name":...,"state":...}}
//   {"event":"result","result":{"status":"SUCCESS|ERROR","response":...,"error":...,"conversation_id":...}}
import { spawn, spawnSync } from 'node:child_process';

export function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
  }
}

// สภาพแวดล้อมของ agy: ไม่ส่ง secret ให้ agent (R-2, DEC-07) ส่งต่อเฉพาะตัวแปร STUB_* ของชุดทดสอบ
export const SECRET_RE = /SECRET|TOKEN|PASSWORD|API_?KEY/i;

export function agyEnv(cfg) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (SECRET_RE.test(k)) delete env[k];
  for (const [k, v] of Object.entries(cfg?.env ?? {})) if (k.startsWith('STUB_')) env[k] = v;
  env.AGY_CLI_AUTO_COMPACT_OVERRIDE = '80%';
  return env;
}

export function spawnAgy(cfg, args, { cwd, stdin = 'ignore' } = {}) {
  return spawn(cfg.agyBin, [...cfg.agyArgs, ...args], {
    cwd, env: agyEnv(cfg), stdio: [stdin, 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32',
  });
}

/** แยกบรรทัด JSON จาก stdout ทีละ event */
export function lineParser(onEvent) {
  let buf = '';
  return (chunk) => {
    buf += chunk.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try { onEvent(normalize(JSON.parse(line))); } catch { /* ไม่ใช่ JSON */ }
    }
  };
}

export function normalize(o) {
  const event = o.event ?? o.type;
  if (event === 'init') return { event, conversationId: o.conversation_id ?? o.init?.conversation_id };
  if (event === 'step_update') { const s = o.step_update ?? o; return { event, stepType: s.step_type, tool: s.tool_name, state: s.state }; }
  if (event === 'result') { const r = o.result ?? o; return { event, status: r.status, response: r.response ?? '', error: r.error ?? '', conversationId: r.conversation_id }; }
  return { event };
}

/**
 * รันงานหนึ่งครั้ง (-p) คืน { status, response, error, conversationId, sawInit, exitCode, timedOut }
 * children: Set ที่ใช้ติดตาม process เพื่อปิดตอน close
 */
export function runAgy(cfg, { prompt, conversation, onEvent, timeoutMs, children }) {
  return new Promise((resolve) => {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--dangerously-skip-permissions'];
    if (conversation) args.push('--conversation', conversation);
    let child;
    try { child = spawnAgy(cfg, args, { cwd: cfg.workspaceDir }); } catch (e) {
      return resolve({ status: 'ERROR', response: '', error: e.message, sawInit: false, exitCode: -1 });
    }
    children?.add(child);
    const out = { status: null, response: '', error: '', conversationId: null, sawInit: false, exitCode: null, timedOut: false };
    let stderr = '';
    const timer = setTimeout(() => { out.timedOut = true; killTree(child); }, timeoutMs);
    child.stdout.on('data', lineParser((e) => {
      if (e.event === 'init') { out.sawInit = true; out.conversationId = e.conversationId ?? out.conversationId; }
      if (e.event === 'result') { out.status = e.status; out.response = e.response; out.error = e.error; out.conversationId = e.conversationId ?? out.conversationId; }
      onEvent?.(e);
    }));
    child.stderr.on('data', (d) => { stderr = (stderr + d.toString('utf8')).slice(-2000); });
    child.on('error', (e) => { out.error = e.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      children?.delete(child);
      out.exitCode = code;
      if (!out.status) { out.status = 'ERROR'; out.error = out.error || stderr || 'agy จบการทำงานโดยไม่ส่งผลลัพธ์'; }
      else if (out.status !== 'SUCCESS' && !out.error) out.error = stderr;
      resolve(out);
    });
  });
}
