# DESIGN: พี่ส้ม

สถานะ: **ร่างรอคนเลือกแบบ/อนุมัติ (ขั้น 2 รอบใหม่ เว็บแชทจำลอง)** · อ้างอิง: [Intent.md](Intent.md), [REQUIREMENTS.md](REQUIREMENTS.md)

เอกสารนี้บอกว่า **ทำด้วยอะไรและแบ่งอย่างไร** เพื่อให้ FR/NFR ใน REQUIREMENTS.md ทำได้จริง ทุกการตัดสินใจมีรหัส `DEC-nn` ฉบับ LINE เดิมอยู่ใน git commit `bc95356`

ตัวเลขเวลาที่ปรากฏ (เช่น 8 วินาที) มาจากการทดลองตัวอย่างน้อย (2026-12-04) ใช้เป็นแนวโน้ม ข้อที่ยังไม่ยืนยันอยู่ในส่วนที่ 11

## 1. ผลการทดลองที่ใช้ตัดสินใจ (OQ-9, OQ-10, OQ-12)

| คำถาม | ทดลอง | ผล | ผลต่อ design |
|---|---|---|---|
| OQ-10 `--sandbox` จำกัดโฟลเดอร์ไหม | สั่ง agy เขียนไฟล์ในโฟลเดอร์ทำงาน + เขียนไฟล์นอกโฟลเดอร์ มี/ไม่มี `--sandbox` | **เขียนนอกโฟลเดอร์ได้ทั้งสองกรณี** (`--sandbox` จำกัดเฉพาะ terminal) `--add-dir` เป็นการ "เพิ่ม" โฟลเดอร์ ไม่ใช่การจำกัด | I-6.6 ทำได้แค่ระดับ prompt + ตัด secret ออกจาก env (DEC-07) ไม่มีระบบบังคับ ต้องบอกผู้ฟังตรงๆ (R-2) |
| OQ-9 3 งานบน conversation เดียว | ต่อ conversation เดิมพร้อมกัน 3 process | ไม่ crash ทุกงานสำเร็จ แต่ **ประวัติ conversation หาย** (เหลือเฉพาะของงานที่เขียนทีหลังสุด) | ไม่ให้ 2 งานใช้ conversation เดียวกันพร้อมกัน → ใช้ **สล็อต conversation 3 อัน** (DEC-06) และพึ่งบริบทจาก store เป็นหลัก |
| OQ-12 รัน 3 process พร้อมกัน | 3 งานเบาพร้อมกัน | ใช้เวลา 7–8 วินาที ต่องาน ไม่ช้ากว่างานเดี่ยวอย่างมีนัย ไม่เจอโควตา | งานหนักหลายตัวพร้อมกันยังไม่ได้วัด (ส่วนที่ 11) |
| (ขั้น Test เดิม) | agy `-p` stdin ปิด, stream-json ปกติ | ใช้ได้ | คงวิธีเรียกเดิม |

## 2. ภาพรวมสถาปัตยกรรม

```mermaid
flowchart LR
    PH[มือถือ/เบราว์เซอร์ผู้ฟัง] -- https + wss --> TUN[Cloudflare quick tunnel<br/>*.trycloudflare.com]
    TUN --> HTTP
    subgraph PC[เครื่องเดียว Windows 11]
        HTTP[http server<br/>127.0.0.1] --> PAGES[หน้าแชท /<br/>/share QR]
        HTTP --> UP[POST /upload]
        HTTP --> WEB[web /s/token/ ผลงาน]
        HTTP -- upgrade --> WSS[ws /ws<br/>hub]
        WSS --> ST[(store<br/>SQLite + รูป)]
        UP --> ST
        WSS --> TR[trigger]
        TR -- ชั้น 2 --> CL[classifier<br/>agy warm]
        TR --> Q[queue<br/>3 พร้อมกัน + รอ 5]
        Q --> RN[runner]
        CX[context] --> RN
        ST --> CX
        RN -- spawn x3 --> AGY[agy -p stream-json<br/>conversation slot]
        AGY --> WSP[live/workspace]
        WEB --> WSP
        RN --> BOT[botSay]
        BOT --> WSS
    end
```

หลักการ
- server ยืนยันการรับข้อความทันทีหลังเก็บ ไม่รอ AI (NFR-01)
- **เก็บก่อนเสมอ** แล้วค่อยตัดสินว่าจะเรียก AI ไหม (FR-01)
- พี่ส้มคือ "สมาชิกคนหนึ่ง" ที่ server ส่งข้อความในนามเอง ผ่านช่องทางเดียวกับข้อความคน (`botSay`) เพื่อให้ถูกเก็บ ถูกกระจาย และอยู่ในบริบทเหมือนกัน
- ทางเข้าเดียว (พอร์ตเดียว) ให้ tunnel ตัวเดียวรองรับ หน้าเว็บ WebSocket อัปโหลด และผลงาน (FR-39.2)
- ใช้ WebSocket ไม่ใช้ SSE เพราะ quick tunnel ไม่รองรับ SSE

## 3. การตัดสินใจหลัก

