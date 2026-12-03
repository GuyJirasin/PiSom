// จุดเริ่มต้น: ประกอบทุกโมดูลและเปิด HTTP + WebSocket server (DESIGN §2, §12.2)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { openStore } from './store.js';
import { createQueue } from './queue.js';
import { createSlots } from './slots.js';
import { createRunner } from './runner.js';
import { MSG } from './messages.js';
import { createClassifier } from './classifier.js';
import { createHub } from './hub.js';
import { createHttp } from './http.js';
import { createWeb } from './web.js';
import { killTree, SECRET_RE } from './agy.js';

export async function startApp({ env = process.env } = {}) {
  const cfg = loadConfig(env);
  fs.mkdirSync(cfg.logDir, { recursive: true });
  fs.mkdirSync(cfg.workspaceDir, { recursive: true });
  const ctx = { closed: false };
  const store = openStore(cfg.dbFile);
  const secrets = Object.entries(env).filter(([k, v]) => SECRET_RE.test(k) && typeof v === 'string' && v.length >= 8).map(([, v]) => v);

  // log ไม่เก็บเนื้อหาแชท และซ่อน secret (NFR-03.2)
  const log = (msg) => {
    if (ctx.closed) return;
    let line = `${new Date().toISOString()} ${msg}`;
    for (const s of secrets) line = line.split(s).join('***');
    try { fs.appendFileSync(path.join(cfg.logDir, 'pisom.log'), line + '\n'); } catch { /* ignore */ }
  };

  const children = new Set();
  const slots = createSlots(cfg.maxConcurrent);
  const hubRef = {};
  const say = (text, opt) => hubRef.hub.botSay(text, opt);
  const runner = createRunner({ cfg, store, say, log, children, ctx, slots, secrets });
  const queue = createQueue({ maxRun: cfg.maxConcurrent, maxWait: cfg.queueWaitMax, runJob: runner.runJob });
  const classifier = createClassifier({ cfg, store, log });
  const hub = createHub({ cfg, store, classifier, queue, log, ctx });
  hubRef.hub = hub;
  const handle = createHttp({ cfg, store, hub, web: createWeb(cfg), log });

  // กู้งานค้างจากครั้งก่อน: ตั้งเป็นล้ม ขอโทษ 1 ข้อความ ไม่ทำซ้ำ (FR-19.7)
  const stuck = store.all("SELECT id FROM jobs WHERE status IN ('queued','running')");
  if (stuck.length) {
    for (const j of stuck) store.updateJob(j.id, { status: 'failed', error: 'server restarted', finished_at: Date.now() });
    hub.botSay(MSG.restarted);
    log(`กู้งานค้าง ${stuck.length} งาน`);
  }

  const server = http.createServer((req, res) => {
    if (handle(req, res)) return;
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('พี่ส้มยังอยู่นะคะ');
  });
  hub.attach(server);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(cfg.port, '127.0.0.1', resolve); });
  const port = server.address().port;
  if (cfg.classifierPrewarm) classifier.warm();
  log(`เริ่มทำงานที่พอร์ต ${port}`);

  return {
    port,
    cfg,
    /** ปิดทุกอย่าง (ไม่แก้สถานะงานที่ค้าง: ให้กู้ตอนเริ่มใหม่ เหมือนเซิร์ฟเวอร์ดับ) */
    async close() {
      if (ctx.closed) return;
      ctx.closed = true;
      classifier.stop();
      for (const c of children) killTree(c);
      hub.closeAll();
      await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
      await new Promise((r) => setTimeout(r, 150)); // รอให้งานเบื้องหลังที่กำลังทำอยู่จบก่อนปิด DB
      store.close();
    },
  };
}

// รันตรงๆ: node src/index.js
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile('.env'); } catch { /* ไม่มี .env */ }
  const app = await startApp();
  console.log(`พี่ส้มพร้อมแล้ว http://127.0.0.1:${app.port}`);
  console.log(`ลิงก์เข้ากลุ่ม: ${app.cfg.publicBaseUrl}/   หน้าแสดง QR: ${app.cfg.publicBaseUrl}/share`);
  process.on('SIGINT', async () => { await app.close(); process.exit(0); });
}
