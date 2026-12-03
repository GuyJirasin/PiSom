// รัน cloudflared quick tunnel + server พร้อมกัน แล้วใส่ URL เป็น PUBLIC_BASE_URL ให้เอง
// ใช้: npm run demo   (ต้องมี cloudflared: winget install Cloudflare.cloudflared)
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const port = process.env.PORT || '8787';
const candidates = ['C:/Program Files (x86)/cloudflared/cloudflared.exe', 'C:/Program Files/cloudflared/cloudflared.exe'];
const bin = candidates.find((c) => fs.existsSync(c)) ?? 'cloudflared';

const tunnel = spawn(bin, ['tunnel', '--protocol', process.env.TUNNEL_PROTOCOL || 'http2', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'ignore', 'pipe'] });
let server = null, buf = '';
const stop = () => { try { tunnel.kill(); } catch { /* ignore */ } try { server?.kill(); } catch { /* ignore */ } process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
tunnel.on('error', (e) => { console.error('เปิด cloudflared ไม่ได้:', e.message, '\nติดตั้งด้วย: winget install Cloudflare.cloudflared'); process.exit(1); });
tunnel.on('exit', (code) => {
  console.error(`tunnel หยุดทำงาน (exit ${code}) ข้อความล่าสุดจาก cloudflared:`);
  console.error(buf.split(/\r?\n/).slice(-12).join('\n'));
  stop();
});
const timer = setTimeout(() => { console.error('รอ URL จาก tunnel เกิน 40 วินาที'); stop(); }, 40000);

tunnel.stderr.on('data', (d) => {
  buf += d.toString();
  if (server) return;
  const m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!m) return;
  clearTimeout(timer);
  console.log('URL สาธารณะ:', m[0]);
  server = spawn(process.execPath, ['src/index.js'], { stdio: 'inherit', env: { ...process.env, PORT: port, PUBLIC_BASE_URL: m[0] } });
  server.on('exit', stop);
});