| รหัส | ตัดสินใจ | ทางเลือกที่ไม่เลือก | เหตุผล | กระทบ |
|---|---|---|---|---|
| DEC-01 | Node.js 22 (ESM) + `node:sqlite` + `node:test` ไม่มีขั้น build **เพิ่ม dependency 2 ตัว: `ws` (WebSocket) และ `qrcode` (สร้าง QR เป็น SVG)** | เขียน WebSocket/QR เอง, framework (Express ฯลฯ) | ไม่มี WebSocket ใน Node 22 ฝั่ง server; QR เขียนเองเสี่ยงและเสียเวลา; ที่เหลือใช้ `node:http` เอง | ทุกข้อ |
| DEC-02 | server ฟัง `127.0.0.1` ทางเข้าสาธารณะมาจาก tunnel เท่านั้น | เปิดพอร์ตตรง | ลดพื้นผิวโจมตี | NFR-03 |
| DEC-03 | เรียก agy ใหม่ทุกงาน: `agy -p <prompt> --output-format stream-json [--conversation <slot>] --dangerously-skip-permissions` ปิด stdin (คงจากฉบับเดิม) | process ค้างไว้ | kill ตอนเกินเวลาได้ ไม่เสีย session | FR-13, 17, 21 |
| DEC-04 | ชั้น 2 ใช้ agy warm แบบ stream-json (คงเดิม) รีสตาร์ททุก 20 ข้อความ กฎสำรองเมื่อล้ม (DEC-15) | เรียกใหม่ทุกข้อความ | warm เร็วกว่าราว 3–6 วินาที | FR-11, 14 |
| DEC-05 | **ทางเข้าสาธารณะ: Cloudflare quick tunnel** (`cloudflared tunnel --protocol http2 --url http://127.0.0.1:<port>`; ใช้ http2 (TCP) เป็นค่าเริ่มต้นเพราะบางเครือข่ายบล็อก UDP ของ QUIC; `npm run demo` เปิด tunnel + server และตั้ง `PUBLIC_BASE_URL` ให้เอง) URL สุ่มใหม่ทุกครั้ง และ DNS อาจใช้เวลาครู่หนึ่งกว่าจะเปิดได้ | ngrok ฟรี (หน้าเตือน, โควตา request) | ไม่ต้องมีบัญชี ไม่มีหน้าเตือน เหมาะกับวันเดียว แลกกับ URL เปลี่ยนทุกครั้ง (FR-28.4 บังคับให้มีขั้นตอนก่อนเดโม) | FR-39, 28 |
| DEC-06 | **สล็อต conversation 3 อัน** (`slot 0..2`): แต่ละงานจองสล็อตว่างหนึ่งอันตลอดอายุงาน ใช้ `--conversation` ของสล็อตนั้น (สล็อตที่ยังไม่มี id ให้เปิดใหม่และจำ id) ไม่มีงานสองงานใช้สล็อตเดียวกันพร้อมกัน บริบทหลักมาจาก store ทุกครั้ง (DEC-20) ไม่พึ่งความจำของ conversation | conversation เดียวร่วมกัน (ประวัติหาย ตามผลทดลอง), แยก conversation ใหม่ทุกงาน | คงความต่อเนื่องบางส่วน (ถูกจำกัดเพราะสล็อตสลับกัน) โดยไม่ชนกัน ผู้ใช้เห็นความต่อเนื่องจากบริบทแชทอยู่แล้ว (FR-21.1/21.5) | FR-18, 21 |
| DEC-07 | **ตัดสภาพแวดล้อมของ agy**: ส่ง env ให้ agy เท่าที่จำเป็น (ลบตัวแปรลับทั้งหมดของโปรเจกต์ เช่น ที่ขึ้นต้น `PISOM_SECRET_` หรืออยู่ใน `.env`) ตั้ง `cwd` เป็น `live/workspace/` และ prompt สั่งให้ทำเฉพาะในโฟลเดอร์ แต่ **ไม่มีระบบบังคับ** (ตามผลทดลอง OQ-10) | `--sandbox`, `--add-dir` (ไม่จำกัด) | agy ไม่มีกลไกจำกัดที่ใช้ได้จริง ต้องยอมรับ R-2 และบอกผู้ฟัง | FR-22, I-6.6 |
| DEC-08 | ผลงานอยู่ใน `live/workspace/public/<token>/` ที่ server สร้างให้แต่ละงาน ลิงก์ประกอบโดย server สไลด์เป็น HTML ไฟล์เดียว (คงเดิม) | ให้ agent ตั้งชื่อเอง | URL เดายาก | FR-25, 26, 28 |
| DEC-09 | ข้อความความคืบหน้า server สร้างเองจากชื่อ tool ใน stream ไม่เกิน 2 ครั้งต่องาน (คงเดิม) | ให้ agent เขียนเอง | ทดสอบอัตโนมัติได้ | FR-15 |
| DEC-10 | คำตอบสุดท้ายผ่าน `sanitize` (ลบ markdown, พาธเครื่อง, ความยาว ≤ 1,000) คงเดิม ฟองข้อความของเว็บแชทแสดงข้อความล้วน ไม่แปลง markdown | แสดง markdown | ตรงกับ AC-FR-16.2 และปลอดภัยต่อ XSS | FR-16, 30, 38.6 |
| DEC-11 | สถานะงานอยู่ใน SQLite ตอน server เริ่ม งานค้างเป็นล้ม ขอโทษ 1 ข้อความ (คงเดิม) | ทำต่อ | กันงานซ้ำ | FR-19.7 |
| DEC-12 | ยุติงานเกินเวลาด้วย timer + `taskkill /T /F` (คงเดิม) | `--print-timeout` | เชื่อถือได้กว่า | FR-17 |
| DEC-13 | ลบข้อมูลด้วย `npm run purge` ลบ `live/` (รวมรูปอัปโหลด) และเฉพาะ conversation ที่บอทสร้าง (คงเดิม) | ลบทั้งที่เก็บ agy | ที่เก็บ agy เป็นของเจ้าของเครื่อง | FR-09 |
| DEC-14 | ชุดทดสอบ: `npm test` = client ปลอม (WebSocket/HTTP) + agy ปลอม, `npm run test:live` = agy จริง | LINE/เบราว์เซอร์จริงใน `[AUTO]` | รันซ้ำได้ ผลนิ่ง | ทุก AC |
| DEC-15 | **หน้าเว็บเป็นไฟล์สถิตไฟล์เดียว** (`ui/index.html`, `ui/style.css`, `ui/app.js` ไม่มี framework, ไม่มี build; ไอคอนช่องพิมพ์เป็น SVG เส้นสีเทาสร้างด้วย DOM) เขียนด้วย vanilla JS ชุดสีและรูปแบบฟองตาม LINE | React/Vue + build | 1 วัน ไม่ต้องมีขั้น build, แก้ได้เร็ว, ตรวจ XSS ง่าย (ใช้ `textContent`) | FR-38 |
| DEC-16 | **ตัวตนผู้ใช้ = `clientId` สุ่ม** (UUID v4 เก็บใน localStorage) ใช้เป็นทั้งตัวระบุและ token ลับของ session ส่งตอน join; server จับคู่ `clientId → ชื่อ` ใน store | บัญชี/รหัสผ่าน | เข้าซ้ำได้ชื่อเดิม (FR-06.4) ปลอมเป็นคนอื่นไม่ได้นอกจากเดา UUID (FR-07) ไม่มีระบบสมัคร | FR-06, 07 |
| DEC-17 | **เลขลำดับข้อความ `seq`** (จำนวนเต็มเพิ่มต่อเนื่องที่ server กำหนด) ใช้เรียงข้อความ ใช้ดึงข้อความที่พลาดตอนเชื่อมต่อใหม่ (`since=<seq>`) และใช้เป็นฐานของ "อ่านแล้ว" | ใช้เวลา | เวลาชนกันได้ `seq` ไม่มีทางซ้ำ | FR-01.4, 32.3, 36 |

