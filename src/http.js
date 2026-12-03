// เส้นทาง HTTP (DESIGN §7.1): หน้าแชท, /share (ลิงก์ + QR), POST /upload, GET /files/<id>
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeQr } from './qr.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const UI = path.join(here, '..', 'ui');
const STATIC = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export function sniffImage(b) {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const json = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

export function createHttp({ cfg, store, hub, web, log }) {
  async function share(res) {
    const link = cfg.publicBaseUrl + '/';
    const svg = await makeQr(link);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>เข้ากลุ่มพี่ส้ม</title>
<style>body{font-family:system-ui,sans-serif;text-align:center;margin:2rem;background:#fff}svg{width:min(70vmin,420px);height:auto}a{font-size:1.4rem;word-break:break-all}</style></head>
<body><h1>สแกนหรือกดลิงก์เพื่อเข้ากลุ่มพี่ส้ม</h1>${svg}<p><a href="${esc(link)}">${esc(link)}</a></p></body></html>`);
  }

  function upload(req, res) {
    const receivedAt = Date.now();
    const member = hub.memberOf(req.headers['x-client-id']);
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= cfg.uploadMaxBytes) chunks.push(c); else if (size > cfg.uploadMaxBytes * 5) req.destroy(); });
    req.on('end', () => {
      if (!member) return json(res, 401, { error: 'not_joined' });
      if (size > cfg.uploadMaxBytes) return json(res, 413, { error: 'too_large' });
      const buf = Buffer.concat(chunks);
      const ext = sniffImage(buf);
      if (!ext) return json(res, 415, { error: 'not_image' });
      const id = crypto.randomUUID();
      const rel = `chat/img/${id}.${ext}`;
      try {
        fs.mkdirSync(path.join(cfg.workspaceDir, 'chat', 'img'), { recursive: true });
        fs.writeFileSync(path.join(cfg.workspaceDir, rel), buf);
      } catch (e) {
        log('upload write failed: ' + e.code);
        return json(res, 500, { error: 'write_failed' });
      }
      const cmid = typeof req.headers['x-cmid'] === 'string' ? req.headers['x-cmid'].slice(0, 80) : null;
      const r = hub.addImage({ member, id, cmid, filePath: rel, receivedAt });
      if (!r) { fs.rmSync(path.join(cfg.workspaceDir, rel), { force: true }); return json(res, 409, { error: 'duplicate' }); }
      if (r.id !== id) fs.rmSync(path.join(cfg.workspaceDir, rel), { force: true }); // ส่งซ้ำ (cmid เดิม)
      json(res, 200, r);
    });
    req.on('error', () => {});
  }

  function file(url, req, res) {
    const member = hub.memberOf(url.searchParams.get('c') ?? req.headers['x-client-id']);
    if (!member) return json(res, 401, { error: 'not_joined' });
    const row = store.getMessage(decodeURIComponent(url.pathname.slice('/files/'.length)));
    const abs = row && row.kind === 'image' && !row.unsent && row.file_path ? path.join(cfg.workspaceDir, row.file_path) : null;
    if (!abs || !fs.existsSync(abs)) return json(res, 404, { error: 'not_found' });
    res.writeHead(200, { 'content-type': IMG_MIME[path.extname(abs).slice(1)] ?? 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' });
    fs.createReadStream(abs).pipe(res);
  }

  return function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/upload') return upload(req, res), true;
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (STATIC[url.pathname]) {
        const f = path.join(UI, STATIC[url.pathname]);
        if (!fs.existsSync(f)) { res.writeHead(404); res.end('ยังไม่มีหน้าเว็บ'); return true; }
        res.writeHead(200, { 'content-type': MIME[path.extname(f)], 'cache-control': 'no-cache' });
        fs.createReadStream(f).pipe(res);
        return true;
      }
      if (url.pathname === '/share') { share(res).catch((e) => { log('share error ' + e.message); res.writeHead(500); res.end(); }); return true; }
      if (url.pathname.startsWith('/files/')) return file(url, req, res), true;
    }
    return web(req, res);
  };
}
