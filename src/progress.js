// DEC-07: ข้อความความคืบหน้าสร้างจากชื่อ tool ใน stream
const MAP = [
  [/search_web|search/, 'กำลังค้นข้อมูลบนเว็บอยู่ค่ะ'],
  [/read_url|open_browser|browser|fetch/, 'กำลังเปิดอ่านหน้าเว็บอยู่ค่ะ'],
  [/write|replace|edit|create/, 'กำลังเขียนไฟล์งานอยู่ค่ะ'],
  [/run_command|command/, 'กำลังรันคำสั่งเพื่อทำงานอยู่ค่ะ'],
  [/view_file|list_dir|grep|find/, 'กำลังอ่านข้อมูลที่เกี่ยวข้องอยู่ค่ะ'],
  [/generate_image/, 'กำลังสร้างรูปอยู่ค่ะ'],
];

export function progressText(tool) {
  for (const [re, text] of MAP) if (re.test(tool ?? '')) return text;
  return 'ยังทำอยู่นะคะ รออีกนิดค่ะ';
}
