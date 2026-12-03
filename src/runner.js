// รันงานหนึ่งงานด้วย agy: สร้างบริบท → เรียก agy → ความคืบหน้า → ทำความสะอาดคำตอบ → ส่งผล (FR-13..22)
import fs from 'node:fs';
import path from 'node:path';
import { runAgy, killTree } from './agy.js';
import { buildPrompt, renderChatDay, bangkokDay, dayRange } from './context.js';
import { finalize, describeError } from './sanitize.js';
import { progressText } from './progress.js';
import { newToken } from './web.js';

const QUOTA_RE = /quota|RESOURCE_EXHAUSTED|rate.?limit|\b429\b|โควตา/i;
const CONV_RE = /conversation|not found|resume|no such/i;

export const MSG = {
  timeout: 'ขอโทษค่ะ งานนี้ใช้เวลานานเกินกำหนด พี่ส้มเลยต้องหยุดก่อน ลองสั่งใหม่หรือแบ่งเป็นงานเล็กลงนะคะ',
  quota: 'ขอโทษค่ะ โควตาการใช้ AI หมดแล้ว ตอนนี้พี่ส้มทำงานต่อไม่ได้ ลองใหม่ภายหลังนะคะ',
  failed: (why) => `ขอโทษค่ะ พี่ส้มทำงานนี้ไม่สำเร็จเพราะ AI เกิดข้อผิดพลาด (${why}) ลองสั่งใหม่อีกครั้งได้เลยนะคะ`,
  newConversation: 'ขอเริ่มบทสนทนาใหม่นะคะ ความจำของพี่ส้มจากที่คุยกันก่อนหน้าโหลดไม่ได้ (แต่ยังอ่านแชทของวันนี้ได้ค่ะ)',
  restarted: 'ขอโทษค่ะ ระบบของพี่ส้มเพิ่งรีสตาร์ท งานที่ค้างอยู่เลยถูกยกเลิก ลองสั่งใหม่อีกครั้งนะคะ',
  queueFull: 'ตอนนี้คิวงานเต็มแล้วค่ะ รอสักครู่แล้วลองสั่งใหม่นะคะ',
  ack: 'รับทราบค่ะ กำลังทำให้นะคะ',
  queued: (n) => `รับคิวแล้วค่ะ ตอนนี้อยู่คิวที่ ${n} รอสักครู่นะคะ`,
};

