// SQLite store (DESIGN §6) ใช้ node:sqlite
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, cmid TEXT, ts INTEGER NOT NULL,
  sender_id TEXT, sender_name TEXT, kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', sticker_id TEXT,
  file_path TEXT, reply_to TEXT, mentions TEXT, is_bot INTEGER NOT NULL DEFAULT 0, unsent INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_cmid ON messages(sender_id, cmid) WHERE cmid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts);
CREATE TABLE IF NOT EXISTS members (
  client_id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, joined_at INTEGER NOT NULL, read_upto INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT, member TEXT, status TEXT NOT NULL,
  received_at INTEGER, ack_at INTEGER, slot INTEGER, created_at INTEGER, started_at INTEGER, finished_at INTEGER,
  conversation_id TEXT, error TEXT, artifact_token TEXT, request TEXT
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

    /** คืน { seq } ถ้าเพิ่มใหม่ หรือ null ถ้า id/cmid ของผู้ส่งซ้ำ */
    addMessage(m) {
      try {
        const r = run(
          'INSERT INTO messages(id,cmid,ts,sender_id,sender_name,kind,text,sticker_id,file_path,reply_to,mentions,is_bot) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
          m.id, m.cmid ?? null, m.ts ?? Date.now(), m.senderId ?? null, m.senderName ?? null, m.kind, m.text ?? '', m.stickerId ?? null,
          m.filePath ?? null, m.replyTo ?? null, m.mentions ? JSON.stringify(m.mentions) : null, m.isBot ? 1 : 0);
        return { seq: Number(r.lastInsertRowid) };
      } catch (e) {
        if (/UNIQUE/i.test(e.message)) return null;
        throw e;
      }
    },
    getMessage: (id) => get('SELECT * FROM messages WHERE id=?', id),
    findByCmid: (senderId, cmid) => get('SELECT * FROM messages WHERE sender_id=? AND cmid=?', senderId, cmid),
    isBotMessage: (id) => !!get('SELECT 1 x FROM messages WHERE id=? AND is_bot=1', id),
    /** ยกเลิกข้อความ: ล้างเนื้อหา ตั้ง unsent=1 คืน { filePath } หรือ null ถ้าไม่มี/ยกเลิกไปแล้ว */
    unsendMessage(id) {
      const row = get('SELECT * FROM messages WHERE id=? AND unsent=0', id);
      if (!row) return null;
      run("UPDATE messages SET unsent=1, text='', sticker_id=NULL, file_path=NULL, mentions=NULL WHERE id=?", id);
      return { filePath: row.file_path };
    },
    /** เรียงตาม seq; sinceSeq = เอาเฉพาะที่ใหม่กว่า; fromTs/toTs/limit ใช้ตอนทำบริบท */
    listMessages({ sinceSeq = 0, fromTs = -Infinity, toTs = Infinity, limit } = {}) {
      const lo = Number.isFinite(fromTs) ? fromTs : -1e18;
      const hi = Number.isFinite(toTs) ? toTs : 1e18;
      if (limit) {
        return all('SELECT * FROM (SELECT * FROM messages WHERE seq>? AND ts>=? AND ts<? ORDER BY seq DESC LIMIT ?) ORDER BY seq', sinceSeq, lo, hi, limit);
      }
      return all('SELECT * FROM messages WHERE seq>? AND ts>=? AND ts<? ORDER BY seq', sinceSeq, lo, hi);
    },
    maxSeq: () => get('SELECT COALESCE(MAX(seq),0) m FROM messages').m,

    addMember({ clientId, name }) { run('INSERT INTO members(client_id,name,joined_at) VALUES (?,?,?)', clientId, name, Date.now()); },
    getMember: (clientId) => get('SELECT * FROM members WHERE client_id=?', clientId),
    listMembers: () => all('SELECT * FROM members ORDER BY joined_at, rowid'),
    /** เพิ่มได้อย่างเดียว คืน true ถ้าเปลี่ยนค่า */
    setRead(clientId, seq) { return Number(run('UPDATE members SET read_upto=? WHERE client_id=? AND read_upto<?', seq, clientId, seq).changes) > 0; },

    getState(key) { return get('SELECT value FROM state WHERE key=?', key)?.value ?? null; },
    setState(key, value) { run('INSERT INTO state(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value); },
    addConversationId(id) {
      const list = JSON.parse(this.getState('conversation_ids') ?? '[]');
      if (!list.includes(id)) { list.push(id); this.setState('conversation_ids', JSON.stringify(list)); }
    },

    createJob(j) {
      const r = run('INSERT INTO jobs(message_id,member,status,received_at,created_at,request) VALUES (?,?,?,?,?,?)',
        j.messageId, j.member ?? null, 'queued', j.receivedAt, Date.now(), JSON.stringify(j.request));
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
