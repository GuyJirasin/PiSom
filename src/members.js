// FR-06, FR-36: กฎตั้งชื่อ และการนับ "อ่านแล้ว"
export const BOT_NAME = 'พี่ส้ม';
export const BOT_ID = 'bot';
export const NAME_MAX = 30;

export function validateName(name) {
  if (typeof name !== 'string') return { ok: false, reason: 'ต้องใส่ชื่อ' };
  const n = name.trim();
  if (!n) return { ok: false, reason: 'ชื่อห้ามว่าง' };
  if ([...n].length > NAME_MAX) return { ok: false, reason: `ชื่อยาวเกิน ${NAME_MAX} ตัวอักษร` };
  if (n === BOT_NAME) return { ok: false, reason: 'ชื่อนี้สงวนไว้สำหรับพี่ส้ม' };
  return { ok: true, name: n };
}

/** ชื่อซ้ำให้ต่อเลข: "แอน" → "แอน 2" → "แอน 3" */
export function pickName(wanted, taken) {
  const set = new Set([...taken, BOT_NAME]);
  if (!set.has(wanted)) return wanted;
  for (let i = 2; ; i++) if (!set.has(`${wanted} ${i}`)) return `${wanted} ${i}`;
}

/** จำนวนสมาชิกที่อ่านถึงข้อความนี้แล้ว (ไม่นับผู้ส่ง) */
export function readCount(msg, members) {
  return members.filter((m) => m.clientId !== msg.senderId && m.clientId !== BOT_ID && m.readUpto >= msg.seq).length;
}
