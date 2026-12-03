// ตัวช่วยประกอบ server จริง + LINE ปลอม + agy ปลอม สำหรับ integration test
// อ่านเฉพาะจากภายนอก (HTTP, SQLite, log ของ stub) ไม่พึ่งโครงภายในของ src นอกจาก startApp()
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { joined } from '../tools/fake-client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(here, '..', '..');
export const STUB_PATH = path.join(ROOT, 'test', 'stubs', 'agy-stub.js');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(pred, { timeout = 8000, step = 50, what = 'เงื่อนไข' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await pred();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`หมดเวลารอ ${what} (${timeout} ms)`);
    await sleep(step);
  }
}

/**
 * ประกอบ server จริง + agy (ปลอมหรือจริง) พร้อมตัวช่วยทำตัวเป็นสมาชิกเว็บแชท
 * @param {object} o  agy: 'stub'|'real', env, control (ไฟล์ควบคุม stub), liveDir, agyHome
 */
export async function startHarness(o = {}) {
  const liveDir = o.liveDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'pisom-live-'));
  const agyHome = o.agyHome ?? fs.mkdtempSync(path.join(os.tmpdir(), 'pisom-agyhome-'));
  const stubLog = path.join(liveDir, '..', path.basename(liveDir) + '.stub.log');
  const stubControl = path.join(liveDir, '..', path.basename(liveDir) + '.stub.json');
  if (!fs.existsSync(stubControl) || o.control) {
    fs.writeFileSync(stubControl, JSON.stringify(o.control ?? { default: { mode: 'ok' } }));
  }
  const env = {
    ...process.env,
    PORT: o.agy === 'real' && process.env.PORT ? process.env.PORT : '0',
    LIVE_DIR: liveDir,
    AGY_HOME: agyHome,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || 'https://pisom-test.example.test',
    JOB_TIMEOUT_MS: '600000',
    PROGRESS_FIRST_MS: '30000',
    PROGRESS_GAP_MS: '60000',
    CLASSIFIER_TIMEOUT_MS: '20000',
    MAX_CONCURRENT: '3',
    QUEUE_WAIT_MAX: '5',
    ...(o.agy === 'real' ? {} : {
      AGY_BIN: process.execPath,
      AGY_ARGS: JSON.stringify([STUB_PATH]),
      STUB_CONTROL: stubControl,
      STUB_LOG: stubLog,
    }),
    ...(o.env ?? {}),
  };
  const mod = await import(pathToFileURL(path.join(ROOT, 'src', 'index.js')).href);
  const app = await mod.startApp({ env });
  const baseUrl = `http://127.0.0.1:${app.port}`;
  const clients = new Map();

  const h = {
    app, liveDir, agyHome, baseUrl, stubLog, stubControl, env, clients,
    /** client ที่ join แล้ว (เก็บตามชื่อ ใช้ซ้ำได้) */
    async as(name = 'แอน') {
      if (!clients.has(name)) clients.set(name, await joined(baseUrl, name));
      return clients.get(name);
    },
    /** ส่งข้อความตัวอักษรในนามสมาชิก (ค่าเริ่มต้น "แอน") คืน { id, seq, client } */
    async text(text, { name, userId, ...rest } = {}) {
      const c = await h.as(name ?? (userId ? 'u-' + userId : 'แอน'));
      const r = await c.send({ text, ...rest });
      if (r.error) throw new Error('ส่งไม่สำเร็จ: ' + JSON.stringify(r.error));
      return { id: r.ack.id, seq: r.ack.seq, client: c, t0: Date.now() };
    },
    /** อัปโหลดรูปทดสอบในนามสมาชิก คืน { id } */
    async image({ name = 'แอน' } = {}) {
      const c = await h.as(name);
      const r = await c.upload();
      if (r.status !== 200) throw new Error('อัปโหลดไม่สำเร็จ ' + r.status);
      return { id: r.body.id, seq: r.body.seq, client: c };
    },
    async unsend(id, { name = 'แอน' } = {}) { const c = await h.as(name); c.unsend(id); },
    /** ตั้งพฤติกรรม agy ปลอม */
    setControl(c) { fs.writeFileSync(stubControl, JSON.stringify(c)); },
    stubEvents() {
      if (!fs.existsSync(stubLog)) return [];
      return fs.readFileSync(stubLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    },
    jobStarts() { return h.stubEvents().filter((e) => e.event === 'start'); },
    /** จำนวน agy ที่ทำงานพร้อมกันสูงสุดจาก log ของ stub */
    maxConcurrent() {
      let n = 0, max = 0;
      for (const e of h.stubEvents().filter((x) => x.event === 'start' || x.event === 'end')) { n += e.event === 'start' ? 1 : -1; max = Math.max(max, n); }
      return max;
    },
    /** อ่าน SQLite ตรงๆ ตามตารางใน DESIGN §6 */
    db() { return new DatabaseSync(path.join(liveDir, 'store.sqlite'), { readOnly: true }); },
    query(sql, ...p) { const d = h.db(); try { return d.prepare(sql).all(...p); } finally { d.close(); } },
    messages() { return h.query('select * from messages order by seq'); },
    jobs() { return h.query('select * from jobs order by rowid'); },
    /** ข้อความที่พี่ส้มส่ง (ตามลำดับ) ในรูปเดียวกับที่ test เดิมเรียก: { id, text, t } */
    line: {
      get sent() { return h.query('select id, text, ts as t, reply_to from messages where is_bot=1 and unsent=0 order by seq'); },
      texts() { return h.line.sent.map((s) => s.text); },
    },
    waitSent: (n, opt = {}) => waitFor(() => h.line.sent.length >= n && h.line.sent, { what: `ข้อความที่พี่ส้มส่ง >= ${n}`, ...opt }),
    waitJobDone: (opt = {}) => waitFor(() => h.jobs().some((j) => j.status === 'done' || j.status === 'failed') && h.jobs(), { what: 'งานจบ', timeout: 15000, ...opt }),
    async close() { for (const c of clients.values()) await c.close(); await app.close?.(); },
    async closeKeepData() { for (const c of clients.values()) await c.close(); await app.close?.(); },
  };
  return h;
}

