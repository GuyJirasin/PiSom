// ข้อความที่ส่งออกทั้งหมดผ่านที่นี่ (DEC-13): เก็บใน SQLite ส่งตามลำดับ retry เป็นระยะ
// reply ที่ใช้ไม่ได้ (token หมดอายุ/ถูกใช้แล้ว → 4xx) ถอยไป push ส่วน network/5xx/429 ลองใหม่
export function createOutbox({ store, line, cfg, log }) {
  let timer = null;
  let pumping = false;
  let stopped = false;
  const waiters = new Map(); // outbox id -> resolve

  const schedule = (ms) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(pump, Math.max(0, ms));
  };

  async function attempt(row) {
    if (row.kind === 'reply') {
      try { return { channel: 'reply', ids: await line.reply(row.reply_token, row.text) }; }
      catch (e) {
        if (e.status && e.status >= 400 && e.status < 500 && e.status !== 429) {
          store.run("UPDATE outbox SET kind='push' WHERE id=?", row.id);
          row.kind = 'push';
        } else throw e;
      }
    }
    return { channel: 'push', ids: await line.push(row.to_id, row.text) };
  }

  async function pump() {
    if (pumping || stopped) return;
    pumping = true;
    try {
      for (;;) {
        if (stopped) return;
        const row = store.get("SELECT * FROM outbox WHERE status='pending' ORDER BY id LIMIT 1");
        if (!row) return;
        if (row.next_at > Date.now()) { schedule(row.next_at - Date.now()); return; }
        try {
          const r = await attempt(row);
          if (stopped) return;
          store.run("UPDATE outbox SET status='sent', attempts=attempts+1 WHERE id=?", row.id);
          if (r.channel === 'push' && row.job_id) store.run('UPDATE jobs SET push_count=push_count+1 WHERE id=?', row.job_id);
          if (row.record && r.ids[0]) {
            store.addMessage({ id: r.ids[0], ts: Date.now(), senderId: 'bot', senderName: 'พี่ส้ม', kind: 'text', text: row.text, isBot: true });
          }
          waiters.get(row.id)?.({ channel: r.channel });
          waiters.delete(row.id);
        } catch (e) {
          if (stopped) return;
          const now = Date.now();
          const permanent = e.status && e.status >= 400 && e.status < 500 && e.status !== 429;
          if (permanent || now - row.first_at > cfg.outboxMaxMs) {
            store.run("UPDATE outbox SET status='dead', attempts=attempts+1 WHERE id=?", row.id);
            log(`outbox: ทิ้งข้อความ #${row.id} (${e.status ?? e.message})`);
            waiters.get(row.id)?.(null);
            waiters.delete(row.id);
          } else {
            store.run('UPDATE outbox SET attempts=attempts+1, next_at=? WHERE id=?', now + cfg.outboxRetryMs, row.id);
            log(`outbox: ส่ง #${row.id} ไม่สำเร็จ จะลองใหม่ (${e.status ?? e.message})`);
            schedule(cfg.outboxRetryMs);
            return;
          }
        }
      }
    } catch (e) {
      if (!stopped) log('outbox error: ' + e.message);
    } finally { pumping = false; }
  }

  return {
    /** คืน Promise<{channel}|null> เมื่อส่งสำเร็จ/ถูกทิ้ง */
    enqueue({ kind, replyToken, to, text, jobId = null, record = true }) {
      const now = Date.now();
      const r = store.run('INSERT INTO outbox(kind,reply_token,to_id,text,next_at,first_at,job_id,record) VALUES (?,?,?,?,?,?,?,?)',
        kind, replyToken ?? null, to ?? cfg.groupId, text, now, now, jobId, record ? 1 : 0);
      const p = new Promise((res) => waiters.set(Number(r.lastInsertRowid), res));
      setImmediate(pump);
      return p;
    },
    start() { setImmediate(pump); },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