export function createRunner({ cfg, store, outbox, log, children, ctx, pendingDownloads }) {
  const secrets = [cfg.channelSecret, cfg.channelToken];
  const say = (text, jobId, extra = {}) => outbox.enqueue({ kind: 'push', to: cfg.groupId, text, jobId, ...extra });

  function artifactList() {
    return store.all('SELECT * FROM artifacts ORDER BY created_at').map((a) => ({ token: a.token, title: a.title, url: `${cfg.publicBaseUrl}/s/${a.token}/` }));
  }

  async function prepare(job, req) {
    if (pendingDownloads.size) await Promise.race([Promise.allSettled([...pendingDownloads]), new Promise((r) => setTimeout(r, 5000))]);
    const now = Date.now();
    const day = bangkokDay(now);
    const { from, to } = dayRange(day);
    fs.mkdirSync(path.join(cfg.workspaceDir, 'chat', 'img'), { recursive: true });
    fs.mkdirSync(path.join(cfg.workspaceDir, 'work'), { recursive: true });
    const chatFile = `chat/${day}.md`;
    fs.writeFileSync(path.join(cfg.workspaceDir, chatFile), renderChatDay(store.listMessages({ fromTs: from, toTs: to })));

    const lastCtx = Number(store.getState('last_context_ts') ?? 0);
    const fresh = store.listMessages({ fromTs: lastCtx + 1, limit: 60 }).filter((m) => m.id !== req.messageId);
    const token = newToken();
    const tokenDir = `public/${token}`;
    const imagePaths = fresh.filter((m) => m.kind === 'image' && m.file_path).slice(-3).map((m) => m.file_path);
    const prompt = buildPrompt({
      now, tokenDir, chatFile, newMessages: fresh, artifacts: artifactList(),
      request: { senderName: req.senderName, text: req.text, imagePaths },
    });
    const maxTs = Math.max(req.ts, ...fresh.map((m) => m.ts));
    store.setState('last_context_ts', String(maxTs));
    return { prompt, token };
  }

  async function runWithFallback(job, prompt, onEvent) {
    let conversation = store.getState('conversation_id') || undefined;
    let res = await runAgy(cfg, { prompt, conversation, onEvent, timeoutMs: cfg.jobTimeoutMs, children });
    if (conversation && !res.timedOut && res.status !== 'SUCCESS' && (!res.sawInit || CONV_RE.test(res.error))) {
      store.setState('conversation_id', '');
      if (!ctx.closed) say(MSG.newConversation, job.id);
      res = await runAgy(cfg, { prompt, conversation: undefined, onEvent, timeoutMs: cfg.jobTimeoutMs, children });
    }
    return res;
  }

  async function runJob({ id }) {
    if (ctx.closed) return;
    const row = store.getJob(id);
    const req = JSON.parse(row.request);
    store.updateJob(id, { status: 'running', started_at: Date.now() });
    let timer;
    try {
      const { prompt, token } = await prepare(row, req);
      let lastTool = null;
      let progressCount = 0;
      const startedAt = Date.now();
      let lastMsgAt = startedAt;
      const maybeProgress = () => {
        const now = Date.now();
        if (ctx.closed || progressCount >= 2 || now - startedAt < cfg.progressFirstMs || now - lastMsgAt < cfg.progressGapMs) return;
        progressCount++; lastMsgAt = now;
        say(progressText(lastTool), id);
      };
      timer = setInterval(maybeProgress, Math.max(50, Math.min(1000, cfg.progressGapMs / 3)));

      const res = await runWithFallback(row, prompt, (e) => {
        if (e.event === 'init' && e.conversationId) {
          store.setState('conversation_id', e.conversationId);
          store.addConversationId(e.conversationId);
          store.updateJob(id, { conversation_id: e.conversationId });
        }
        if (e.event === 'step_update' && e.stepType === 'tool' && e.tool) { lastTool = e.tool; maybeProgress(); }
      });
      clearInterval(timer);
      if (ctx.closed) return; // server ถูกปิด/ดับ ปล่อยสถานะไว้ให้กู้ตอนเริ่มใหม่
      if (res.conversationId) { store.updateJob(id, { conversation_id: res.conversationId }); store.addConversationId(res.conversationId); }

      if (res.timedOut) return fail(id, 'timeout', MSG.timeout);
      if (res.status !== 'SUCCESS') {
        const raw = res.error || 'ไม่ทราบสาเหตุ';
        if (QUOTA_RE.test(raw)) return fail(id, 'quota', MSG.quota);
        return fail(id, describeError(raw, { secrets }), MSG.failed(describeError(raw, { secrets })));
      }

      // สำเร็จ: ทำความสะอาด + ย่อถ้ายาว + ต่อลิงก์ผลงาน
      const dir = path.join(cfg.workspaceDir, 'public', token);
      const hasArtifact = fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
      const url = hasArtifact ? `${cfg.publicBaseUrl}/s/${token}/` : '';
      const convId = res.conversationId || store.getState('conversation_id') || undefined;
      const shorten = async () => {
        const r = await runAgy(cfg, {
          prompt: 'ช่วยย่อคำตอบก่อนหน้าให้สั้นลง ไม่เกิน 700 ตัวอักษร ตอบเป็นข้อความธรรมดาล้วน ไม่ใช้ markdown',
          conversation: convId, timeoutMs: cfg.jobTimeoutMs, children,
        });
        return r.status === 'SUCCESS' ? r.response : '';
      };
      const fin = await finalize(res.response || 'เรียบร้อยค่ะ', { shorten, maxLen: 1000 - (url ? url.length + 1 : 0) });
      if (ctx.closed) return;
      const text = url ? `${fin.text}\n${url}` : fin.text;
      if (hasArtifact) {
        store.run('INSERT OR IGNORE INTO artifacts(token,job_id,title,created_at) VALUES (?,?,?,?)', token, id, (req.text || '').slice(0, 60), Date.now());
        store.updateJob(id, { artifact_token: token });
      }
      store.updateJob(id, { status: 'done', finished_at: Date.now() });
      say(text, id);
    } catch (e) {
      clearInterval(timer);
      if (ctx.closed) return;
      log('runner error: ' + e.message);
      await fail(id, e.message, MSG.failed(describeError(e.message, { secrets }))).catch(() => {});
    }
  }

  async function fail(id, error, text) {
    store.updateJob(id, { status: 'failed', error: String(error).slice(0, 300), finished_at: Date.now() });
    say(text, id);
  }

  return { runJob, MSG, killTree };
}
