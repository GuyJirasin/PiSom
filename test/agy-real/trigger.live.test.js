// FR-11.1 / 11.2: ชั้น 2 ด้วย agy จริง ตรวจเฉพาะ "เงียบหรือไม่เงียบ" ครบทุกข้อความ N/N รอบ (ค่าเริ่มต้น 3/3)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, sleep, waitFor } from '../helpers/harness.js';
import { startLive, fixture, ROUNDS } from '../helpers/live.js';

const cases = fixture('trigger-cases.json');

test(`AC-FR-11.1 ข้อความที่มีคำว่า ส้ม แต่ไม่ได้หมายถึงบอท → ไม่มีข้อความเข้ากลุ่ม ครบทุกข้อความ ${ROUNDS}/${ROUNDS} รอบ`, async () => {
  const h = await startLive();
  try {
    for (let round = 1; round <= ROUNDS; round++) {
      for (const text of cases.notAddressed) {
        const before = h.line.sent.length, jobs = h.jobs().length;
        await h.text(text);
        await sleep(28_000); // ชั้น 2 หมดเวลา 20 วินาที + เผื่อ
        assert.equal(h.line.sent.length, before, `รอบ ${round}: บอทตอบทั้งที่ไม่ได้ถูกเรียก: "${text}"`);
        assert.equal(h.jobs().length, jobs, `รอบ ${round}: เกิดงานทั้งที่ไม่ได้ถูกเรียก: "${text}"`);
      }
    }
  } finally { await cleanup(h); }
});

test(`AC-FR-11.2 ข้อความที่หมายถึงบอท → มีข้อความตอบเข้ากลุ่ม ครบทุกข้อความ ${ROUNDS}/${ROUNDS} รอบ`, async () => {
  const h = await startLive();
  try {
    for (let round = 1; round <= ROUNDS; round++) {
      for (const text of cases.addressed) {
        const before = h.line.sent.length, jobs = h.jobs().length;
        await h.text(text);
        await waitFor(() => h.line.sent.length > before, { timeout: 40_000, what: `บอทตอบรอบ ${round}: "${text}"` });
        await waitFor(() => h.jobs().length > jobs && ['done', 'failed'].includes(h.jobs().at(-1).status), { timeout: 11 * 60_000, step: 500, what: 'งานจบ' });
      }
    }
  } finally { await cleanup(h); }
});