## 4. โครงโปรเจกต์

```
PiSom/
  src/
    index.js        # เริ่ม server, ประกอบโมดูล, กู้งานค้าง
    config.js       # อ่าน .env
    http.js         # เส้นทาง HTTP: หน้าแชท, /share, /upload, /s/<token>/, upgrade /ws
    hub.js          # WebSocket: join, send, unsend, read, กระจาย, catch-up, botSay
    members.js      # ชื่อ ↔ clientId, ตั้งชื่อไม่ซ้ำ, สถานะอ่าน
    store.js        # SQLite: messages, members, jobs, state, artifacts
    trigger.js      # ชั้น 1 (keyword/mention/reply)
    classifier.js   # ชั้น 2: agy warm
    queue.js        # รัน 3 พร้อมกัน รอ 5 ต่อคนละ 1 งาน
    slots.js        # จอง/คืนสล็อต conversation
    runner.js       # สั่ง agy, อ่าน stream, timeout, kill
    agy.js          # สร้างคำสั่ง/parse event, agyEnv (DEC-07)
    context.js      # prompt + chat/<วัน>.md
    sanitize.js  progress.js  web.js  purge.js  qr.js
  ui/               # index.html, app.js, style.css (หน้าแชท), share.html
  prompts/          # system.md, classifier.md
  test/             # unit/ integration/ agy-real/ fixtures/ stubs/ tools/ (fake client แทน fake-line)
  live/             # .gitignore: store.sqlite, uploads/, workspace/, logs/
```

โครงภายใต้ `live/workspace/`: `chat/YYYY-MM-DD.md`, `chat/img/<messageId>.<นามสกุล>`, `public/<token>/...`, `work/`

## 5. โมดูลและความรับผิดชอบ

| โมดูล | หน้าที่ | FR/NFR |
|---|---|---|
| http | เสิร์ฟหน้าแชทและ `/share`, `POST /upload` (ตรวจ session, ชนิด/ขนาดรูป ≤ 10 MB), `GET /s/…` ผลงาน, upgrade เป็น `/ws` | FR-02, 38, 39 |
| hub | รับ `join/send/unsend/read` ตรวจ session ก่อนทุกครั้ง, เก็บ, ยืนยัน, กระจายให้ทุก client, catch-up ตาม `seq`, `botSay` | FR-01, 05, 06, 07, 08, 32–37, NFR-01 |
| members | ตั้งชื่อ (1–30 ตัวอักษร, ห้าม "พี่ส้ม", ซ้ำต่อเลข "ชื่อ 2"), จับคู่ clientId, `read_upto` | FR-06, 36 |
| store | `messages`, `members`, `jobs`, `state`, `artifacts` | FR-01, 05, 37, NFR-02 |
| trigger | ชั้น 1: "พี่ส้ม"/"ส้ม" หรือ mention พี่ส้ม (ข้อมูล `mentions` ไม่ใช่แค่ข้อความ) หรือ reply ข้อความของพี่ส้ม | FR-10, 33.2 |
| classifier | ชั้น 2: ตัดสิน YES/NO ด้วย agy warm, กฎสำรอง DEC-15 เดิม (เปลี่ยนเป็น DEC-18) | FR-11 |
| queue | รัน 3 งานพร้อมกัน, FIFO, รอสูงสุด 5, 1 งานค้างต่อคน | FR-18 |
| slots | จองสล็อต conversation (DEC-06) เก็บ id ใน `state` | FR-21 |
| runner + agy | สั่ง agy ตามสล็อต, ความคืบหน้า, timeout, kill, ส่งผลผ่าน `botSay` โดยอ้างอิงข้อความคำสั่ง (`reply_to`) | FR-13, 15–17, 19, 22 |
| context | prompt + ไฟล์แชทรายวัน | FR-04, 22, 24 |
| sanitize / progress / web / purge | คงจากเดิม (purge เพิ่มลบ `uploads/`) | FR-09, 15, 16, 28, 30 |
| qr | สร้าง SVG ของ QR จากลิงก์เข้ากลุ่ม | FR-39.1 |
| ui | หน้าแชทแบบ LINE (ฟอง ซ้าย-ขวา อวาตาร์ เวลา เส้นแบ่งวัน ตัวเลือก emoji/สติกเกอร์ @mention เมนู reply/unsend อ่านแล้ว) | FR-33–38 |

