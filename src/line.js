// เรียก LINE Messaging API: reply / push / โหลดรูป / โปรไฟล์สมาชิก
export function createLine(cfg) {
  const headers = { authorization: `Bearer ${cfg.channelToken}` };

  async function call(base, method, pathname, body) {
    const res = await fetch(base + pathname, {
      method,
      headers: body ? { ...headers, 'content-type': 'application/json' } : headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const err = new Error(`LINE ${method} ${pathname.split('/').slice(0, 5).join('/')} → ${res.status}`);
      err.status = res.status;
      await res.arrayBuffer().catch(() => {});
      throw err;
    }
    return res;
  }

  const ids = async (res) => ((await res.json().catch(() => ({}))).sentMessages ?? []).map((m) => m.id);

  return {
    /** คืน id ของข้อความที่ส่ง (ถ้ามี) */
    async reply(replyToken, text) {
      return ids(await call(cfg.lineApiBase, 'POST', '/v2/bot/message/reply', { replyToken, messages: [{ type: 'text', text }] }));
    },
    async push(to, text) {
      return ids(await call(cfg.lineApiBase, 'POST', '/v2/bot/message/push', { to, messages: [{ type: 'text', text }] }));
    },
    async getContent(messageId) {
      const res = await call(cfg.lineDataBase, 'GET', `/v2/bot/message/${messageId}/content`);
      return { buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '' };
    },
    async getMemberName(groupId, userId) {
      const res = await call(cfg.lineApiBase, 'GET', `/v2/bot/group/${groupId}/member/${userId}`);
      return (await res.json()).displayName ?? null;
    },
  };
}
