// FR-18: ทีละงาน FIFO ความจุรวมงานที่กำลังทำ (DEC-18)
export function createQueue({ max = 3, runJob }) {
  const items = [];
  let running = false;

  async function kick() {
    if (running || items.length === 0) return;
    running = true;
    const job = items[0];
    try { await runJob(job); } catch { /* runJob ต้องจัดการ error เอง แต่ห้ามให้คิวค้าง */ }
    items.shift();
    running = false;
    kick();
  }

  return {
    submit(job) {
      if (items.length >= max) return { accepted: false, position: 0 };
      items.push(job);
      const position = items.length;
      setImmediate(kick);
      return { accepted: true, position };
    },
    size: () => items.length,
  };
}
