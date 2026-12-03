// ตรวจ traceability: ทุก AC ที่ติดป้าย [AUTO] ใน REQUIREMENTS.md ต้องมี test อย่างน้อย 1 ข้อที่ชื่อมีรหัส AC นั้น
// และรหัส AC ที่อยู่ในชื่อ test ต้องมีจริงใน REQUIREMENTS.md  ใช้ --write เพื่อเติมคอลัมน์ Test ในตารางส่วนที่ 8
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const reqPath = path.join(root, 'docs', 'REQUIREMENTS.md');
const req = fs.readFileSync(reqPath, 'utf8');

// 1) AC ทั้งหมดและป้ายของมัน
const acs = new Map(); // id -> 'AUTO' | 'HUMAN'
for (const line of req.split('\n')) {
  const m = line.match(/^\|\s*(AC-(?:FR|NFR)-\d+\.\d+)\s*\|\s*\[(AUTO|HUMAN)\]/);
  if (m) acs.set(m[1], m[2]);
}

// 2) รหัส AC ที่อยู่ในชื่อ test  รองรับ "AC-FR-04.3 / AC-FR-23.1" และ "AC-FR-24.1 / 24.2 / 24.3"
function idsInTitle(title) {
  // รูปแบบ: "AC-FR-04.3 / AC-FR-23.1" หรือย่อเป็น "AC-FR-24.1 / 24.2 / 24.3" (ตัวเลขหน้าจุดคือเลข FR)
  const out = [];
  const re = /AC-(FR|NFR)-(\d+)\.(\d+)((?:\s*\/\s*(?:AC-(?:FR|NFR)-)?\d+\.\d+)*)/g;
  let m;
  while ((m = re.exec(title))) {
    out.push(`AC-${m[1]}-${m[2]}.${m[3]}`);
    let kind = m[1];
    for (const tok of m[4].split('/').map((x) => x.trim()).filter(Boolean)) {
      const t = tok.match(/^(?:AC-(FR|NFR)-)?(\d+)\.(\d+)$/);
      if (t) { kind = t[1] ?? kind; out.push(`AC-${kind}-${t[2]}.${t[3]}`); }
    }
  }
  return out;
}

const covered = new Map(); // ac -> Set(file)
const unknown = [];
for (const dir of ['unit', 'integration', 'agy-real']) {
  const d = path.join(root, 'test', dir);
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.test.js'))) {
    const src = fs.readFileSync(path.join(d, f), 'utf8');
    for (const m of src.matchAll(/\btest\(\s*(?:`([^`]*)`|'((?:[^'\\]|\\.)*)'|"([^"]*)")/g)) {
      const title = m[1] ?? m[2] ?? m[3];
      for (const id of idsInTitle(title)) {
        if (!acs.has(id)) { unknown.push(`${dir}/${f}: ${id}`); continue; }
        if (!covered.has(id)) covered.set(id, new Set());
        covered.get(id).add(`${dir}/${f.replace('.test.js', '')}`);
      }
    }
  }
}

const autoAcs = [...acs].filter(([, v]) => v === 'AUTO').map(([k]) => k);
const missing = autoAcs.filter((id) => !covered.has(id));
console.log(`AC ทั้งหมด ${acs.size} ข้อ: [AUTO] ${autoAcs.length}, [HUMAN] ${acs.size - autoAcs.length}`);
console.log(`[AUTO] ที่มี test แล้ว ${autoAcs.length - missing.length}/${autoAcs.length}`);
if (missing.length) console.log('ยังไม่มี test:', missing.join(', '));
if (unknown.length) console.log('รหัส AC ในชื่อ test ที่ไม่มีใน REQUIREMENTS:', unknown.join(', '));

// 3) เติมคอลัมน์ Test ของตารางส่วนที่ 8
if (process.argv.includes('--write')) {
  const expand = (cell) => {
    const out = [];
    for (const m of cell.matchAll(/AC-((?:FR|NFR)-\d+)\.(\d+)(?:-(\d+)\.(\d+))?/g)) {
      const a = Number(m[2]), b = m[4] ? Number(m[4]) : a;
      for (let i = a; i <= b; i++) out.push(`AC-${m[1]}.${i}`);
    }
    return out;
  };
  const lines = req.split('\n');
  const s = lines.findIndex((l) => l.startsWith('## 8.'));
  const e = lines.findIndex((l, i) => i > s && l.startsWith('## 9.'));
  for (let i = s; i < e; i++) {
    const cells = lines[i].split('|');
    if (cells.length !== 6 || /^[\s-]*$/.test(cells[1]) || cells[1].includes('Intent')) continue;
    const ids = expand(cells[3]).filter((id) => acs.has(id));
    const files = new Set(); let human = 0;
    for (const id of ids) { if (acs.get(id) === 'HUMAN') human++; else covered.get(id)?.forEach((f) => files.add(f)); }
    const parts = [...files].sort();
    if (human) parts.push(`[HUMAN] ${human} ข้อ`);
    cells[4] = ' ' + parts.join(', ') + ' ';
    lines[i] = cells.join('|');
  }
  fs.writeFileSync(reqPath, lines.join('\n'));
  console.log('เติมคอลัมน์ Test ใน docs/REQUIREMENTS.md แล้ว');
}
process.exit(missing.length || unknown.length ? 1 : 0);
