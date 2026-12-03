// FR-04, FR-22, FR-24: ประกอบ prompt และไฟล์แชทรายวัน
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SYSTEM = () => fs.readFileSync(path.join(here, '..', 'prompts', 'system.md'), 'utf8').trim();

const fmt = (ts, opts) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', ...opts }).format(new Date(ts));
export const bangkokDay = (ts = Date.now()) => fmt(ts, { year: 'numeric', month: '2-digit', day: '2-digit' });
export const bangkokTime = (ts) => fmt(ts, { hour: '2-digit', minute: '2-digit', hour12: false });
export const dayRange = (day) => {
  const from = Date.parse(`${day}T00:00:00+07:00`);
  return { from, to: from + 86_400_000 };
};

const PLACEHOLDER = { sticker: '[สติกเกอร์]', file: '[ไฟล์]', audio: '[เสียง]', video: '[วิดีโอ]' };

function who(m) {
  if (m.is_bot) return 'พี่ส้ม';
  return m.sender_name || `สมาชิก${String(m.sender_id ?? '').slice(-4)}`;
}

function body(m) {
  if (m.kind === 'image') return m.file_path ? `[รูปภาพ: ${m.file_path}]` : '[รูปภาพ (โหลดไม่ได้)]';
  if (PLACEHOLDER[m.kind]) return PLACEHOLDER[m.kind];
  return (m.text ?? '').replace(/\r?\n/g, ' ⏎ ');
}

export const messageLine = (m) => `[${bangkokTime(m.ts)}] ${who(m)}: ${body(m)}`;

export function renderChatDay(messages) {
  return messages.map(messageLine).join('\n') + (messages.length ? '\n' : '');
}

export function buildPrompt({ now = Date.now(), tokenDir, chatFile, newMessages = [], artifacts = [], request }) {
  const day = bangkokDay(now);
  const stamp = `${day} ${fmt(now, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}`;
  const parts = [SYSTEM()];

  parts.push([
    '## สภาพแวดล้อมของงานนี้',
    `- เวลาปัจจุบัน: ${stamp} (Asia/Bangkok) วันนี้คือ ${day}`,
    `- แชทของกลุ่มทั้งวันนี้อยู่ในไฟล์ ${chatFile} (หนึ่งบรรทัดต่อหนึ่งข้อความ เรียงตามเวลา) อ่านไฟล์นี้เมื่อต้องการบริบทหรือสรุปแชท รูปที่ส่งในกลุ่มอยู่ในโฟลเดอร์ chat/img/`,
    '- ถ้าผู้ใช้ขอสรุปแชทโดยไม่ระบุช่วง ให้สรุปข้อความของวันนี้ตั้งแต่ 00:00 จนถึงตอนนี้ (เขตเวลา Asia/Bangkok) และบอกช่วงที่สรุปไว้ในคำตอบ (เช่น "วันนี้") ถ้าผู้ใช้ระบุช่วงเอง (เช่น "20 ข้อความล่าสุด") ให้ใช้ช่วงนั้นและบอกช่วงนั้นในคำตอบ',
    '- ถ้าไม่มีข้อความให้สรุป ให้บอกตรงๆ ว่ายังไม่มีข้อความให้สรุป ห้ามแต่งเนื้อหา',
    `- ทำงานเฉพาะในโฟลเดอร์ปัจจุบัน ผลงานของงานนี้ (เว็บ สไลด์ ไฟล์) ให้สร้างในโฟลเดอร์ ${tokenDir}/ เท่านั้น เว็บหรือสไลด์ต้องมีไฟล์ index.html เป็นหน้าแรก`,
  ].join('\n'));

  if (artifacts.length) {
    parts.push('## ผลงานที่เคยสร้างไว้ (ถ้าผู้ใช้สั่งแก้ ให้แก้ของเดิมในโฟลเดอร์ public/<รหัส>/ ของมัน)\n' +
      artifacts.map((a) => `- ${a.title} → ${a.url} (โฟลเดอร์ public/${a.token}/)`).join('\n'));
  }

  if (newMessages.length) {
    parts.push('## ข้อความใหม่ในกลุ่มตั้งแต่งานก่อนหน้า\n' + newMessages.map(messageLine).join('\n'));
  }

  const imgs = (request.imagePaths ?? []).map((p) => `- ${p}`).join('\n');
  parts.push([
    '## คำสั่งที่ต้องทำตอนนี้',
    `${request.senderName ?? 'สมาชิก'}: ${request.text}`,
    imgs ? `รูปที่ส่งในกลุ่มล่าสุด (อ่านไฟล์เหล่านี้ได้ถ้าคำสั่งเกี่ยวกับรูป):\n${imgs}` : '',
  ].filter(Boolean).join('\n'));

  return parts.join('\n\n');
}
