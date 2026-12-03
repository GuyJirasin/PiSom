// FR-10 ชั้นแรก: ไม่ใช้ AI
// คืน 'direct' (@mention หรือ reply ข้อความบอท) | 'candidate' (มีคำว่า ส้ม → ต้องผ่านชั้น 2) | 'none'
export function layer1(msg, ctx = {}) {
  if (msg.mentionsBot) return 'direct';
  if (msg.quotedMessageId && ctx.botMessageIds?.has(msg.quotedMessageId)) return 'direct';
  if ((msg.text ?? '').includes('ส้ม')) return 'candidate';
  return 'none';
}

/** กฎสำรองเมื่อชั้น 2 ใช้ไม่ได้ (DEC-15): ขึ้นต้นด้วย "ส้ม"/"พี่ส้ม" และไม่ใช่คำประสม เช่น ส้มตำ */
export function fallbackCalled(text) {
  return /^\s*(พี่)?ส้ม(?![฀-๿])/.test(text ?? '') || /^\s*(พี่)?ส้ม(ครับ|ค่ะ|คะ|จ๋า|นะ)/.test(text ?? '');
}