## 6. โมเดลข้อมูล (SQLite `live/store.sqlite`)

| ตาราง | คอลัมน์หลัก | หมายเหตุ |
|---|---|---|
| `messages` | `seq` (PK autoincrement), `id` (uuid ของข้อความ), `cmid` (client message id, unique ต่อ sender), `ts`, `sender_id` (clientId หรือ `bot`), `sender_name`, `kind` (`text`/`image`/`sticker`/`system`/`bot`), `text`, `sticker_id`, `file_path`, `reply_to` (id), `mentions` (JSON รายชื่อ), `is_bot`, `unsent` (0/1) | เมื่อ unsend: ลบ `text`/ไฟล์ ตั้ง `unsent=1` เก็บแถวไว้ให้ client แสดง "ยกเลิกข้อความแล้ว" และไม่ปรากฏในบริบท agent |
| `members` | `client_id` (PK, ลับ), `name` (unique), `joined_at`, `read_upto` (seq) | ไม่มีพี่ส้มในตารางนี้ (สมาชิกพิเศษตายตัว) |
| `jobs` | `id`, `message_id`, `member`, `status` (`queued`/`running`/`done`/`failed`), `received_at`, `ack_at`, `slot`, `created_at`, `started_at`, `finished_at`, `error`, `artifact_token` | งานค้างตอนเริ่ม → `failed` |
| `state` | `key`, `value` | รายการ conversation id ของสล็อต (ให้ purge) |
| `artifacts` | `token`, `job_id`, `title`, `created_at` | รายการผลงาน |

จำนวน "อ่านแล้ว" ของข้อความ M = จำนวนสมาชิก (ไม่รวมผู้ส่งและพี่ส้ม) ที่ `read_upto >= M.seq` (คำนวณตอนส่ง ไม่เก็บซ้ำ)

## 7. โปรโตคอล

### 7.1 HTTP
| เส้นทาง | หน้าที่ |
|---|---|
| `GET /` | หน้าแชท (ไฟล์สถิต ไม่มีข้อมูลแชท) |
| `GET /share` | หน้าที่แสดงลิงก์เข้ากลุ่ม (`PUBLIC_BASE_URL`) และรูป QR (SVG) |
| `POST /upload` | header `x-client-id`, `x-cmid`, `content-type: image/*` body = ไฟล์ ตรวจ session, ชนิดจากเนื้อไฟล์ (magic bytes), ขนาด ≤ 10 MB สำเร็จแล้วสร้างข้อความชนิด `image` เหมือนการ send |
| `GET /files/<messageId>` | ส่งรูปที่อัปโหลด (ต้องมี `x-client-id` หรือ `?c=<clientId>` ที่ถูกต้อง เพราะ id ข้อความเดายาก) |
| `GET /s/<token>/…` | ผลงาน (คงเดิม) |
| `GET /ws` (upgrade) | WebSocket |

### 7.2 WebSocket (JSON ต่อข้อความ)
Client → server

| `t` | ฟิลด์ | ความหมาย |
|---|---|---|
| `join` | `clientId`, `name?`, `since?` | ครั้งแรกต้องมี `name`; กลับมาใช้ `clientId` เดิม (ไม่ต้องมี `name`) `since` = seq ล่าสุดที่มี |
| `send` | `cmid`, `kind` (`text`/`sticker`), `text`/`stickerId`, `mentions[]`, `replyTo?` | |
| `unsend` | `id` | เฉพาะเจ้าของ |
| `read` | `upTo` (seq) | |

Server → client

| `t` | ฟิลด์ |
|---|---|
| `joined` | `you`, `members[]`, `messages[]` (ทั้งหมดถ้าไม่มี `since`, ไม่งั้นเฉพาะที่ใหม่กว่า), `reads` (`seq → จำนวน`) |
| `msg` | ข้อความ (รวม echo ของผู้ส่งและข้อความพี่ส้ม/ระบบ) พร้อม `replyPreview` (≤ 100 ตัวอักษร + ชื่อ) |
| `ack` | `cmid`, `id`, `seq` |
| `unsent` | `id` |
| `reads` | `{seq: จำนวน}` เฉพาะที่เปลี่ยน |
| `error` | `code`, `message` (เช่น `bad_name`, `not_joined`, `not_owner`, `bad_sticker`, `queue_full`) |

ก่อน `join` สำเร็จ ทุก `t` อื่นถูกปฏิเสธ (`not_joined`) และไม่ส่งข้อมูลกลุ่มใดๆ (AC-FR-06.5/06.6) ข้อความจาก client **ไม่มีฟิลด์ชื่อผู้ส่ง** ชื่อมาจาก session เสมอ (AC-FR-07.1)

## 8. ลำดับการทำงานหลัก

