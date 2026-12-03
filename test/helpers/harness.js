// ตัวช่วยประกอบ server จริง + LINE ปลอม + agy ปลอม สำหรับ integration test
// อ่านเฉพาะจากภายนอก (HTTP, SQLite, log ของ stub) ไม่พึ่งโครงภายในของ src นอกจาก startApp()
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  startFakeLine, postWebhook, textEvent, imageEvent, otherMessageEvent, unsendEvent, joinEvent,
  provideImage, TEST_SECRET, TEST_TOKEN, GROUP_ID,
} from '../tools/fake-line.js';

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
 * @param {object} o
 * @param {'stub'|'real'} o.agy       stub = agy ปลอม, real = agy จริง (test:live)
 * @param {object} o.env              ตัวแปร config เพิ่ม/ทับ
 * @param {object} o.control          ค่าเริ่มต้นของไฟล์ควบคุม stub
 * @param {string} o.liveDir          ใช้โฟลเดอร์เดิม (จำลองรีสตาร์ท)
 * @param {boolean} o.noGroup         ไม่ตั้ง TARGET_GROUP_ID (AC-FR-06.3/06.4)
 */
export async function startHarness(o = {}) {
  const line = o.line ?? (await startFakeLine(o.fakeLine));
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
    LINE_CHANNEL_SECRET: TEST_SECRET,
    LINE_CHANNEL_ACCESS_TOKEN: TEST_TOKEN,
    LINE_API_BASE: line.url,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || 'https://pisom-test.example.test',
    JOB_TIMEOUT_MS: '600000',
    PROGRESS_FIRST_MS: '30000',
    PROGRESS_GAP_MS: '60000',
    OUTBOX_RETRY_MS: '15000',
    OUTBOX_MAX_MS: '600000',
    CLASSIFIER_TIMEOUT_MS: '20000',
    ...(o.agy === 'real' ? {} : {
      AGY_BIN: process.execPath,
      AGY_ARGS: JSON.stringify([STUB_PATH]),
      STUB_CONTROL: stubControl,
      STUB_LOG: stubLog,
    }),
    ...(o.noGroup ? {} : { TARGET_GROUP_ID: GROUP_ID }),
    ...(o.env ?? {}),
  };
  if (o.noGroup) delete env.TARGET_GROUP_ID;

  let app;
  try {
    const mod = await import(pathToFileURL(path.join(ROOT, 'src', 'index.js')).href);
    app = await mod.startApp({ env });
  } catch (err) {
    // ล้มตอนเริ่ม (เช่น src ยังไม่มี) ต้องปิด LINE ปลอมที่เปิดไว้ ไม่งั้น process ค้าง
    if (!o.line) await line.close();
    throw err;
  }
  const baseUrl = `http://127.0.0.1:${app.port}`;

  const h = {
    app, line, liveDir, agyHome, baseUrl, stubLog, stubControl, env,
    ids: [],
    /** ส่ง event เดียวหรือหลาย event เข้า server (เซ็นแล้ว) */
    send: (events, opt = {}) => postWebhook(baseUrl, Array.isArray(events) ? events : [events], { line, ...opt }),
    text: (text, opt = {}) => { const e = textEvent(text, opt); return h.send(e).then((r) => ({ ...r, event: e, id: e.message.id })); },
    image: async (opt = {}) => { const e = imageEvent(opt); provideImage(line, e.message.id); const r = await h.send(e); return { ...r, event: e, id: e.message.id }; },
    imageNoContent: async (opt = {}) => { const e = imageEvent(opt); const r = await h.send(e); return { ...r, event: e, id: e.message.id }; },
    other: (type, opt = {}) => { const e = otherMessageEvent(type, opt); return h.send(e).then((r) => ({ ...r, event: e, id: e.message.id })); },
    unsend: (messageId, opt = {}) => h.send(unsendEvent(messageId, opt)),
    join: (opt = {}) => { const e = joinEvent(opt); return h.send(e).then((r) => ({ ...r, event: e })); },
    /** ตั้งพฤติกรรม agy ปลอม */
    setControl(c) { fs.writeFileSync(stubControl, JSON.stringify(c)); },
    /** log ของ stub ทุกบรรทัด */
    stubEvents() {
      if (!fs.existsSync(stubLog)) return [];
      return fs.readFileSync(stubLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    },
    jobStarts() { return h.stubEvents().filter((e) => e.event === 'start'); },
    /** อ่าน SQLite ตรงๆ ตามตารางใน DESIGN §5 */
    db() { return new DatabaseSync(path.join(liveDir, 'store.sqlite'), { readOnly: true }); },
    query(sql, ...p) { const d = h.db(); try { return d.prepare(sql).all(...p); } finally { d.close(); } },
    messages() { return h.query('select * from messages order by ts, rowid'); },
    jobs() { return h.query('select * from jobs order by rowid'); },
    sentTexts: () => line.texts(),
    /** รอจนมีข้อความที่บอทส่งอย่างน้อย n ข้อความ */
    waitSent: (n, opt = {}) => waitFor(() => line.sent.length >= n && line.sent, { what: `ข้อความที่บอทส่ง >= ${n}`, ...opt }),
    waitJobDone: (opt = {}) => waitFor(() => h.jobs().some((j) => j.status === 'done' || j.status === 'failed') && h.jobs(), { what: 'งานจบ', timeout: 15000, ...opt }),
    async close() { await app.close?.(); await line.close(); },
    async closeKeepData() { await app.close?.(); },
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

export { textEvent, imageEvent, GROUP_ID, TEST_SECRET, TEST_TOKEN };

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

/** รอข้อความที่บอทส่งที่ตรงรูปแบบ แล้วคืนข้อความนั้น */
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
