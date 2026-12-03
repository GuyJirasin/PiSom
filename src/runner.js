// รันงานหนึ่งงานด้วย agy: สร้างบริบท → เรียก agy → ความคืบหน้า → ทำความสะอาดคำตอบ → ส่งผล (FR-13..22)
import fs from 'node:fs';
import path from 'node:path';
import { runAgy, killTree } from './agy.js';
import { buildPrompt, renderChatDay, bangkokDay, dayRange } from './context.js';
import { finalize, describeError } from './sanitize.js';
import { progressText } from './progress.js';
import { newToken } from './web.js';
import { MSG } from './messages.js';

const QUOTA_RE = /quota|RESOURCE_EXHAUSTED|rate.?limit|\b429\b|โควตา/i;
const CONV_RE = /conversation|not found|resume|no such/i;

export { MSG };

export function createRunner({ cfg, store, say: sayRaw, log, children, ctx, slots, secrets = [] }) {
  const say = (text, replyTo) => sayRaw(text, { replyTo });

  function artifactList() {
    return store.all('SELECT * FROM artifacts ORDER BY created_at').map((a) => ({ token: a.token, title: a.title, url: `${cfg.publicBaseUrl}/s/${a.token}/` }));
  }

  async function prepare(job, req) {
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

  async function runWithFallback(job, req, slot, prompt, onEvent) {
    const key = `conv_slot_${slot}`;
    let conversation = store.getState(key) || undefined;
    let res = await runAgy(cfg, { prompt, conversation, onEvent, timeoutMs: cfg.jobTimeoutMs, children });
    if (conversation && !res.timedOut && res.status !== 'SUCCESS' && (!res.sawInit || CONV_RE.test(res.error))) {
      store.setState(key, '');
      if (!ctx.closed) say(MSG.newConversation, req.messageId);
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
    const slot = slots.acquire() ?? 0;
    const key = `conv_slot_${slot}`;
    store.updateJob(id, { slot });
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
        say(progressText(lastTool), req.messageId);
      };
      timer = setInterval(maybeProgress, Math.max(50, Math.min(1000, cfg.progressGapMs / 3)));

      const res = await runWithFallback(row, req, slot, prompt, (e) => {
        if (e.event === 'init' && e.conversationId) {
          store.setState(key, e.conversationId);
          store.addConversationId(e.conversationId);
          store.updateJob(id, { conversation_id: e.conversationId });
        }
        if (e.event === 'step_update' && e.stepType === 'tool' && e.tool) { lastTool = e.tool; maybeProgress(); }
      });
      clearInterval(timer);
      if (ctx.closed) return; // server ถูกปิด/ดับ ปล่อยสถานะไว้ให้กู้ตอนเริ่มใหม่
      if (res.conversationId) { store.updateJob(id, { conversation_id: res.conversationId }); store.addConversationId(res.conversationId); }

      if (res.timedOut) return fail(id, req, 'timeout', MSG.timeout);
      if (res.status !== 'SUCCESS') {
        const raw = res.error || 'ไม่ทราบสาเหตุ';
        if (QUOTA_RE.test(raw)) return fail(id, req, 'quota', MSG.quota);
        return fail(id, req, describeError(raw, { secrets }), MSG.failed(describeError(raw, { secrets })));
      }

      // สำเร็จ: ทำความสะอาด + ย่อถ้ายาว + ต่อลิงก์ผลงาน
      const dir = path.join(cfg.workspaceDir, 'public', token);
      const hasArtifact = fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
      const url = hasArtifact ? `${cfg.publicBaseUrl}/s/${token}/` : '';
      const convId = res.conversationId || store.getState(key) || undefined;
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
      say(text, req.messageId);
    } catch (e) {
      clearInterval(timer);
      if (ctx.closed) return;
      log('runner error: ' + e.message);
      await fail(id, req, e.message, MSG.failed(describeError(e.message, { secrets }))).catch(() => {});
    } finally {
      slots.release(slot);
    }
  }

  async function fail(id, req, error, text) {
    store.updateJob(id, { status: 'failed', error: String(error).slice(0, 300), finished_at: Date.now() });
    say(text, req.messageId);
  }

  return { runJob, MSG, killTree };
}
