// จุดเริ่มต้น: ประกอบทุกโมดูลและเปิด HTTP server (DESIGN §3, §10.3)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { openStore } from './store.js';
import { createLine } from './line.js';
import { createOutbox } from './outbox.js';
import { createQueue } from './queue.js';
import { createRunner, MSG } from './runner.js';
import { createClassifier } from './classifier.js';
import { createWebhook } from './webhook.js';
import { createWeb } from './web.js';
import { killTree } from './agy.js';

export async function startApp({ env = process.env } = {}) {
  const cfg = loadConfig(env);
  fs.mkdirSync(cfg.logDir, { recursive: true });
  fs.mkdirSync(cfg.workspaceDir, { recursive: true });
  const ctx = { closed: false };
  const store = openStore(cfg.dbFile);
  const secrets = [cfg.channelSecret, cfg.channelToken].filter(Boolean);

  const log = (msg) => {
    if (ctx.closed) return;
    let line = `${new Date().toISOString()} ${msg}`;
    for (const s of secrets) line = line.split(s).join('***');
    try { fs.appendFileSync(path.join(cfg.logDir, 'pisom.log'), line + '\n'); } catch { /* ignore */ }
  };

  const line = createLine(cfg);
  const outbox = createOutbox({ store, line, cfg, log });
  const children = new Set();
  const pendingDownloads = new Set();
  const runner = createRunner({ cfg, store, outbox, log, children, ctx, pendingDownloads });
  const queue = createQueue({ max: cfg.queueMax, runJob: runner.runJob });
  const classifier = createClassifier({ cfg, store, log });
  const webhook = createWebhook({ cfg, store, line, outbox, classifier, queue, log, ctx, pendingDownloads });
  const web = createWeb(cfg);

  // กู้งานค้างจากครั้งก่อน: ตั้งเป็นล้ม ขอโทษ 1 ข้อความ ไม่ทำซ้ำ (FR-19.7)
  const stuck = store.all("SELECT id FROM jobs WHERE status IN ('queued','running')");
  if (stuck.length) {
    for (const j of stuck) store.updateJob(j.id, { status: 'failed', error: 'server restarted', finished_at: Date.now() });
    if (cfg.groupId) outbox.enqueue({ kind: 'push', to: cfg.groupId, text: MSG.restarted });
    log(`กู้งานค้าง ${stuck.length} งาน`);
  }
  outbox.start();

  const server = http.createServer((req, res) => {
    const receivedAt = Date.now();
    if (req.method === 'POST' && req.url.split('?')[0] === '/hook') {
      const chunks = []; let size = 0;
      req.on('data', (c) => { size += c.length; if (size > 2_000_000) req.destroy(); else chunks.push(c); });
      req.on('end', () => {
        let status = 500;
        try { status = webhook.handle(Buffer.concat(chunks).toString('utf8'), req.headers['x-line-signature'], receivedAt).status; }
        catch (e) { log('webhook error: ' + e.message); }
        res.writeHead(status, { 'content-type': 'text/plain' }); res.end(status === 200 ? 'ok' : 'error');
      });
      return;
    }
    if (web(req, res)) return;
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('พี่ส้มยังอยู่นะคะ');
  });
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
      outbox.stop();
      classifier.stop();
      for (const c of children) killTree(c);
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
  console.log(`พี่ส้มพร้อมแล้ว http://127.0.0.1:${app.port}  (webhook: /hook)`);
  if (!app.cfg.groupId) console.log('ยังไม่ได้ตั้ง TARGET_GROUP_ID: จะแสดง groupId ใน live/logs/pisom.log เมื่อมีข้อความเข้า');
  process.on('SIGINT', async () => { await app.close(); process.exit(0); });
}