export function cleanup(h) {
  return h.close().then(() => {
    try { fs.rmSync(h.liveDir, { recursive: true, force: true }); } catch { /* ignore */ }
    try { fs.rmSync(h.agyHome, { recursive: true, force: true }); } catch { /* ignore */ }
    for (const f of [h.stubLog, h.stubControl]) try { fs.rmSync(f, { force: true }); } catch { /* ignore */ }
  });
}

/** รันเทสต์ด้วย harness แล้วล้างให้เสมอ (ล้มก็ล้าง) */
export async function withHarness(opts, fn) {
  if (typeof opts === 'function') { fn = opts; opts = {}; }
  let h;
  try {
    h = await startHarness(opts);
    return await fn(h);
  } finally {
    if (h) await cleanup(h);
  }
}

/** วันที่ปัจจุบันตามเขตเวลา Asia/Bangkok รูป YYYY-MM-DD */
export function todayBangkok(d = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(d);
}

/** รอข้อความที่พี่ส้มส่งที่ตรงรูปแบบ แล้วคืนข้อความนั้น */
export function waitText(h, re, opt = {}) {
  return waitFor(() => h.line.sent.find((s) => re.test(s.text)), { what: `ข้อความที่ตรง ${re}`, ...opt });
}

/** สร้างที่เก็บของ agy ปลอมตาม schema จริงที่ตรวจไว้ (conversation_summaries.db) พร้อมแถวของ conversation id ที่กำหนด */
export function makeAgyHome(agyHome, ids) {
  fs.mkdirSync(path.join(agyHome, 'conversations'), { recursive: true });
  fs.mkdirSync(path.join(agyHome, 'brain'), { recursive: true });
  const db = new DatabaseSync(path.join(agyHome, 'conversation_summaries.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS conversation_summaries (conversation_id text PRIMARY KEY, title text NOT NULL DEFAULT '', last_modified_time datetime NOT NULL DEFAULT '', workspace_uris text NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS conversation_parents (conversation_id TEXT PRIMARY KEY, parent_id TEXT NOT NULL) WITHOUT ROWID;
    CREATE VIRTUAL TABLE IF NOT EXISTS conversations_fts USING fts5(conversation_id UNINDEXED, chunk_index UNINDEXED, title, user_body, agent_body);`);
  for (const id of ids) {
    fs.writeFileSync(path.join(agyHome, 'conversations', id + '.db'), 'x');
    fs.mkdirSync(path.join(agyHome, 'brain', id), { recursive: true });
    fs.writeFileSync(path.join(agyHome, 'brain', id, 'note.txt'), 'x');
    db.prepare('insert or replace into conversation_summaries(conversation_id,title) values (?,?)').run(id, 't');
    db.prepare('insert into conversations_fts(conversation_id,chunk_index,title,user_body,agent_body) values (?,?,?,?,?)').run(id, 0, 't', 'u', 'a');
  }
  db.close();
}

export function agyHomeState(agyHome) {
  const out = { files: [], rows: { summaries: [], fts: [] } };
  const conv = path.join(agyHome, 'conversations');
  if (fs.existsSync(conv)) out.files.push(...fs.readdirSync(conv).map((f) => 'conversations/' + f));
  const brain = path.join(agyHome, 'brain');
  if (fs.existsSync(brain)) out.files.push(...fs.readdirSync(brain).map((f) => 'brain/' + f));
  const db = new DatabaseSync(path.join(agyHome, 'conversation_summaries.db'), { readOnly: true });
  out.rows.summaries = db.prepare('select conversation_id id from conversation_summaries').all().map((r) => r.id);
  out.rows.fts = db.prepare('select conversation_id id from conversations_fts').all().map((r) => r.id);
  db.close();
  return out;
}
