// FR-10 ชั้นแรก: ไม่ใช้ AI  msg = { text, mentions: [ชื่อ], replyTo: id ข้อความที่ตอบ }
// คืน 'direct' (mention พี่ส้ม หรือ reply ข้อความพี่ส้ม) | 'candidate' (มีคำว่า ส้ม → ต้องผ่านชั้น 2) | 'none'
export function layer1(msg, ctx = {}) {
  if (msg.mentions?.includes('พี่ส้ม')) return 'direct';
  if (msg.replyTo && ctx.botMessageIds?.has(msg.replyTo)) return 'direct';
  if ((msg.text ?? '').includes('ส้ม')) return 'candidate';
  return 'none';
}

/** กฎสำรองเมื่อชั้น 2 ใช้ไม่ได้ (DEC-18): ขึ้นต้นด้วย "ส้ม"/"พี่ส้ม" และไม่ใช่คำประสม เช่น ส้มตำ */
export function fallbackCalled(text) {
  return /^\s*(พี่)?ส้ม(?![฀-๿])/.test(text ?? '') || /^\s*(พี่)?ส้ม(ครับ|ค่ะ|คะ|จ๋า|นะ)/.test(text ?? '');
}
