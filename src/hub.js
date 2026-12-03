// WebSocket hub (DESIGN §7.2): join / send / unsend / read, กระจายข้อความ, catch-up ตาม seq, พี่ส้มพูดผ่าน botSay
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { validateName, pickName, readCount, BOT_NAME, BOT_ID } from './members.js';
import { stickerById } from './stickers.js';
import { layer1, fallbackCalled } from './trigger.js';
import { MSG, ACK_PHRASES } from './messages.js';

const PREVIEW_MAX = 100;

export function createHub({ cfg, store, classifier, queue, log, ctx }) {
  const conns = new Set(); // { ws, member }
  let chain = Promise.resolve();
  /** FR-14/DEC-25: ตัวจับเวลาตอบรับอัตโนมัติ แยกตามข้อความคำสั่ง (messageId → { timer, jobId }) */
  const pendingAck = new Map();

  const memberRows = () => store.listMembers().map((m) => ({ clientId: m.client_id, readUpto: m.read_upto }));

  function preview(m) {
    if (!m || m.unsent) return null;
    const t = m.kind === 'image' ? '[รูปภาพ]' : m.kind === 'sticker' ? `[สติกเกอร์: ${m.text}]` : (m.text ?? '');
    return { name: m.sender_name, text: [...t.replace(/\s+/g, ' ')].slice(0, PREVIEW_MAX).join('') };
  }

  function wire(m) {
    const unsent = !!m.unsent;
    return {
      id: m.id, seq: m.seq, ts: m.ts, name: m.sender_name, kind: m.kind,
      text: unsent ? '' : m.text,
      stickerId: unsent ? null : m.sticker_id,
      imageUrl: m.kind === 'image' && !unsent ? `/files/${m.id}` : null,
      replyTo: m.reply_to, replyPreview: m.reply_to ? preview(store.getMessage(m.reply_to)) : null,
      mentions: m.mentions && !unsent ? JSON.parse(m.mentions) : [],
      isBot: !!m.is_bot, unsent,
    };
  }

  const out = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const broadcast = (obj, except) => { for (const c of conns) if (c.member && c !== except) out(c.ws, obj); };

  /** จำนวนผู้อ่านของข้อความของสมาชิก (ไม่รวมข้อความของพี่ส้ม/ระบบ) ที่ count > 0 */
  function readCounts(rows) {
    const members = memberRows();
    const ids = new Set(members.map((m) => m.clientId));
    const counts = {};
    for (const m of rows) {
      if (!ids.has(m.sender_id)) continue;
      const n = readCount({ seq: m.seq, senderId: m.sender_id }, members);
      if (n > 0) counts[m.seq] = n;
    }
    return counts;
  }

  function addAndBroadcast(msg) {
    const r = store.addMessage(msg);
    if (!r) return null;
    const row = store.getMessage(msg.id);
    broadcast({ t: 'msg', m: wire(row) });
    return row;
  }

  /** พี่ส้ม (หรือระบบ) พูดในกลุ่ม */
  function botSay(text, { replyTo } = {}) {
    if (ctx.closed) return null;
    const p = replyTo ? pendingAck.get(replyTo) : null;
    if (p) { // พี่ส้มตอบข้อความคำสั่งนี้แล้ว → ไม่ต้องตอบรับอัตโนมัติ และบันทึกเวลาตอบครั้งแรก
      clearTimeout(p.timer); pendingAck.delete(replyTo);
      store.updateJob(p.jobId, { ack_at: Date.now() });
    }
    return addAndBroadcast({ id: crypto.randomUUID(), ts: Date.now(), senderId: BOT_ID, senderName: BOT_NAME, kind: 'bot', text, isBot: true, replyTo });
  }

  // ---------- trigger → job ----------
  function enqueueJob(row, receivedAt) {
    const request = { messageId: row.id, text: row.text, senderId: row.sender_id, senderName: row.sender_name, ts: row.ts };
    const jobId = store.createJob({ messageId: row.id, member: row.sender_id, receivedAt, request });
    const r = queue.submit({ id: jobId, owner: row.sender_id });
    if (!r.accepted) {
      store.updateJob(jobId, { status: 'failed', error: r.reason, finished_at: Date.now() });
      botSay(r.reason === 'owner_busy' ? MSG.ownerBusy : MSG.queueFull, { replyTo: row.id });
      return;
    }
    if (r.position > 0) { // ต้องรอคิว: แจ้งลำดับทันที (นับเป็นการตอบ)
      pendingAck.set(row.id, { timer: null, jobId });
      botSay(MSG.queued(r.position), { replyTo: row.id });
      return;
    }
    // ทำเลย: ให้ AI คิดก่อน ถ้ายังไม่ตอบเมื่อครบเวลา (นับจากรับข้อความ) ค่อยตอบรับอัตโนมัติ
    const wait = Math.max(0, cfg.ackDelayMs - (Date.now() - receivedAt));
    const timer = setTimeout(() => {
      if (ctx.closed || !pendingAck.has(row.id)) return;
      botSay(ACK_PHRASES[Math.floor(Math.random() * ACK_PHRASES.length)], { replyTo: row.id });
    }, wait);
    timer.unref?.();
    pendingAck.set(row.id, { timer, jobId });
  }

  async function decide(row, mentions, receivedAt) {
    const kind = layer1({ text: row.text, mentions, replyTo: row.reply_to }, { botMessageIds: { has: (id) => store.isBotMessage(id) } });
    if (kind === 'none') return;
    if (kind === 'candidate') {
      const prev = store.listMessages({ limit: 7 }).filter((m) => m.id !== row.id && !m.unsent && m.kind !== 'system').slice(-5)
        .map((m) => `${m.is_bot ? BOT_NAME : (m.sender_name ?? 'สมาชิก')}: ${m.kind === 'text' || m.kind === 'bot' ? m.text : '[' + m.kind + ']'}`);
      let verdict = await classifier.judge(row.text, prev);
      if (verdict === null) verdict = fallbackCalled(row.text);
      if (!verdict) return;
    }
    if (ctx.closed) return;
    enqueueJob(row, receivedAt);
  }

  // ---------- handlers ----------
  function rateOk(c) {
    const now = Date.now();
    c.hits = (c.hits ?? []).filter((t) => now - t < cfg.rateLimit.windowMs);
    if (c.hits.length >= cfg.rateLimit.count) return false;
    c.hits.push(now);
    return true;
  }

  function onJoin(c, d) {
    if (typeof d.clientId !== 'string' || d.clientId.length < 8 || d.clientId.length > 80) return out(c.ws, { t: 'error', code: 'bad_client', message: 'client id ไม่ถูกต้อง' });
    let member = store.getMember(d.clientId);
    let created = null;
    if (!member) {
      const v = validateName(d.name);
      if (!v.ok) return out(c.ws, { t: 'error', code: 'bad_name', message: v.reason });
      const name = pickName(v.name, store.listMembers().map((m) => m.name));
      store.addMember({ clientId: d.clientId, name });
      member = store.getMember(d.clientId);
      created = addMessageSystem(`${name} เข้าร่วมกลุ่ม`);
    }
    c.member = member;
    conns.add(c);
    const since = Number.isFinite(d.since) ? Math.max(0, d.since) : 0;
    const rows = store.listMessages({ sinceSeq: since });
    out(c.ws, {
      t: 'joined', you: { name: member.name, clientId: member.client_id },
      members: [BOT_NAME, ...store.listMembers().map((m) => m.name)],
      messages: rows.map(wire), reads: readCounts(store.listMessages({})),
    });
    if (created) broadcast({ t: 'msg', m: wire(created) }, c);
  }

  function addMessageSystem(text) {
    const id = crypto.randomUUID();
    store.addMessage({ id, ts: Date.now(), senderId: 'system', senderName: null, kind: 'system', text });
    return store.getMessage(id);
  }

  function onSend(c, d, receivedAt) {
    if (!c.member) return out(c.ws, { t: 'error', code: 'not_joined', message: 'ยังไม่ได้เข้ากลุ่ม' });
    const me = c.member;
    if (!rateOk(c)) return out(c.ws, { t: 'error', code: 'rate_limited', message: 'ส่งเร็วเกินไป รอสักครู่นะ' });
    if (d.kind !== 'text' && d.kind !== 'sticker') return out(c.ws, { t: 'error', code: 'bad_kind', message: 'ส่งชนิดนี้ไม่ได้' });
    const cmid = typeof d.cmid === 'string' && d.cmid ? d.cmid.slice(0, 80) : crypto.randomUUID();
    const dup = store.findByCmid(me.client_id, cmid);
    if (dup) return out(c.ws, { t: 'ack', cmid, id: dup.id, seq: dup.seq });

    let text = '', stickerId = null;
    if (d.kind === 'sticker') {
      const st = stickerById(d.stickerId);
      if (!st) return out(c.ws, { t: 'error', code: 'bad_sticker', message: 'ไม่มีสติกเกอร์นี้' });
      stickerId = st.id; text = st.name;
    } else {
      text = typeof d.text === 'string' ? d.text : '';
      if (!text.trim()) return out(c.ws, { t: 'error', code: 'empty', message: 'ข้อความว่าง' });
      if ([...text].length > cfg.textMaxLen) return out(c.ws, { t: 'error', code: 'too_long', message: `ข้อความยาวเกิน ${cfg.textMaxLen} ตัวอักษร` });
    }
    const mentions = Array.isArray(d.mentions) ? d.mentions.filter((x) => typeof x === 'string').slice(0, 10) : [];
    const replyTo = typeof d.replyTo === 'string' ? d.replyTo : null;
    const id = crypto.randomUUID();
    const r = store.addMessage({ id, cmid, ts: Date.now(), senderId: me.client_id, senderName: me.name, kind: d.kind, text, stickerId, replyTo, mentions });
    if (!r) return;
    out(c.ws, { t: 'ack', cmid, id, seq: r.seq });
    const row = store.getMessage(id);
    broadcast({ t: 'msg', m: wire(row) });
    if (d.kind === 'text') {
      chain = chain.then(() => (ctx.closed ? undefined : decide(row, mentions, receivedAt))).catch((e) => { if (!ctx.closed) log('trigger error: ' + e.message); });
    }
  }

  function removeFile(rel) { if (rel) fs.rmSync(path.join(cfg.workspaceDir, rel), { force: true }); }

  function onUnsend(c, d) {
    if (!c.member) return out(c.ws, { t: 'error', code: 'not_joined', message: 'ยังไม่ได้เข้ากลุ่ม' });
    const row = typeof d.id === 'string' ? store.getMessage(d.id) : null;
    if (!row || row.unsent) return;
    if (row.sender_id !== c.member.client_id) return out(c.ws, { t: 'error', code: 'not_owner', message: 'ยกเลิกได้เฉพาะข้อความของตัวเอง' });
    const r = store.unsendMessage(row.id);
    if (r) removeFile(r.filePath);
    broadcast({ t: 'unsent', id: row.id });
  }

  function onRead(c, d) {
    if (!c.member) return out(c.ws, { t: 'error', code: 'not_joined', message: 'ยังไม่ได้เข้ากลุ่ม' });
    const upTo = Math.min(Number(d.upTo) || 0, store.maxSeq());
    const before = store.getMember(c.member.client_id).read_upto;
    if (!store.setRead(c.member.client_id, upTo)) return;
    const rows = store.listMessages({ sinceSeq: before }).filter((m) => m.seq <= upTo);
    const counts = readCounts(rows);
    if (Object.keys(counts).length) broadcast({ t: 'reads', counts });
  }

  function attach(server) {
    const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
    wss.on('connection', (ws) => {
      const c = { ws, member: null };
      ws.on('message', (raw) => {
        const receivedAt = Date.now();
        let d;
        try { d = JSON.parse(raw.toString()); } catch { return; }
        try {
          if (d.t === 'join') onJoin(c, d);
          else if (d.t === 'send') onSend(c, d, receivedAt);
          else if (d.t === 'unsend') onUnsend(c, d);
          else if (d.t === 'read') onRead(c, d);
          else out(ws, { t: 'error', code: c.member ? 'unknown' : 'not_joined', message: 'คำสั่งไม่ถูกต้อง' });
        } catch (e) { log('hub error: ' + e.message); }
      });
      ws.on('close', () => conns.delete(c));
      ws.on('error', () => conns.delete(c));
    });
    return wss;
  }

  return {
    attach, botSay, wire, broadcast,
    /** สมาชิกจาก clientId (สำหรับ HTTP upload/files) */
    memberOf: (clientId) => (typeof clientId === 'string' ? store.getMember(clientId) : undefined),
    /** รับรูปที่อัปโหลดแล้ว: สร้างข้อความรูปและกระจาย */
    addImage({ member, id, cmid, filePath, receivedAt }) {
      const dup = cmid ? store.findByCmid(member.client_id, cmid) : null;
      if (dup) return { id: dup.id, seq: dup.seq };
      const r = store.addMessage({ id, cmid, ts: Date.now(), senderId: member.client_id, senderName: member.name, kind: 'image', text: '', filePath });
      if (!r) return null;
      broadcast({ t: 'msg', m: wire(store.getMessage(id)) });
      return { id, seq: r.seq };
    },
    closeAll() { for (const p of pendingAck.values()) clearTimeout(p.timer); pendingAck.clear(); for (const c of conns) try { c.ws.terminate(); } catch { /* ignore */ } conns.clear(); },
  };
}
