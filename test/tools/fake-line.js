// LINE ปลอมสำหรับทดสอบ (DESIGN §10.2)
// 1) HTTP server เลียนแบบ Messaging API: reply / push / content / profile / bot info
// 2) ตัวสร้าง event และตัวยิง webhook ที่เซ็น x-line-signature ด้วย secret ทดสอบ
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TEST_IMAGE = path.join(here, '..', 'fixtures', 'pic1.png');
export const TEST_SECRET = 'test-channel-secret-0123456789abcdef';
export const TEST_TOKEN = 'test-channel-access-token-ABCDEFGHIJKLMNOP';
export const GROUP_ID = 'Ctestgroup0000000000000000000000001';
export const OTHER_GROUP_ID = 'Cothergroup000000000000000000000002';
export const BOT_USER_ID = 'Ubotbotbotbotbotbotbotbotbotbot01';

export function sign(rawBody, secret = TEST_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
}

let seq = 0;
const nextId = () => String(100000 + ++seq) + String(Math.floor(Math.random() * 1e6));

// ---------- สร้าง event ----------
function base({ groupId = GROUP_ID, userId = 'Uuser1', ts = Date.now(), sourceType = 'group' } = {}) {
  const source = sourceType === 'group' ? { type: 'group', groupId, userId }
    : sourceType === 'room' ? { type: 'room', roomId: 'Rroom1', userId }
    : { type: 'user', userId };
  return { mode: 'active', timestamp: ts, source, webhookEventId: 'W' + nextId(), deliveryContext: { isRedelivery: false } };
}

export function textEvent(text, o = {}) {
  const e = base(o);
  e.type = 'message';
  e.replyToken = o.replyToken ?? 'R' + nextId();
  e.message = { type: 'text', id: o.id ?? nextId(), text, quoteToken: 'Q' + nextId() };
  if (o.mentionBot) {
    e.message.mention = { mentionees: [{ index: 0, length: 5, type: 'user', userId: BOT_USER_ID, isSelf: true }] };
  }
  if (o.quotedMessageId) e.message.quotedMessageId = o.quotedMessageId;
  return e;
}

export function imageEvent(o = {}) {
  const e = base(o);
  e.type = 'message';
  e.replyToken = o.replyToken ?? 'R' + nextId();
  e.message = { type: 'image', id: o.id ?? nextId(), contentProvider: { type: 'line' } };
  return e;
}

export function otherMessageEvent(type, o = {}) {
  const e = base(o);
  e.type = 'message';
  e.replyToken = o.replyToken ?? 'R' + nextId();
  e.message = { type, id: o.id ?? nextId() };
  if (type === 'sticker') Object.assign(e.message, { packageId: '1', stickerId: '1' });
  if (type === 'file') Object.assign(e.message, { fileName: 'a.pdf', fileSize: 10 });
  if (type === 'audio' || type === 'video') Object.assign(e.message, { duration: 1000, contentProvider: { type: 'line' } });
  return e;
}

export function unsendEvent(messageId, o = {}) {
  const e = base(o);
  e.type = 'unsend';
  e.unsend = { messageId };
  return e;
}

export function joinEvent(o = {}) {
  const e = base(o);
  e.type = 'join';
  e.replyToken = o.replyToken ?? 'R' + nextId();
  delete e.source.userId;
  return e;
}

