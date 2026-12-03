// อ่านค่าตั้งต้นจาก env (DESIGN §10.3)
import os from 'node:os';
import path from 'node:path';

export const JOIN_NOTICE =
  'สวัสดีค่ะ พี่ส้มเข้ากลุ่มแล้วนะคะ ขอแจ้งให้ทุกคนทราบว่าข้อความและรูปภาพในกลุ่มนี้จะถูกเก็บไว้ ' +
  'และถูกส่งให้ AI อ่านเพื่อใช้เป็นบริบทในการช่วยงาน จนกว่าจะจบการเดโม หลังจากนั้นจะลบทั้งหมดค่ะ';

export function loadConfig(env = process.env) {
  const num = (k, d) => (env[k] !== undefined && env[k] !== '' ? Number(env[k]) : d);
  const liveDir = path.resolve(env.LIVE_DIR || './live');
  let agyArgs = [];
  if (env.AGY_ARGS) agyArgs = JSON.parse(env.AGY_ARGS);
  return {
    env,
    port: num('PORT', 8787),
    liveDir,
    workspaceDir: path.join(liveDir, 'workspace'),
    logDir: path.join(liveDir, 'logs'),
    dbFile: path.join(liveDir, 'store.sqlite'),
    groupId: env.TARGET_GROUP_ID || '',
    channelSecret: env.LINE_CHANNEL_SECRET || '',
    channelToken: env.LINE_CHANNEL_ACCESS_TOKEN || '',
    lineApiBase: (env.LINE_API_BASE || 'https://api.line.me').replace(/\/$/, ''),
    lineDataBase: (env.LINE_API_BASE || 'https://api-data.line.me').replace(/\/$/, ''),
    publicBaseUrl: (env.PUBLIC_BASE_URL || `http://127.0.0.1:${num('PORT', 8787)}`).replace(/\/$/, ''),
    agyBin: env.AGY_BIN || 'agy',
    agyArgs,
    agyHome: env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli'),
    jobTimeoutMs: num('JOB_TIMEOUT_MS', 600_000),
    progressFirstMs: num('PROGRESS_FIRST_MS', 30_000),
    progressGapMs: num('PROGRESS_GAP_MS', 60_000),
    outboxRetryMs: num('OUTBOX_RETRY_MS', 15_000),
    outboxMaxMs: num('OUTBOX_MAX_MS', 600_000),
    classifierTimeoutMs: num('CLASSIFIER_TIMEOUT_MS', 20_000),
    classifierPrewarm: env.CLASSIFIER_PREWARM !== '0',
    queueMax: num('QUEUE_MAX', 3),
  };
}