```mermaid
sequenceDiagram
    participant C as client
    participant H as hub
    participant S as store
    participant T as trigger/classifier
    participant Q as queue
    participant R as runner
    participant A as agy
    C->>H: send {cmid, text, mentions, replyTo}
    H->>S: เก็บ (seq ใหม่)
    H-->>C: ack
    H-->>C: msg (กระจายทุก client รวมผู้ส่ง)
    H->>T: ชั้น 1 (ชั้น 2 ถ้ามีคำว่า ส้ม)
    alt เงียบ
        T-->>H: ไม่ทำอะไร
    else ถูกเรียก
        T->>Q: submit (ผู้สั่ง, ข้อความ)
        alt คิวเต็ม / ผู้สั่งมีงานค้าง
            Q-->>H: botSay ขอโทษ/ให้รอ
        else รับ
            Q-->>H: ถ้าต้องรอ: botSay ลำดับคิวทันที / ถ้าทำเลย: ตั้งตัวจับเวลาตอบรับอัตโนมัติ 10 วินาที (DEC-25) ยกเลิกถ้า AI ตอบก่อน
            Q->>R: เมื่อมีที่ว่าง (จองสล็อต)
            R->>A: spawn agy -p ... --conversation slot
            A-->>R: step_update
            R-->>H: botSay ความคืบหน้า (≤ 2)
            A-->>R: result
            R->>R: sanitize, ต่อลิงก์ผลงาน
            R-->>H: botSay ผลลัพธ์ (reply_to = ข้อความสั่ง) แล้วคืนสล็อต
        end
    end
```

ชั้น 2 ล้ม/เกิน 20 วินาที ใช้กฎสำรอง DEC-18 ถ้าชั้น 2 ล้มเหลว

### 8.1 การเรียก agy
- คำสั่ง/event/timeout/kill คงตามฉบับเดิม (`src/agy.js`, `src/runner.js`) ต่างเฉพาะ: `--conversation` มาจากสล็อต, `agyEnv` ตัด secret ตาม DEC-07, ผลลัพธ์ส่งผ่าน `botSay` ไม่ใช่ outbox
- ต่อ conversation ของสล็อตไม่ได้: เปิดใหม่ 1 ครั้งแล้วแจ้งสั้นๆ (FR-21.2)

### 8.2 พรอมต์ของงานหลัก
คงโครงเดิม (ตัวตน, ข้อห้าม 3 ข้อ, กติกาคำตอบ, สภาพแวดล้อม, ข้อความใหม่ + รายการผลงาน, คำสั่งจริง) เปลี่ยน: เรียกที่ประชุมว่า "กลุ่มแชทแบบ LINE", ใส่ข้อความ reply/mention/สติกเกอร์ในบริบทเป็น `[ตอบกลับ <ชื่อ>: …]`, `@ชื่อ`, `[สติกเกอร์: ชื่อ]`, `[รูปภาพ: chat/img/…]`

## 9. ทางเข้าสาธารณะ ความปลอดภัย และการลบ

- เปิด tunnel: `cloudflared tunnel --url http://127.0.0.1:<port>` ได้ URL `https://xxxx.trycloudflare.com` ตั้งเป็น `PUBLIC_BASE_URL` แล้วเปิด `/share` เพื่อแสดงลิงก์และ QR บนจอแชร์ (FR-39) รายการตรวจก่อนเดโมต้องมีขั้นนี้ (AC-FR-28.4)
- **ใครก็เข้าได้และสั่ง agent ได้ (R-2):** บรรเทาเท่าที่ทำได้ — (1) ไม่ส่ง secret ให้ agy (DEC-07, AC-FR-22.4) (2) หน้าเว็บแสดงข้อความด้วย `textContent` ไม่ใช้ `innerHTML` (AC-FR-38.6) (3) ตรวจชนิดไฟล์รูปจาก magic bytes, จำกัด 10 MB, จำกัดขนาด WebSocket message 64 KB (4) จำกัดอัตราส่ง 60 ข้อความต่อ 10 วินาทีต่อ client (ปรับจาก 20 ตอน Implement เพราะ test ส่ง 50 ข้อความรัว; ผู้ใช้รับรองแล้ว) (**ผมตัดสินเอง** ดูส่วนที่ 10) (5) ผู้เดโมควรรัน agy โดยบัญชีที่ไม่ล็อกอินบริการสำคัญค้าง (บอกในรายการตรวจก่อนเดโม)
- ไม่ log เนื้อหาแชท; log ซ่อน secret (NFR-03.2)
- `unsend` ลบข้อความและไฟล์รูป (FR-05) แล้วสร้างไฟล์แชทรายวันใหม่ครั้งถัดไป
- `npm run purge` เหมือนเดิม + ลบ `live/uploads/` + หยุด tunnel เอง (รายงานเตือน) ไฟล์ที่ agent สร้างนอกโฟลเดอร์ลบไม่ได้ (OQ-8)

## 10. สิ่งที่ผมตัดสินเองระหว่างเขียน (ขอให้ตรวจ)

