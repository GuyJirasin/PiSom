// ทำความสะอาดคำตอบก่อนส่งเข้า LINE (DESIGN §7)
import os from 'node:os';

const WIN_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s*)\]>"'`]*/g;
const FILE_URL = /file:\/\/\S*/gi;

function userNames() {
  const names = new Set();
  try { names.add(os.userInfo().username); } catch { /* ignore */ }
  if (process.env.USERNAME) names.add(process.env.USERNAME);
  return [...names].filter((n) => n && n.length >= 3);
}

export function stripMarkdown(text) {
  return text
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1: $2')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/`+/g, '')
    .replace(/^#{1,6}\s+/gm, '');
}

export function stripLocalPaths(text) {
  let t = text.replace(FILE_URL, '').replace(WIN_PATH, '');
  for (const n of userNames()) t = t.split(n).join('');
  return t;
}

export function sanitize(text) {
  return stripLocalPaths(stripMarkdown(String(text ?? '')))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** ตรวจความยาว: เกิน → ขอให้ย่อ 1 ครั้ง → ถ้ายังเกินให้ตัด */
export async function finalize(text, { shorten, maxLen = 1000 } = {}) {
  let t = sanitize(text);
  let shortened = false;
  let truncated = false;
  if (t.length > maxLen) {
    if (shorten) { t = sanitize(await shorten()); shortened = true; }
    if (t.length > maxLen) {
      const note = '\n(ตัดข้อความแล้ว)';
      t = t.slice(0, maxLen - note.length).trimEnd() + note;
      truncated = true;
    }
  }
  return { text: t, shortened, truncated };
}

/** ข้อความสาเหตุที่ปลอดภัยพอจะส่งเข้ากลุ่ม: ไม่มี stack พาธ หรือ secret */
export function describeError(raw, { secrets = [] } = {}) {
  let t = String(raw ?? '').split(/\r?\n/).filter((l) => !/^\s+at\s/.test(l)).join(' ');
  for (const s of secrets) if (s) t = t.split(s).join('');
  t = stripLocalPaths(t)
    .replace(/(token|secret|authorization|bearer|key)\s*[=:]\s*\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > 150) t = t.slice(0, 150) + '…';
  return t || 'ไม่ทราบสาเหตุ';
}
