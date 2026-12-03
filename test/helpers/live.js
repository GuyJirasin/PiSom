// ตัวช่วยสำหรับ test:live (agy จริง + fake-client) ตรวจเฉพาะสิ่งที่เช็กได้แน่นอน
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHarness, waitFor, sleep } from './harness.js';
import { ACK_PHRASES } from '../../src/messages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const fixture = (n) => JSON.parse(fs.readFileSync(path.join(here, '..', 'fixtures', n), 'utf8'));
export const ROUNDS = Number(process.env.LIVE_ROUNDS || 3);
export const URL_RE = /https?:\/\/[^\s)>\]]+[^\s)>\].,;]/g;

/** เริ่ม harness ที่ใช้ agy จริง ถ้า needPublic ต้องมี PUBLIC_BASE_URL (เช่น tunnel) และ PORT ที่ tunnel ชี้มา */
export async function startLive({ needPublic = false, env = {} } = {}) {
  if (needPublic && !process.env.PUBLIC_BASE_URL) {
    throw new Error('ตั้ง PUBLIC_BASE_URL (ทางเข้าสาธารณะ เช่น tunnel) และ PORT ที่ tunnel ชี้มาก่อนรัน test:live ฉากที่ต้องเปิดลิงก์จากภายนอก');
  }
  return startHarness({ agy: 'real', env });
}

/** ส่งคำสั่งแล้วรอจนงานจบ คืนข้อความที่บอทส่งหลังข้อความแรก (ack) */
export async function ask(h, text, opt = {}) {
  const before = h.line.sent.length;
  const jobsBefore = h.jobs().length;
  await h.text(text, opt);
  await waitFor(() => h.jobs().length > jobsBefore && h.jobs().at(-1).status !== 'queued' && h.jobs().at(-1).status !== 'running' && h.jobs(),
    { timeout: 11 * 60_000, step: 500, what: 'งานจริงจบ' });
  await sleep(1500); // ให้ outbox ส่งข้อความท้ายสุดให้เสร็จ
  return h.line.sent.slice(before).map((s) => s.text).filter((t) => !ACK_PHRASES.includes(t)); // ตัดตอบรับอัตโนมัติออก
}

export async function sendScript(h, messages) {
  const t0 = Date.now() - messages.length * 1000;
  for (const [i, m] of messages.entries()) await h.text(m.text, { userId: m.user, ts: t0 + i * 1000 });
}
