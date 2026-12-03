// client ปลอมของเว็บแชท (DESIGN §12.1): ทำตัวเหมือนหน้าเว็บ — เชื่อม WebSocket /ws, อัปโหลดรูปผ่าน HTTP
// โปรโตคอลตาม DESIGN §7 ชื่อฟิลด์ตายตัว (test เป็นผู้กำหนดสัญญา)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TEST_IMAGE = path.join(here, '..', 'fixtures', 'pic1.png');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class FakeClient {
  constructor(baseUrl, { name, clientId = crypto.randomUUID() } = {}) {
    this.baseUrl = baseUrl; this.name = name; this.clientId = clientId;
    this.events = []; this.ws = null; this.lastSeq = 0;
  }

  /** เปิดการเชื่อมต่อ (ยังไม่ join) */
  async connect() {
    const url = this.baseUrl.replace(/^http/, 'ws') + '/ws';
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      let e; try { e = JSON.parse(d.toString()); } catch { return; }
      e.at = Date.now();
      this.events.push(e);
      if (e.t === 'msg' && e.m?.seq > this.lastSeq) this.lastSeq = e.m.seq;
      if (e.t === 'joined') for (const m of e.messages ?? []) if (m.seq > this.lastSeq) this.lastSeq = m.seq;
    });
    await new Promise((res, rej) => { this.ws.once('open', res); this.ws.once('error', rej); });
    this.closed = new Promise((r) => this.ws.once('close', r));
    return this;
  }

  raw(obj) { this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); }

  /** join แล้วรอ joined หรือ error คืน event นั้น */
  async join({ name = this.name, since } = {}) {
    const from = this.events.length;
    this.raw({ t: 'join', clientId: this.clientId, ...(name !== undefined ? { name } : {}), ...(since !== undefined ? { since } : {}) });
    const e = await this.waitFor((x) => x.t === 'joined' || x.t === 'error', { from, what: 'joined/error' });
    if (e.t === 'joined') { this.name = e.you?.name ?? name; this.joined = e; }
    return e;
  }

  /** ส่งข้อความ คืน { ack } หรือ { error } */
  async send({ text, kind = 'text', stickerId, mentions = [], replyTo, cmid = crypto.randomUUID() } = {}) {
    const from = this.events.length;
    this.raw({ t: 'send', cmid, kind, ...(text !== undefined ? { text } : {}), ...(stickerId ? { stickerId } : {}), mentions, ...(replyTo ? { replyTo } : {}) });
    const e = await this.waitFor((x) => (x.t === 'ack' && x.cmid === cmid) || x.t === 'error', { from, what: 'ack/error' });
    return e.t === 'ack' ? { ack: e, cmid } : { error: e, cmid };
  }

  /** ส่งโดยไม่รอผล (ใช้ตอนทดสอบอัตราเร็ว/ข้อความแปลก) */
  fire(obj) { this.raw(obj); }

  unsend(id) { this.raw({ t: 'unsend', id }); }
  read(upTo) { this.raw({ t: 'read', upTo }); }

  /** อัปโหลดรูป คืน { status, body } */
  async upload(buf = fs.readFileSync(TEST_IMAGE), { mime = 'image/png', cmid = crypto.randomUUID(), clientId = this.clientId } = {}) {
    const r = await fetch(this.baseUrl + '/upload', {
      method: 'POST', headers: { 'content-type': mime, 'x-client-id': clientId, 'x-cmid': cmid }, body: buf,
    });
    let body = null; try { body = await r.json(); } catch { /* ไม่ใช่ JSON */ }
    return { status: r.status, body, cmid };
  }

  /** รอ event ที่ตรงเงื่อนไข (ค้นจาก from เป็นต้นไป) */
  async waitFor(pred, { from = 0, timeout = 8000, what = 'event' } = {}) {
    const t0 = Date.now();
    for (;;) {
      const e = this.events.slice(from).find(pred);
      if (e) return e;
      if (Date.now() - t0 > timeout) throw new Error(`client ${this.name}: หมดเวลารอ ${what}`);
      await sleep(25);
    }
  }

  /** ข้อความทั้งหมดที่ได้รับ (จาก msg และจาก joined.messages) ตาม seq ไม่ซ้ำ */
  messages() {
    const by = new Map();
    for (const e of this.events) {
      if (e.t === 'joined') for (const m of e.messages ?? []) by.set(m.id, { ...by.get(m.id), ...m });
      if (e.t === 'msg') by.set(e.m.id, { ...by.get(e.m.id), ...e.m });
      if (e.t === 'unsent' && by.has(e.id)) by.set(e.id, { ...by.get(e.id), unsent: true, text: '' });
    }
    return [...by.values()].sort((a, b) => a.seq - b.seq);
  }
  /** จำนวนผู้อ่านล่าสุดต่อ seq (รวม joined.reads และ reads) */
  reads() {
    const out = {};
    for (const e of this.events) {
      if (e.t === 'joined') Object.assign(out, e.reads ?? {});
      if (e.t === 'reads') Object.assign(out, e.counts ?? {});
    }
    return out;
  }

  /** ตัดการเชื่อมต่อแบบไม่บอกลา (จำลองเน็ตหลุด) */
  drop() { try { this.ws.terminate(); } catch { /* ignore */ } }
  async close() { try { this.ws?.close(); } catch { /* ignore */ } await Promise.race([this.closed, sleep(300)]); }
}

/** สร้าง client ที่ join แล้ว */
export async function joined(baseUrl, name, opt = {}) {
  const c = new FakeClient(baseUrl, { name, ...opt });
  await c.connect();
  const e = await c.join();
  if (e.t !== 'joined') throw new Error('join ไม่สำเร็จ: ' + JSON.stringify(e));
  return c;
}
