# RELEASE — v0.1.0 (เดโมวันเดียว)

วันที่: 2026-12-04

## Checklist
- [x] Intent, REQUIREMENTS, DESIGN ผ่านการอนุมัติ
- [x] `npm test` 145/145 ผ่าน
- [x] `npm run trace` [AUTO] 110/110 มี test
- [x] live กับ agy จริง D1–D4 ผ่าน (D2/D3 ผ่าน tunnel จริง)
- [x] OQ-11 (เครือข่ายมือถือ) และ OQ-12 (หลายคนพร้อมกัน) ผู้ใช้ทดสอบแล้ว ผ่าน
- [x] ข้อ [HUMAN] ที่ตรวจได้จากการใช้งานจริง ผู้ใช้ยืนยันผ่านหมด
- [x] ผู้ใช้รับรองการเปลี่ยนแปลงตอน Implement (AC-FR-17.3, rate limit 60/10 วินาที)
- [x] ไม่มี secret ใน git (`.env`, `live/` อยู่ใน .gitignore)

## ข้อจำกัดที่ยอมรับ
- Quick tunnel ได้ URL ใหม่ทุกครั้งที่รัน ต้องเปิดค้างตลอดเดโมและแชร์ QR จาก `/share`
- agy จำกัดโฟลเดอร์ไม่ได้ (R-2)
- ข้อ [HUMAN] ด้านคุณภาพคำตอบและการซ้อมเดโมบางข้อ ผู้ใช้จะซ้อมเอง

## วิธีรัน
1. `npm start` (ตั้ง `PORT`, `PUBLIC_BASE_URL` ใน `.env`)
2. `cloudflared tunnel --url http://127.0.0.1:8787` แล้วนำ URL ใส่ `PUBLIC_BASE_URL`
3. เปิด `/share` ขึ้นจอให้ผู้ฟังสแกน QR