| รหัส | เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|---|
| DEC-18 | ชั้น 2 ล้ม/เกิน 20 วินาที | กฎสำรองเดิม (ขึ้นต้น "ส้ม"/"พี่ส้ม" ตามเงื่อนไขที่กำหนด) | คงจากฉบับเดิม (เดิม DEC-15) |
| DEC-19 | บริบทชั้น 2 | ข้อความที่ตัดสิน + 5 ข้อความก่อนหน้า | คงเดิม |
| DEC-20 | ไฟล์แชทรายวัน | สร้างใหม่จาก store ทุกครั้งที่เรียก agy ข้ามข้อความ `unsent` และ `system` | ตรงกับ FR-05, 08.2 |
| DEC-21 | เพดาน/อัตรา | จำกัดอัตราส่ง 20 ข้อความต่อ 10 วินาทีต่อ client เกินแล้วทิ้งพร้อม `error`; ความยาวข้อความ ≤ 2,000 ตัวอักษร | กันผู้เข้าร่วมกดรัวโดยไม่ตั้งใจ/ตั้งใจ ทำให้เครื่องล่ม (R-7) ไม่มีใน AC → ถ้าจะให้มี AC ต้องเพิ่มใน REQUIREMENTS ก่อน (ตอนนี้เป็นแค่การป้องกัน ไม่นับเป็นฟีเจอร์) |
| DEC-22 | สติกเกอร์ชุดเล็ก | 12 อัน กำหนดเป็นตารางตายตัวในโค้ด (`id`, ชื่อไทย, emoji) | A-7 |
| DEC-23 | ข้อความพี่ส้มกับ "อ่านแล้ว" | พี่ส้มไม่ถูกนับเป็นผู้อ่านและไม่แสดง "อ่านแล้ว" ใต้ข้อความของพี่ส้ม (เหมือนข้อความคนอื่น) | ตรงกับ AC-FR-36.2/36.5 |
| DEC-25 | ตอบรับอัตโนมัติ (FR-14) | เมื่อคำสั่งถูกส่งเข้าคิว hub ตั้งตัวจับเวลาต่อ `messageId` ให้ครบที่ `ACK_DELAY_MS` (ค่าเริ่มต้น 10,000) นับจาก `receivedAt` ของข้อความ (ถ้าผ่านชั้น 2 มาแล้วเหลือเท่าที่ยังไม่ครบ) ถ้ามี `botSay` ใดที่ `replyTo` = messageId นั้นก่อน → ยกเลิกตัวจับเวลา และบันทึก `ack_at` ตอนพี่ส้มตอบครั้งแรก ถ้าตัวจับเวลาครบก่อน → ส่งข้อความตอบรับจากคลังคำ 1 ข้อความ (reply ถึงข้อความนั้น) ตัวจับเวลาแยกกันทุกคำสั่ง ข้อความรับคิว/คิวเต็ม/ให้รอ ส่งทันทีเหมือนเดิมและนับเป็น "AI ตอบ" | ตามคำขอผู้ใช้ 2026-12-04 เพื่อให้พี่ส้มไม่ตอบ "รับทราบ" ซ้ำซ้อนเมื่อ AI ตอบทัน |
| DEC-24 | ผู้ที่หายไปนานเกินไป | ไม่มีการลบสมาชิกอัตโนมัติ (ชื่อถูกจองไว้จนจบเดโม) | เดโมวันเดียว ง่ายสุด |

### ความเสี่ยงเรื่องเวลาตอบรับ (AC-FR-14.1 นับจากรับข้อความ; DEC-25)
ตั้งแต่ DEC-25 ตอบรับเป็นแบบอัตโนมัติหลังครบ 10 วินาทีเท่านั้น ไม่ได้ตอบทันที ข้อความด้านล่างเป็นบริบทเดิมของความเสี่ยงเวลา
ข้อความที่ต้องผ่านชั้น 2 ตอบรับได้ราว 3–6 วินาที (warm) / 9 วินาที (cold) ซึ่งเกือบชนเป้า 10 วินาที หากวัดจริงแล้วเกินมีทางแก้เดิม (ตอบรับก่อนเมื่อข้อความขึ้นต้นด้วย "ส้ม") ตอนนี้ยังไม่ทำ และ AC-FR-14.4 บันทึกเวลาไว้ให้ตัดสินใจ ตอนนี้งานรอคิวได้ ตัวเลข 10 วินาทีนับถึงข้อความตอบรับ ไม่ใช่ถึงเริ่มทำ

## 11. ข้อที่ยังไม่ยืนยัน (ต้องตรวจในขั้น Test/Implement/Verify)

1. **OQ-11 Cloudflare quick tunnel + WebSocket บนมือถือ**: ยังไม่ได้ทดลอง (ต้องติดตั้ง `cloudflared`) ต้องทดสอบก่อนเดโมด้วยมือถือบนเครือข่ายมือถือ และเตรียมแผนสำรอง: ถ้า WebSocket ไม่เสถียร ให้ client ถอยไปใช้ long-polling บน HTTP (ยังไม่ทำ ถ้าต้องทำเพิ่ม AC ก่อน)
2. **OQ-12 งานหนัก 3 งานพร้อมกัน** (สร้างเว็บ + สไลด์ + ค้นเว็บพร้อมกัน) ความเร็วและโควตา วัดในขั้น Verify
3. **OQ-10** ปิดแล้วด้านการทดลอง: agy จำกัดโฟลเดอร์ไม่ได้ → I-6.6 ทำแค่ระดับ prompt ตาม R-2 (ผู้ใช้ต้องยอมรับข้อจำกัดนี้เมื่ออนุมัติ design)
4. **จำนวนผู้เข้าพร้อมกัน** ที่เครื่องและ tunnel รับได้ (ลิมิต request ของ quick tunnel ไม่ยืนยัน) ตรวจก่อนเดโมโดยจำลอง 20–30 connection
5. ข้อความ error ของ agy ตอนโควตาหมด/ต่อ conversation ไม่ได้ (เหมือนฉบับเดิม)
6. `AGY_CLI_AUTO_COMPACT_OVERRIDE` มีผลในโหมด `-p` ไหม (ตรวจด้วย AC-FR-21.4 `[HUMAN]`)
7. ความเร็วชั้น 2 แบบ warm ด้วยข้อความจริง
8. OQ-2, OQ-8 ยังเปิดอยู่

## 12. การทดสอบ (โยงกับ AC)

