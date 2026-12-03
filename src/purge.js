// ลบข้อมูลหลังเดโม (FR-09, DEC-12): รันตอน server หยุด
// ลบ live/ ทั้งหมด และเฉพาะ conversation ที่บอทสร้างในที่เก็บของ agy (ไม่แตะของเจ้าของเครื่อง)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from './config.js';

export async function purge({ env = process.env } = {}) {
  const cfg = loadConfig(env);
  const report = { messages: 0, images: 0, artifacts: 0, conversations: 0, text: '' };
  let ids = [];

  if (fs.existsSync(cfg.dbFile)) {
    const db = new DatabaseSync(cfg.dbFile);
    try {
      report.messages = db.prepare('SELECT count(*) c FROM messages').get().c;
      report.images = db.prepare("SELECT count(*) c FROM messages WHERE file_path IS NOT NULL AND kind='image'").get().c;
      report.artifacts = db.prepare('SELECT count(*) c FROM artifacts').get().c;
      ids = JSON.parse(db.prepare("SELECT value FROM state WHERE key='conversation_ids'").get()?.value ?? '[]');
    } finally { db.close(); }
  }

  // 1) conversation ของบอทในที่เก็บของ agy
  const removed = [];
  for (const id of ids) {
    if (!/^[\w-]+$/.test(id)) continue; // กัน id แปลกๆ ไม่ให้ชี้ออกนอกโฟลเดอร์
    for (const f of [`conversations/${id}.db`, `conversations/${id}.db-wal`, `conversations/${id}.db-shm`, `brain/${id}`]) {
      const p = path.join(cfg.agyHome, f);
      if (fs.existsSync(p)) { fs.rmSync(p, { recursive: true, force: true }); removed.push(f); }
    }
  }
  const summaries = path.join(cfg.agyHome, 'conversation_summaries.db');
  if (ids.length && fs.existsSync(summaries)) {
    const db = new DatabaseSync(summaries);
    try {
      for (const id of ids) {
        for (const sql of [
          'DELETE FROM conversation_summaries WHERE conversation_id=?',
          'DELETE FROM conversations_fts WHERE conversation_id=?',
          'DELETE FROM conversation_parents WHERE conversation_id=? OR parent_id=?',
        ]) { try { db.prepare(sql).run(id, ...(sql.includes('parent_id') ? [id] : [])); } catch { /* ไม่มีตารางนี้ */ } }
      }
    } finally { db.close(); }
  }
  report.conversations = ids.length;

  // 2) ข้อความ รูป ผลงาน log ทั้งหมด
  fs.rmSync(cfg.liveDir, { recursive: true, force: true });

  report.text = [
    'ลบข้อมูลเรียบร้อย:',
    `- ข้อความ ${report.messages} ข้อความ (รูป ${report.images} รูป)`,
    `- ผลงาน ${report.artifacts} ชิ้น`,
    `- conversation ของ agent ${report.conversations} รายการ`,
    `- โฟลเดอร์ ${cfg.liveDir}`,
    'หมายเหตุ: ไฟล์ที่ agent สร้างนอก live/workspace ลบอัตโนมัติไม่ได้ (OQ-8) ให้ตรวจเอง และหยุด tunnel ด้วย',
  ].join('\n');
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.loadEnvFile('.env'); } catch { /* ไม่มี .env */ }
  console.log((await purge()).text);
}
