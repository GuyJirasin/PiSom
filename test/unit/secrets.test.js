// NFR-03.1: secret ไม่อยู่ใน git และไฟล์เก็บ secret อยู่ใน ignore list
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });

test('AC-NFR-03.1 .gitignore มี .env และ live/ และ git ไม่ติดตามไฟล์เหล่านั้น', () => {
  const gi = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());
  assert.ok(gi.includes('.env'), '.gitignore ต้องมี .env');
  assert.ok(gi.some((l) => l === 'live/' || l === '/live/' || l === 'live'), '.gitignore ต้องมี live/');
  const tracked = git('ls-files').split('\n');
  assert.ok(!tracked.includes('.env'));
  assert.ok(!tracked.some((f) => f.startsWith('live/')));
});

test('AC-NFR-03.1 ไม่พบ secret จริง (ค่าใน .env) ในไฟล์ที่ git ติดตาม และ .env.example ไม่มีค่าจริง', () => {
  assert.ok(fs.existsSync(path.join(root, '.env.example')), 'ต้องมี .env.example');
  const envPath = path.join(root, '.env');
  if (fs.existsSync(envPath)) {
    const secrets = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
      .map((l) => l.match(/^\s*[A-Z_]*(SECRET|TOKEN|KEY)[A-Z_]*\s*=\s*(.+)$/)?.[2]?.trim()).filter((v) => v && v.length >= 8);
    for (const s of secrets) {
      let hit = '';
      try { hit = git('grep', '-F', '-l', '--', s); } catch { /* exit 1 = ไม่พบ */ }
      assert.equal(hit.trim(), '', 'พบ secret ในไฟล์: ' + hit);
    }
  }
  const ex = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const l of ex.split(/\r?\n/)) {
    const v = l.match(/^[A-Z_]*(SECRET|TOKEN|KEY)[A-Z_]*\s*=\s*(.*)$/)?.[2]?.trim();
    if (v) assert.match(v, /^(<.*>|your-.*|changeme|xxx+)$/i, '.env.example ต้องไม่ใส่ค่าจริง: ' + l);
  }
});
