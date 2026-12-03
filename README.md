# พี่ส้ม (PiSom)

AI agent ที่อยู่ในแชทกลุ่ม เรียกใช้ด้วยการพิมพ์คุยปกติ เช่น "ส้ม ช่วยสรุปแชทหน่อย" พี่ส้มทำงานต่อให้: สรุปแชท สร้างเว็บ ทำสไลด์ ค้นข้อมูลพร้อมลิงก์ต้นทาง

หน้าแชทเป็นเว็บที่หน้าตาและการใช้งานคล้าย LINE ผู้ฟังเข้าผ่านลิงก์หรือ QR ใส่แค่ชื่อก็คุยได้ ไม่ต้องสมัครสมาชิก สร้างขึ้นสำหรับเดโมวันเดียว

## ความสามารถ
- แชทกลุ่มเรียลไทม์: ข้อความ รูป สติกเกอร์ อีโมจิ @mention ตอบกลับ ยกเลิกข้อความ และ "อ่านแล้ว N"
- พี่ส้มรู้ว่าถูกเรียกเมื่อไร: คำว่า "ส้ม", @พี่ส้ม หรือตอบกลับข้อความของพี่ส้ม แล้วมี AI ตรวจซ้ำกรณีกำกวม
- รันงาน AI ได้พร้อมกัน 3 งาน รอคิวได้ 5 งาน และ 1 คนมีงานค้างได้ 1 งาน
- ผลงานที่พี่ส้มสร้างเปิดได้ผ่านลิงก์สาธารณะ
- ใช้ผ่านอินเทอร์เน็ตด้วย Cloudflare quick tunnel มีหน้า `/share` แสดงลิงก์และ QR

## สิ่งที่ต้องมี
- Node.js 22 ขึ้นไป (ใช้ `node:sqlite`)
- `agy` (Antigravity CLI) ติดตั้งและล็อกอินแล้ว คำสั่ง `agy` ต้องเรียกได้
- `cloudflared` ถ้าต้องการให้คนนอกเครื่องเข้า: `winget install Cloudflare.cloudflared`

## เริ่มใช้งาน
```powershell
npm install
npm run demo
```
`npm run demo` เปิด tunnel และ server พร้อมกัน แล้วแสดง URL สาธารณะ เปิด `<URL>/share` ขึ้นจอให้ผู้ฟังสแกน QR

URL ของ quick tunnel เปลี่ยนทุกครั้งที่รัน ต้องเปิดค้างไว้ตลอดเดโม

ใช้เฉพาะในเครื่อง (ไม่ต้องมี tunnel): `npm start` แล้วเปิด http://127.0.0.1:8787/

## ตั้งค่า
คัดลอก `.env.example` เป็น `.env` (ไม่เข้า git)

| ตัวแปร | ความหมาย | ค่าเริ่มต้น |
|---|---|---|
| `PORT` | พอร์ตของ server (ฟังที่ 127.0.0.1) | `8787` |
| `PUBLIC_BASE_URL` | URL สาธารณะ ใช้สร้างลิงก์และ QR (`npm run demo` ตั้งให้เอง) | `http://127.0.0.1:<PORT>` |
| `LIVE_DIR` | ที่เก็บข้อมูลที่เกิดจากการใช้งานจริง | `./live` |

## ทดสอบ
| คำสั่ง | ทำอะไร |
|---|---|
| `npm test` | test ทั้งหมดด้วย agy ปลอมและ client ปลอม (ไม่ต้องมี agy) |
| `npm run test:live` | test กับ agy จริง ฉาก D2/D3 ต้องตั้ง `PUBLIC_BASE_URL` และ `PORT` ให้ตรง tunnel |
| `npm run trace` | ตรวจว่า AC แบบ [AUTO] ทุกข้อมี test |

## ลบข้อมูลหลังเดโม
```powershell
npm run purge
```
ให้หยุด server ก่อน คำสั่งนี้ลบข้อความ รูป ผลงาน และ conversation ของ agy ที่บอทสร้าง (ไม่แตะของคุณ) พร้อมรายงานสิ่งที่ลบ ไฟล์ที่ agent เขียนนอก `live/` ต้องตรวจเอง และอย่าลืมหยุด tunnel

## ข้อควรรู้
- ข้อความและรูปในกลุ่มถูกเก็บและส่งให้ AI จนกว่าจะจบเดโม ควรแจ้งผู้เข้าร่วม
- agy จำกัดโฟลเดอร์ที่เขียนไม่ได้ ผลงานของพี่ส้มอาจเขียนนอกโฟลเดอร์ทำงานได้ (ข้อจำกัด R-2)
- ใครมีลิงก์ก็เข้ากลุ่มได้ ไม่มีรหัสผ่าน ใช้เฉพาะเดโมและปิด tunnel เมื่อจบ

## โครงสร้าง
```
src/    server (hub = WebSocket, http, queue, runner, store ฯลฯ)
ui/     หน้าเว็บแชท (vanilla JS ไม่มี build)
prompts/ system prompt และตัวตรวจ trigger
test/   unit, integration, agy-real (live)
tools/  สคริปต์ช่วย (demo, check_agy)
docs/   เอกสารตาม development cycle
```

## เอกสาร
โปรเจกต์ทำตาม cycle `Intent + Spec → Design → Test → Implement → Verify → Release` (ดู [CLAUDE.md](CLAUDE.md))

- [Intent](docs/Intent.md) เป้าหมายและขอบเขต
- [REQUIREMENTS](docs/REQUIREMENTS.md) ข้อกำหนดและ acceptance criteria
- [DESIGN](docs/DESIGN.md) การออกแบบและโปรโตคอล
- [VERIFY](docs/VERIFY.md) ผลการตรวจ
- [RELEASE](docs/RELEASE.md) checklist และวิธีรันเดโม
