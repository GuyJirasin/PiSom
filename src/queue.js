// FR-18: รันพร้อมกัน maxRun งาน รอได้ maxWait งาน และสมาชิก 1 คนมีงานค้างได้ 1 งาน (FIFO)
// submit({owner,...}) → { accepted, position, reason } position 0 = เริ่มทันที
export function createQueue({ maxRun = 3, maxWait = 5, runJob }) {
  const waiting = [];
  const owners = new Set();
  let running = 0;

  async function start(job) {
    try { await runJob(job); } catch { /* runJob ต้องจัดการ error เอง แต่ห้ามให้คิวค้าง */ }
    running--;
    owners.delete(job.owner);
    const next = waiting.shift();
    if (next) { running++; start(next); }
  }

  return {
    submit(job) {
      if (job.owner !== undefined && owners.has(job.owner)) return { accepted: false, position: 0, reason: 'owner_busy' };
      if (running >= maxRun && waiting.length >= maxWait) return { accepted: false, position: 0, reason: 'full' };
      if (job.owner !== undefined) owners.add(job.owner);
      if (running < maxRun) { running++; setImmediate(() => start(job)); return { accepted: true, position: 0 }; }
      waiting.push(job);
      return { accepted: true, position: waiting.length };
    },
    size: () => running + waiting.length,
  };
}
