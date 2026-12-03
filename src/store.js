// SQLite store (DESIGN §5) ใช้ node:sqlite
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, ts INTEGER NOT NULL, sender_id TEXT, sender_name TEXT,
  kind TEXT NOT NULL, text TEXT, file_path TEXT, quoted_id TEXT, is_bot INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT, status TEXT NOT NULL,
  webhook_received_at INTEGER, ack_sent_at INTEGER, ack_channel TEXT,
  created_at INTEGER, started_at INTEGER, finished_at INTEGER,
  conversation_id TEXT, error TEXT, artifact_token TEXT, push_count INTEGER NOT NULL DEFAULT 0, request TEXT
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, reply_token TEXT, to_id TEXT, text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL,
  first_at INTEGER NOT NULL, job_id INTEGER, record INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS artifacts (token TEXT PRIMARY KEY, job_id INTEGER, title TEXT, created_at INTEGER);
`;

export function openStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;');
  db.exec(SCHEMA);
  let closed = false;
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);

  return {
    run, all, get,
    get closed() { return closed; },
    close() { if (!closed) { closed = true; try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ } db.close(); } },

    /** คืน true ถ้าเพิ่มใหม่ false ถ้า id ซ้ำ */
    addMessage(m) {
      const r = run(
        'INSERT OR IGNORE INTO messages(id,ts,sender_id,sender_name,kind,text,file_path,quoted_id,is_bot) VALUES (?,?,?,?,?,?,?,?,?)',
        m.id, m.ts, m.senderId ?? null, m.senderName ?? null, m.kind, m.text ?? '', m.filePath ?? null, m.quotedId ?? null, m.isBot ? 1 : 0);
      return Number(r.changes) > 0;
    },
    getMessage: (id) => get('SELECT * FROM messages WHERE id=?', id),
    isBotMessage: (id) => !!get('SELECT 1 x FROM messages WHERE id=? AND is_bot=1', id),
    /** ลบแล้วคืนแถวที่ถูกลบ (หรือ null) */
    deleteMessage(id) {
      const row = get('SELECT * FROM messages WHERE id=?', id) ?? null;
      if (row) run('DELETE FROM messages WHERE id=?', id);
      return row;
    },
    setMessageFile: (id, p) => run('UPDATE messages SET file_path=? WHERE id=?', p, id),
    setSenderName: (senderId, name) => run('UPDATE messages SET sender_name=? WHERE sender_id=? AND sender_name IS NULL', name, senderId),
    listMessages({ fromTs = -Infinity, toTs = Infinity, limit } = {}) {
      const lo = Number.isFinite(fromTs) ? fromTs : -1e18;
      const hi = Number.isFinite(toTs) ? toTs : 1e18;
      if (limit) {
        return all('SELECT * FROM (SELECT rowid r,* FROM messages WHERE ts>=? AND ts<? ORDER BY ts DESC, rowid DESC LIMIT ?) ORDER BY ts, r', lo, hi, limit);
      }
      return all('SELECT * FROM messages WHERE ts>=? AND ts<? ORDER BY ts, rowid', lo, hi);
    },

    getState(key) { return get('SELECT value FROM state WHERE key=?', key)?.value ?? null; },
    setState(key, value) { run('INSERT INTO state(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value); },
    addConversationId(id) {
      const list = JSON.parse(this.getState('conversation_ids') ?? '[]');
      if (!list.includes(id)) { list.push(id); this.setState('conversation_ids', JSON.stringify(list)); }
    },

    createJob(j) {
      const r = run('INSERT INTO jobs(message_id,status,webhook_received_at,created_at,request) VALUES (?,?,?,?,?)',
        j.messageId, 'queued', j.receivedAt, Date.now(), JSON.stringify(j.request));
      return Number(r.lastInsertRowid);
    },
    updateJob(id, patch) {
      const keys = Object.keys(patch);
      if (!keys.length) return;
      run(`UPDATE jobs SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => patch[k]), id);
    },
    getJob: (id) => get('SELECT * FROM jobs WHERE id=?', id),
  };
}