| ชุด | คำสั่ง | ใช้อะไร | ครอบ |
|---|---|---|---|
| unit | `npm test` | trigger ชั้น 1, sanitize, progress, ตั้งชื่อ (members), อ่านแล้ว, queue, slots, QR | AC-FR-06.2-06.3, 10, 16.2, 18, 30.3-30.4, 36, 39.1 |
| integration | `npm test` | server จริง + **fake client** (WebSocket + HTTP) + agy-stub | AC-FR-01–09, 10.3, 11.3, 12, 13.1, 14, 15, 16, 17, 18, 19, 21, 22, 23.1, 28, 29.1, 30, 32–34, 36–39.1-39.2 NFR-01–03 |
| agy จริง | `npm run test:live` | server จริง + fake client + agy จริง | AC-FR-11.1-11.2, 13.1, 24–27 |
| human | บันทึกที่คนตรวจ | ซ้อมจริงด้วยมือถือ | ทุก AC `[HUMAN]` |

### 12.1 ตัวช่วยทดสอบ
- `test/tools/fake-client.js` (แทน fake-line): เชื่อม `ws` เข้า server จริง, `join/send/unsend/read`, อัปโหลดรูปผ่าน HTTP, เก็บทุก event ที่ได้รับ, จำลองการหลุดแล้วต่อใหม่ (`since`), เปิดหลาย client พร้อมกัน
- `agy-stub.js` คงเดิม (เพิ่มโหมดหน่วงเวลาให้ตรวจ "3 พร้อมกัน" ได้โดยให้ stub เขียนเวลาเริ่ม/จบลง log)
- ชุดข้อความ trigger / สคริปต์แชท D1–D4 / รูปทดสอบ เป็นไฟล์ใน `test/fixtures/` เดิม (แปลงจาก webhook เป็นลำดับ `send` ของ fake client)

### 12.2 สัญญาที่ test คาดหวังจาก src (ต้องทำตามตอน Implement ถ้าจะเปลี่ยนให้แก้ test ก่อน)

| เรื่อง | สัญญา |
|---|---|
| จุดเริ่ม | `src/index.js` ส่งออก `startApp({env}) → Promise<{port, close({abandonJobs?})}>` `PORT=0` = สุ่มพอร์ต ฟัง `127.0.0.1` |
| config (env) | `PORT`, `LIVE_DIR`, `PUBLIC_BASE_URL`, `AGY_BIN`, `AGY_ARGS`, `AGY_HOME`, `JOB_TIMEOUT_MS`, `PROGRESS_FIRST_MS`, `PROGRESS_GAP_MS`, `CLASSIFIER_TIMEOUT_MS`, `MAX_CONCURRENT` (3), `QUEUE_WAIT_MAX` (5), `READ_REPORT_MS` ไม่ใช้ (ไม่มี throttle) |
| HTTP | ตามส่วน 7.1 ทุกเส้นทาง คำขอ `GET /` ต้องไม่มีเนื้อหาแชท |
| WebSocket | ตามส่วน 7.2 ชื่อฟิลด์และ `t` ตายตัว; `error.code` เป็นค่าที่ระบุ |
| ข้อความที่พี่ส้มส่ง | `is_bot=1`, ชื่อ "พี่ส้ม"; ตอบรับอัตโนมัติเป็นหนึ่งในคลังคำ (`ACK_PHRASES`); รับคิวมีเลขลำดับและคำว่า "คิว"; คิวเต็มมีคำว่า "เต็ม"; ให้รอ (มีงานค้าง) มีคำว่า "รอ" และ "ก่อน"; ขอโทษมีคำว่า "ขอโทษ" (โควตามี "โควตา", เกินเวลามี "นาน" หรือ "เวลา") |
| SQLite | ตามส่วน 6; เวลาเป็น epoch ms |
| ไฟล์ | `live/logs/*`, `live/uploads/`, `live/workspace/chat/YYYY-MM-DD.md`, `live/workspace/public/<token>/` |
| โมดูลที่ test หน่วยเรียก | `trigger.layer1(msg,{botMessageIds}) → 'none'|'candidate'|'direct'` (msg มี `mentions`), `members.pickName(wanted, taken) → string`, `members.validateName(name) → {ok,reason}`, `reads.countFor(msg, members)`, `queue.createQueue({maxRun, maxWait, runJob}) → {submit({owner,...}) → {accepted,position,reason}}`, `slots.createSlots(n) → {acquire(), release()}`, `sanitize`, `context`, `web.newToken`, `progress.progressText`, `qr.makeQr(url) → svg string`, `purge.purge({env})` |

### 12.2.1 รายละเอียดสัญญาที่ test กำหนดเพิ่ม (ขั้น Test)

