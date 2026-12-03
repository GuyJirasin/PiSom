// ให้บริการผลงานที่ /s/<token>/... (DESIGN §8) เฉพาะ GET กัน .. ออกนอกโฟลเดอร์ ไม่แสดงรายการไฟล์
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const newToken = () => crypto.randomBytes(24).toString('base64url');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

export function createWeb(cfg) {
  const publicDir = path.join(cfg.workspaceDir, 'public');
  const notFound = (res) => { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('ไม่พบหน้านี้'); };

  /** คืน true ถ้าจัดการคำขอแล้ว */
  return function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const m = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)(\/.*)?$/);
    if (!m) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return true; }
    const [, token, rest = '/'] = m;
    if (!rest || rest === '') { res.writeHead(301, { location: `/s/${token}/` }); res.end(); return true; }
    const base = path.join(publicDir, token);
    let rel;
    try { rel = decodeURIComponent(rest); } catch { notFound(res); return true; }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(base, '.' + rel);
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { notFound(res); return true; }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
    return true;
  };
}
