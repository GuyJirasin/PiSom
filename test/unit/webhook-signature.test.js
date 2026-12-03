// FR-07 ระดับหน่วย: ตรวจ x-line-signature = base64(HMAC-SHA256(rawBody, channelSecret))
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.js';
import { sign, TEST_SECRET } from '../tools/fake-line.js';

test('AC-FR-07.2 signature ที่ถูกต้องผ่าน', async () => {
  const { verifySignature } = await load('webhook.js');
  const body = '{"events":[]}';
  assert.equal(verifySignature(body, TEST_SECRET, sign(body)), true);
});

test('AC-FR-07.1 signature ผิด หายไป หรือ body ถูกแก้ ต้องไม่ผ่าน', async () => {
  const { verifySignature } = await load('webhook.js');
  const body = '{"events":[]}';
  assert.equal(verifySignature(body, TEST_SECRET, sign(body, 'secret-อื่น')), false);
  assert.equal(verifySignature(body, TEST_SECRET, undefined), false);
  assert.equal(verifySignature(body, TEST_SECRET, ''), false);
  assert.equal(verifySignature(body + ' ', TEST_SECRET, sign(body)), false);
});
