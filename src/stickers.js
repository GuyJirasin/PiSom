// สติกเกอร์ชุดเล็ก (A-7, DEC-22): วาดเป็น emoji ขนาดใหญ่ ไม่ใช้ภาพภายนอก
export const STICKERS = [
  { id: 'happy', name: 'ดีใจ', emoji: '😄' },
  { id: 'love', name: 'รักเลย', emoji: '🥰' },
  { id: 'laugh', name: 'ขำก๊าก', emoji: '🤣' },
  { id: 'ok', name: 'โอเค', emoji: '👌' },
  { id: 'thanks', name: 'ขอบคุณ', emoji: '🙏' },
  { id: 'sad', name: 'เศร้า', emoji: '😢' },
  { id: 'angry', name: 'โกรธ', emoji: '😡' },
  { id: 'sleepy', name: 'ง่วง', emoji: '😴' },
  { id: 'hungry', name: 'หิวแล้ว', emoji: '🤤' },
  { id: 'cheer', name: 'สู้ๆ', emoji: '💪' },
  { id: 'party', name: 'ฉลอง', emoji: '🎉' },
  { id: 'think', name: 'คิดอยู่', emoji: '🤔' },
];
export const stickerById = (id) => STICKERS.find((s) => s.id === id);
