// รับ webhook จาก LINE (FR-01..08, NFR-01): ตรวจ signature → กรองกลุ่ม → เก็บ → ตอบ 200 → ตัดสิน trigger เบื้องหลัง
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { layer1, fallbackCalled } from './trigger.js';
import { JOIN_NOTICE } from './config.js';
import { MSG } from './runner.js';

export function verifySignature(rawBody, secret, header) {
  if (!header || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try { given = Buffer.from(header, 'base64'); } catch { return false; }
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

const OTHER_KINDS = new Set(['sticker', 'file', 'audio', 'video']);
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

export function createWebhook({ cfg, store, line, outbox, classifier, queue, log, ctx, pendingDownloads }) {
  const names = new Map();
  let chain = Promise.resolve();

  async function ensureName(userId) {
    if (!userId || names.has(userId)) return names.get(userId);
    try {
      const n = await line.getMemberName(cfg.groupId, userId);
      if (n) { names.set(userId, n); store.setSenderName(userId, n); }
      return n;
    } catch { return undefined; }
  }

  function downloadImage(row) {
    const p = (async () => {
      try {
        const { buf, type } = await line.getContent(row.id);
        const rel = `chat/img/${row.id}.${EXT[type.split(';')[0]] ?? 'jpg'}`;
        const abs = path.join(cfg.workspaceDir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, buf);
        if (ctx.closed) return;
        if (store.getMessage(row.id)) store.setMessageFile(row.id, rel); else fs.rmSync(abs, { force: true }); // ถูก unsend ระหว่างโหลด
      } catch (e) { log(`โหลดรูป ${row.id} ไม่ได้: ${e.status ?? e.message}`); }
    })();
    pendingDownloads.add(p);
    p.finally(() => pendingDownloads.delete(p));
  }

  function enqueueJob(row, receivedAt, replyToken) {
    const request = { messageId: row.id, text: row.text, senderId: row.sender_id, senderName: names.get(row.sender_id) ?? row.sender_name ?? null, ts: row.ts };
    const jobId = store.createJob({ messageId: row.id, receivedAt, request });
    const { accepted, position } = queue.submit({ id: jobId });
    let text = position <= 1 ? MSG.ack : MSG.queued(position);
    if (!accepted) { store.updateJob(jobId, { status: 'failed', error: 'queue-full', finished_at: Date.now() }); text = MSG.queueFull; }
    outbox.enqueue({ kind: 'reply', replyToken, to: cfg.groupId, text, jobId }).then((r) => {
      if (r && !ctx.closed) store.updateJob(jobId, { ack_sent_at: Date.now(), ack_channel: r.channel });
    });
  }

  async function decide(row, ev, receivedAt, msg) {
    const kind = layer1(msg, { botMessageIds: { has: (id) => store.isBotMessage(id) } });
    if (kind === 'none') return;
    if (kind === 'candidate') {
      await ensureName(row.sender_id);
      const prev = store.listMessages({ toTs: row.ts, limit: 6 }).filter((m) => m.id !== row.id).slice(-5)
        .map((m) => `${m.is_bot ? 'พี่ส้ม' : (m.sender_name ?? 'สมาชิก')}: ${m.kind === 'text' ? m.text : '[' + m.kind + ']'}`);
      let verdict = await classifier.judge(row.text, prev);
      if (verdict === null) verdict = fallbackCalled(row.text);
      if (!verdict) return;
    }
    if (ctx.closed) return;
    await ensureName(row.sender_id);
    enqueueJob(row, receivedAt, ev.replyToken);
  }

  function onEvent(ev, receivedAt) {
    const src = ev.source;
    if (!src || src.type !== 'group') return null;

    if (ev.type === 'join') {
      const target = !!cfg.groupId && src.groupId === cfg.groupId;
      if (!cfg.groupId) log(`ได้รับ event จากกลุ่ม groupId=${src.groupId} (ยังไม่ได้ตั้ง TARGET_GROUP_ID)`);
      return () => outbox.enqueue({ kind: 'reply', replyToken: ev.replyToken, to: src.groupId, text: JOIN_NOTICE, record: target });
    }
    if (!cfg.groupId) { log(`ได้รับ event จากกลุ่ม groupId=${src.groupId} (ยังไม่ได้ตั้ง TARGET_GROUP_ID)`); return null; }
    if (src.groupId !== cfg.groupId) return null;

    if (ev.type === 'unsend') {
      const row = store.deleteMessage(ev.unsend?.messageId);
      if (row?.file_path) fs.rmSync(path.join(cfg.workspaceDir, row.file_path), { force: true });
      return null;
    }
    if (ev.type !== 'message' || !ev.message) return null;

    const m = ev.message;
    const base = { id: m.id, ts: ev.timestamp, senderId: src.userId, senderName: names.get(src.userId) ?? null, quotedId: m.quotedMessageId };
    if (m.type === 'text') {
      const row = { ...base, kind: 'text', text: m.text };
      if (!store.addMessage(row)) return null;
      const msg = { text: m.text, mentionsBot: !!m.mention?.mentionees?.some((x) => x.isSelf), quotedMessageId: m.quotedMessageId };
      const dbRow = store.getMessage(m.id);
      return () => decide(dbRow, ev, receivedAt, msg);
    }
    if (m.type === 'image') {
      if (!store.addMessage({ ...base, kind: 'image', text: '' })) return null;
      downloadImage({ id: m.id });
      return () => ensureName(src.userId);
    }
    if (OTHER_KINDS.has(m.type)) { store.addMessage({ ...base, kind: m.type, text: '' }); return () => ensureName(src.userId); }
    return null;
  }

  return {
    /** คืน { status } แล้วทำงานเบื้องหลังต่อ */
    handle(raw, signature, receivedAt) {
      if (!verifySignature(raw, cfg.channelSecret, signature)) return { status: 401 };
      let body;
      try { body = JSON.parse(raw); } catch { return { status: 400 }; }
      const posts = [];
      for (const ev of body.events ?? []) {
        try { const p = onEvent(ev, receivedAt); if (p) posts.push(p); } catch (e) { log('webhook event error: ' + e.message); }
      }
      for (const p of posts) chain = chain.then(() => (ctx.closed ? undefined : p())).catch((e) => { if (!ctx.closed) log('trigger error: ' + e.message); });
      return { status: 200 };
    },
  };
}