// ---------- เซิร์ฟเวอร์ LINE ปลอม ----------
export async function startFakeLine({ replyTokenTtlMs = 60_000 } = {}) {
  const calls = []; // { t, kind, path, body }
  const sent = []; // ข้อความที่บอทส่ง: { t, channel, text, to, replyToken, id }
  const tokens = new Map(); // replyToken -> { issuedAt, used }
  const messageContent = new Map(); // messageId -> Buffer | null (null = โหลดไม่ได้)
  const faults = { push: [], reply: [], content: [] }; // คิวความล้มเหลว: 'offline' | status code
  let offline = false;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { /* ไม่ใช่ JSON */ }
    const t = Date.now();
    const url = req.url.split('?')[0];
    calls.push({ t, kind: req.method, path: url, body });

    const json = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const fault = (kind) => {
      if (offline) { req.socket.destroy(); return true; }
      const f = faults[kind]?.shift();
      if (f === 'offline') { req.socket.destroy(); return true; }
      if (typeof f === 'number') { json(f, { message: 'injected failure' }); return true; }
      return false;
    };

    if (req.headers.authorization !== `Bearer ${TEST_TOKEN}`) return json(401, { message: 'Authentication failed' });

    if (url === '/v2/bot/info') return json(200, { userId: BOT_USER_ID, displayName: 'พี่ส้ม' });

    if (url === '/v2/bot/message/reply' && req.method === 'POST') {
      if (fault('reply')) return;
      const tk = tokens.get(body?.replyToken);
      if (!tk || tk.used || t - tk.issuedAt > replyTokenTtlMs) return json(400, { message: 'Invalid reply token' });
      tk.used = true;
      const ids = body.messages.map(() => nextId());
      body.messages.forEach((m, i) => sent.push({ t, channel: 'reply', text: m.text, replyToken: body.replyToken, id: ids[i] }));
      return json(200, { sentMessages: ids.map((id) => ({ id })) });
    }

    if (url === '/v2/bot/message/push' && req.method === 'POST') {
      if (fault('push')) return;
      const ids = body.messages.map(() => nextId());
      body.messages.forEach((m, i) => sent.push({ t, channel: 'push', text: m.text, to: body.to, id: ids[i] }));
      return json(200, { sentMessages: ids.map((id) => ({ id })) });
    }

    let m = url.match(/^\/v2\/bot\/message\/([^/]+)\/content$/);
    if (m) {
      if (fault('content')) return;
      const buf = messageContent.get(m[1]);
      if (!buf) return json(404, { message: 'Not found' });
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(buf);
    }

    m = url.match(/^\/v2\/bot\/group\/([^/]+)\/member\/([^/]+)$/);
    if (m) return json(200, { displayName: 'สมาชิก-' + m[2], userId: m[2] });

    json(404, { message: 'unknown path ' + url });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const api = {
    url: `http://127.0.0.1:${port}`,
    calls,
    sent,
    messageContent,
    faults,
    setOffline(v) { offline = v; },
    registerToken(token) { tokens.set(token, { issuedAt: Date.now(), used: false }); },
    expireAllTokens() { for (const v of tokens.values()) v.issuedAt = 0; },
    /** ข้อความที่บอทส่ง (ทุกช่องทาง) ตั้งแต่ index เริ่มต้น */
    texts(from = 0) { return sent.slice(from).map((s) => s.text); },
    async close() { await new Promise((r) => { server.closeAllConnections?.(); server.close(r); }); },
  };
  return api;
}

/** เตรียมเนื้อหารูปให้ message id (ใช้กับ GET /content) */
export function provideImage(line, messageId, buf = fs.readFileSync(TEST_IMAGE)) {
  line.messageContent.set(messageId, buf);
}

/** ยิง webhook ที่เซ็นแล้วเข้า server ของเรา คืน { status, ms } */
export async function postWebhook(baseUrl, events, { line, secret = TEST_SECRET, signature, rawBody } = {}) {
  const body = rawBody ?? JSON.stringify({ destination: BOT_USER_ID, events });
  for (const e of events ?? []) if (e.replyToken && line) line.registerToken(e.replyToken);
  const headers = { 'content-type': 'application/json' };
  if (signature !== null) headers['x-line-signature'] = signature ?? sign(body, secret);
  const t0 = Date.now();
  const res = await fetch(baseUrl + '/hook', { method: 'POST', headers, body });
  await res.arrayBuffer();
  return { status: res.status, ms: Date.now() - t0, t0 };
}
