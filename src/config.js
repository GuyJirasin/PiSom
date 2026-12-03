// อ่านค่าตั้งต้นจาก env (DESIGN §12.2)
import os from 'node:os';
import path from 'node:path';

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
    publicBaseUrl: (env.PUBLIC_BASE_URL || `http://127.0.0.1:${num('PORT', 8787)}`).replace(/\/$/, ''),
    agyBin: env.AGY_BIN || 'agy',
    agyArgs,
    agyHome: env.AGY_HOME || path.join(os.homedir(), '.gemini', 'antigravity-cli'),
    jobTimeoutMs: num('JOB_TIMEOUT_MS', 600_000),
    progressFirstMs: num('PROGRESS_FIRST_MS', 30_000),
    progressGapMs: num('PROGRESS_GAP_MS', 60_000),
    classifierTimeoutMs: num('CLASSIFIER_TIMEOUT_MS', 20_000),
    classifierPrewarm: env.CLASSIFIER_PREWARM !== '0',
    maxConcurrent: num('MAX_CONCURRENT', 3),
    queueWaitMax: num('QUEUE_WAIT_MAX', 5),
    ackDelayMs: num('ACK_DELAY_MS', 10_000), // FR-14: ตอบรับอัตโนมัติถ้า AI ยังไม่ตอบภายในเวลานี้
    uploadMaxBytes: 10 * 1024 * 1024,
    textMaxLen: 2000,
    rateLimit: { count: 60, windowMs: 10_000 },
  };
}