| เรื่อง | สัญญา |
|---|---|
| ข้อความที่ส่งถึง client (`msg.m`) | `{id, seq, ts, name, kind, text, stickerId, imageUrl, replyTo, replyPreview:{name,text}, mentions[], isBot, unsent}`; `kind` = text/image/sticker/system/bot |
| `joined` | `{you:{name,clientId}, members, messages[], reads:{seq:จำนวน}}` ถ้ามี `since` ได้เฉพาะ seq ที่ใหม่กว่า |
| `ack` | `{cmid, id, seq}`; cmid ซ้ำ → ack ชี้ข้อความเดิม ไม่เก็บซ้ำ; `reads` → `{counts:{seq:จำนวน}}`; `unsent` → `{id}` |
| `error.code` | `bad_name`, `not_joined`, `not_owner`, `bad_sticker` และปฏิเสธ kind ที่ client ส่งไม่ได้ (bot/system/image ผ่าน send) |
| `POST /upload` | สำเร็จ 200 `{id, seq}`; ไม่ผ่าน session 401/403; ไฟล์ไม่ใช่รูป 4xx; เกิน 10 MB 413; เขียนไฟล์ล้มเหลว ≥ 500 |
| รูป | `GET <imageUrl>?c=<clientId>` ได้ `image/*`; ไฟล์เก็บที่ `live/workspace/chat/img/<messageId>.<ext>` |
| SQLite `messages` | `seq,id,cmid,ts,sender_id,sender_name,kind,text,sticker_id,file_path,reply_to,mentions(JSON),is_bot,unsent`; `members`: `client_id,name,joined_at,read_upto`; `jobs`: `id,message_id,member,status,received_at,ack_at,slot,conversation_id,...` |
| `store` | `addMessage({id,cmid,ts,senderId,senderName,kind,text,stickerId,filePath,replyTo,mentions,isBot}) → {seq}|null(ซ้ำ)`, `listMessages({sinceSeq})`, `unsendMessage(id) → {filePath}|null`, `addMember`, `getMember(clientId)`, `listMembers`, `setRead(clientId,seq) → boolean` |
| `members` | `validateName(name) → {ok,reason}`, `pickName(wanted,taken[]) → string`, `readCount({seq,senderId},[{clientId,readUpto}]) → number` |
| `queue` | `createQueue({maxRun,maxWait,runJob})`, `submit({owner,...}) → {accepted,position,reason}` position 0 = เริ่มทันที, `reason` = `full`|`owner_busy` |
| `slots` / `qr` / `stickers` | `createSlots(n) → {acquire()→index|null, release(i)}`; `makeQr(url) → Promise<svg>`; `STICKERS` = 12 รายการ `{id,name,emoji}` |
| ข้อความของพี่ส้ม | `reply_to` = id ข้อความคำสั่งเสมอ (ack, รับคิว, ให้รอ, คิวเต็ม, ผลลัพธ์) |
| env ที่ส่งให้ agy | ตัดตัวแปรชื่อ `SECRET`/`TOKEN`/`PASSWORD`/`API_KEY` ออก (DEC-07) |
| ui | `ui/app.js` ใช้ `textContent` ไม่ใช้ innerHTML และอ้าง `location.host` ไม่ฝังโดเมน |

### 12.3 หลักการ
- test live ตรวจเฉพาะสิ่งที่เช็กได้แน่นอน; ก่อนรันครั้งแรกต้องเห็น test ล้มก่อน (กฎ CLAUDE.md ขั้น 3)
- test เดิมที่ผูกกับ LINE (webhook, signature, outbox, reply token ฯลฯ) ถูกลบ; test ที่ใช้ได้ต่อ (sanitize, trigger layer 1, context, progress, purge, queue ปรับ) ปรับให้ตรงกับ AC ใหม่

## 13. ตารางครอบคลุม: ข้อกำหนด → โมดูล

| FR / NFR | โมดูลหลัก | DEC |
|---|---|---|
| FR-01, 02, 03 | hub, http, store | DEC-17, 22 |
| FR-04 | context, store | DEC-20 |
| FR-05 | hub, store | |
| FR-06, 07 | hub, members | DEC-16 |
| FR-08 | hub | |
| FR-09 | purge | DEC-13 |
| FR-10 | trigger | |
| FR-11 | classifier | DEC-04, 18, 19 |
| FR-12 | trigger, queue | |
| FR-13 | runner, context | DEC-03 |
| FR-14 | hub, runner | |
| FR-15 | progress, runner | DEC-09 |
| FR-16 | sanitize | DEC-10 |
| FR-17 | runner | DEC-12 |
| FR-18 | queue | DEC-06 |
| FR-19 | runner, hub, index | DEC-11 |
| FR-21 | slots, runner, agy | DEC-03, 06 |
| FR-22 | context, runner, agy, web | DEC-07, 08 |
| FR-23 | context | |
| FR-24 | context, runner | |
| FR-25, 26, 28 | web, runner, context | DEC-05, 08 |
| FR-27 | runner (agy search_web) | |
| FR-29 | context (prompts/system.md) | |
| FR-30 | sanitize, prompts | DEC-10 |
| FR-31 | ขั้นตอนซ้อม (ไม่ใช่โค้ด) | DEC-14 |
| FR-32 | hub | DEC-17 |
| FR-33 | hub, trigger, ui | |
| FR-34 | hub, ui | |
| FR-36 | members, hub, ui | DEC-23 |
| FR-37 | hub, store, ui | DEC-17 |
| FR-38 | ui, http | DEC-10, 15 |
| FR-39 | http, qr | DEC-05 |
| NFR-01 | hub | |
| NFR-02 | store, members | |
| NFR-03 | config, log, agy | DEC-02, 07 |

## 14. เกณฑ์ผ่านประตูขั้น 2

- [ ] ทุก FR/NFR มีโมดูลรองรับ (ส่วนที่ 13)
- [ ] ทุกการตัดสินใจหลักมีทางเลือกที่ไม่เลือกและเหตุผล (ส่วนที่ 3)
- [ ] ข้อที่ผมตัดสินเอง (ส่วนที่ 10) คนตรวจแล้ว
- [ ] ผลทดลอง (ส่วนที่ 1) คนรับทราบ โดยเฉพาะ **agy จำกัดโฟลเดอร์ไม่ได้จริง**
- [ ] ข้อที่ยังไม่ยืนยัน (ส่วนที่ 11) มีที่ตรวจและรู้ว่าตรวจในขั้นไหน
- [ ] **คนเลือกแบบและอนุมัติ** ก่อนเข้าขั้น 3 Test
