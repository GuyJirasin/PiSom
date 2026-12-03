// สล็อต conversation (DEC-06): ไม่มีสองงานใช้สล็อตเดียวกันพร้อมกัน
export function createSlots(n) {
  const used = new Set();
  return {
    acquire() { for (let i = 0; i < n; i++) if (!used.has(i)) { used.add(i); return i; } return null; },
    release(i) { used.delete(i); },
  };
}
