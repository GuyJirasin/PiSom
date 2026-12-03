# DESIGN: พี่ส้ม

สถานะ: **ร่างรอคนเลือกแบบ/อนุมัติ** (ประตูขั้น 2 ตาม CLAUDE.md) · อ้างอิง: [Intent.md](Intent.md), [REQUIREMENTS.md](REQUIREMENTS.md)

เอกสารนี้บอกว่า **ทำด้วยอะไรและแบ่งอย่างไร** เพื่อให้ FR/NFR ใน REQUIREMENTS.md ทำได้จริง ทุกการตัดสินใจมีรหัส `DEC-nn` ชี้กลับ FR และโยงกับคำถามที่ grill (`DQn`)

ตัวเลขเวลาที่ปรากฏในเอกสารนี้ (เช่น 3–9 วินาที) มาจากการทดลองเล็กๆ ตัวอย่างน้อย ใช้เป็นแนวโน้ม ไม่ใช่ข้อเท็จจริงที่ยืนยันแล้ว ข้อที่ยังไม่ยืนยันอยู่ในส่วนที่ 12

## 1. ภาพรวมสถาปัตยกรรม

```mermaid
flowchart LR
    LINE[LINE Platform] -- webhook POST --> TUN[Tunnel<br/>ngrok dev domain]
    TUN --> WH
    subgraph PC[เครื่องเดียว Windows 11]
        WH[webhook] --> ST[(store<br/>SQLite + รูป)]
        WH --> TR[trigger]
        TR -- ชั้น 2 --> CL[classifier<br/>agy ค้างไว้ warm]
        TR --> Q[queue]
        Q --> RN[runner]
        RN -- spawn --> AGY[agy -p<br/>stream-json<br/>--conversation]
        CX[context] --> RN
        ST --> CX
        AGY -- เขียนไฟล์ --> WS[live/workspace<br/>chat/ public/ work/]
        WEB[web<br/>/s/token/...] --> WS
        RN --> OB[outbox]
        OB -- reply / push --> LINEAPI[LINE API]
    end
    TUN --> WEB
    PHONE[มือถือเครื่องอื่น 4G] -- เปิดลิงก์ผลงาน --> TUN
```

หลักการ
- server ตอบ webhook (200) ทันทีหลังเก็บข้อความ ไม่รอ AI (NFR-01)
- **เก็บก่อนเสมอ** แล้วค่อยตัดสินว่าจะเรียก AI ไหม (FR-01)
- agy ทำงานเป็น process แยก เรียกใหม่ทุกงาน ต่อ session เดิมด้วย `--conversation` (DEC-03)
- ทุกข้อความที่ส่งออกไปที่ LINE ผ่าน `outbox` ที่ retry ได้ (FR-19)

## 2. การตัดสินใจหลัก

| รหัส | ตัดสินใจ | ทางเลือกที่ไม่เลือก | เหตุผล | กระทบ |
|---|---|---|---|---|
| DEC-01 | Node.js 22 (JavaScript, ESM) + `node:sqlite` + `node:test` ไม่มีขั้น build | TypeScript, Python | เครื่องมีอยู่แล้ว ทีม 2–3 คน 5 ชั่วโมงต่อวัน ลดขั้นตอน (DQ1) | ทุกข้อ |
| DEC-02 | server ฟังที่ `127.0.0.1` ทางเข้าสาธารณะมาจาก tunnel เท่านั้น | เปิดพอร์ตตรง | R-2 ลดพื้นผิวโจมตี (DQ14) | FR-07, NFR-03 |
| DEC-03 | เรียก agy ใหม่ทุกงาน: `agy -p <prompt> --output-format stream-json --conversation <id> --dangerously-skip-permissions` ปิด stdin | process ค้างไว้ต่อกลุ่ม | kill ตอนเกินเวลาได้โดยไม่เสีย session เป็น error รายครั้ง และงานจริงใช้เวลาเป็นนาที ส่วนต่าง warm ไม่มีนัยสำคัญ (DQ2) | FR-13, FR-17, FR-21 |
| DEC-04 | ชั้น 2 ใช้ agy อีกตัวแบบ stream-json **ค้างไว้ (warm)** แยกจากงานหลัก ใช้ effort ต่ำ ตัดสินทีละข้อความ รีสตาร์ททุก 20 ข้อความหรือเมื่อเกิดข้อผิดพลาด | เรียก agy ใหม่ทุกข้อความ, รวมกับงานหลัก | warm เร็วกว่า cold ราว 3–6 วินาที (วัดแล้ว) ช่วยให้ตอบรับทัน 10 วินาที และแยกจากบริบทงานหลัก (DQ3) | FR-11, FR-14 |
| DEC-05 | ทางเข้าสาธารณะ B: ngrok dev domain ตัวเดียวทั้ง webhook `/hook` และผลงาน `/s/<token>/` ทดสอบหน้าเตือนบนมือถือ ถ้ามีให้สลับเป็น A (ngrok สำหรับ webhook + Cloudflare quick tunnel สำหรับผลงาน) | C: Cloudflare quick tunnel ตัวเดียว (URL เปลี่ยนทุกครั้ง) | ได้ URL คงที่โดยไม่ต้องมีโดเมน ติดตั้งน้อยสุด (DQ4) | FR-25, FR-26, FR-28 |
| DEC-06 | ผลงานอยู่ใน `live/workspace/public/<token>/` ที่ server สร้างให้แต่ละงาน ลิงก์ประกอบโดย server ไม่ใช่ agent สไลด์เป็น HTML ไฟล์เดียว | ให้ agent ตั้งชื่อ/URL เอง, .pptx | URL เดายาก (AC-FR-28.2) ไม่พึ่งว่า agent จะเขียน URL ถูก (DQ5) | FR-25, FR-26, FR-28 |
| DEC-07 | ข้อความความคืบหน้า server สร้างเองจากชื่อ tool ใน stream (`search_web`→"กำลังค้นข้อมูล" ฯลฯ) ไม่เกิน 2 ครั้งต่องาน | ให้ agent เขียนเอง | ทดสอบอัตโนมัติได้ ไม่ขึ้นกับว่า AI เขียนอะไร (DQ10) | FR-15, FR-20 |
| DEC-08 | คำตอบสุดท้ายผ่านตัวทำความสะอาด (`sanitize`): ลบ markdown, ลบพาธเครื่อง, ตรวจความยาว ≤ 1,000 (เกินให้ agent ย่อ 1 ครั้ง ถ้ายังเกินให้ตัด) | เชื่อ prompt อย่างเดียว | พบว่า agy ตอบเป็น markdown มีพาธเครื่อง (DQ9) | FR-16, FR-19, FR-30 |
| DEC-09 | ตอบรับด้วย reply token (ฟรี) ที่เหลือใช้ push ถ้า reply ล้มเหลวให้ตอบรับด้วย push **จับเวลาตั้งแต่ server รับ webhook** และบันทึก `webhook_received_at`, `ack_sent_at`, `ack_channel` ของทุกงาน เพื่อให้รู้ว่าตอบทันช่วง reply ไหม (ตอบช้า = กลายเป็น push = กินโควตา) | เก็บ token ไว้ตอบผลสุดท้าย | token ใช้ครั้งเดียวและอายุสั้น (DQ13) การตอบทันช่วง reply สำคัญต่อโควตา | FR-14, FR-20 |
| DEC-10 | สถานะงานอยู่ใน SQLite ตอน server เริ่มให้งานค้างเป็นล้มและขอโทษ 1 ข้อความ ไม่ทำซ้ำเอง | ทำต่อให้อัตโนมัติ | กันงานซ้ำ/ผลซ้ำ (DQ11) | FR-19.7 |
| DEC-11 | ยุติงานเกินเวลาด้วย timer ของ server และ `taskkill /T /F` ทั้งต้นไม้ process | `--print-timeout` ของ agy | เอกสารไม่ชัดว่าบังคับได้จริง และ agy เปิด process ลูกได้ (DQ12) | FR-17 |
| DEC-12 | ลบข้อมูลด้วย `npm run purge` ลบ `live/` และลบเฉพาะ conversation ที่บอทสร้างในที่เก็บของ agy | ลบทั้งที่เก็บ agy | ที่เก็บ agy เป็นของใช้ส่วนตัวของเจ้าของเครื่องด้วย (DQ6) | FR-09 |
| DEC-13 | ข้อความที่ส่งออกทั้งหมดผ่าน `outbox` (SQLite) ที่ retry เป็นระยะ | ส่งตรงและทิ้งถ้าล้ม | รองรับ push ล้ม/เน็ตหลุด/รีสตาร์ท (AC-FR-19.3, 19.4) | FR-19 |
| DEC-14 | ชุดทดสอบสองชุด: `npm test` (webhook ปลอม + agy ปลอม + LINE API ปลอม) และ `npm run test:live` (agy จริง) | LINE จริงใน `[AUTO]` | รันซ้ำได้เร็ว ผลนิ่ง (DQ7, G-Q22) | ทุก AC |

## 3. โครงโปรเจกต์

```
PiSom/
  src/
    index.js          # เริ่ม server, ประกอบโมดูล, กู้งานค้าง
    config.js         # อ่าน .env
    webhook.js        # ตรวจ signature, กรอง groupId, เก็บ, ตอบ 200
    store.js          # SQLite: messages, jobs, outbox, state
    trigger.js        # ชั้น 1 (keyword/@mention/reply)
    classifier.js     # ชั้น 2: agy warm, ตัดสินทีละข้อความ
    queue.js          # คิวทีละงาน ลิมิต 3
    runner.js         # สั่ง agy, อ่าน stream, timeout, kill
    agy.js            # สร้างคำสั่ง/parse event ของ agy
    context.js        # สร้าง prompt + chat/<วัน>.md
    sanitize.js       # ลบ markdown/พาธ/ตรวจความยาว
    progress.js       # แปลง tool → ข้อความไทย + ตัวจับเวลา
    line.js           # reply/push/ดาวน์โหลดรูป/ชื่อสมาชิก
    outbox.js         # คิวส่งข้อความและ retry
    web.js            # ให้บริการ /s/<token>/ และ /hook
    purge.js          # ลบข้อมูลหลังเดโม
  prompts/            # system.md, classifier.md (ติดตาม git)
  test/
    unit/  integration/  agy-real/
    fixtures/         # ชุดข้อความ trigger, สคริปต์แชท D1–D4, รูปทดสอบ
    stubs/agy-stub.js # agy ปลอม
    tools/fake-line.js# LINE API ปลอม + ตัวยิง webhook ที่เซ็นแล้ว
  live/               # ทุกอย่างที่เกิดจากการใช้งานจริง (.gitignore): store.sqlite, images, workspace/, logs/
  .env  .env.example  # .env ไม่เข้า git
  docs/
```

โฟลเดอร์ `live/` เก็บ **ข้อความที่ได้รับจาก LINE และผลงานที่ agent สร้าง** ทั้งหมดไว้ที่เดียว (ตามที่เจ้าของโปรเจกต์ต้องการ) อยู่ใน `.gitignore` เพราะมีเนื้อหาแชท ที่ตั้งกำหนดด้วย `LIVE_DIR` ใน `.env` (ค่าเริ่มต้น `./live`) ชุดทดสอบใช้โฟลเดอร์ชั่วคราวแทน ไม่เขียนลง `live/` จริง `npm run purge` ลบ `live/` ทั้งโฟลเดอร์

```
live/
  store.sqlite          # ข้อความ งาน outbox
  logs/
  workspace/            # cwd ของ agent
```

โครงภายใต้ `live/workspace/` (cwd ของ agent):

```
chat/YYYY-MM-DD.md      # แชทของแต่ละวัน สร้างจาก store ทุกครั้งที่เรียก
chat/img/<messageId>.jpg
public/<token>/...      # ผลงาน (ให้บริการที่ /s/<token>/)
work/                   # ไฟล์ชั่วคราว
```

## 4. โมดูลและความรับผิดชอบ

| โมดูล | หน้าที่ | FR/NFR ที่รองรับ |
|---|---|---|
| webhook | ตรวจ `x-line-signature` (HMAC-SHA256 ของ raw body), ทิ้งกลุ่มอื่น/แชทส่วนตัว, เก็บ, สั่งโหลดรูป, จัดการ `unsend`/`join`, ตอบ 200 | FR-01,02,03,05,06,07,08, NFR-01 |
| store | ตาราง `messages`, `jobs`, `outbox`, `state` เรียงตามเวลา event กันซ้ำด้วย message id | FR-01, FR-05, NFR-02 |
| trigger | ชั้น 1: มี "พี่ส้ม"/"ส้ม" หรือ @mention บอท (`mention.isSelf`) หรือ reply ข้อความของบอท (ตรวจ `quotedMessageId` กับ id ข้อความที่บอทส่ง) | FR-10 |
| classifier | ชั้น 2: ส่งข้อความพร้อมข้อความก่อนหน้า 5 ข้อความให้ agy warm ได้ผล `addressed: true/false` | FR-11 |
| queue | สูงสุด 3 งาน (กำลังทำ + รอ) FIFO ตอบลำดับที่ | FR-18 |
| runner + agy | สั่ง agy, อ่าน `init`/`step_update`/`result`, จับ timeout, kill, แยกประเภท error | FR-13,17,19,21,22 |
| context | สร้าง prompt และไฟล์แชทรายวัน แนบข้อความใหม่ตั้งแต่งานก่อน | FR-04, FR-22, FR-24 |
| sanitize | ทำความสะอาดคำตอบ | FR-16.2, FR-30.3-30.4, AC-FR-19.5 |
| progress | ข้อความความคืบหน้า | FR-15, FR-20 |
| line + outbox | ส่ง reply/push, retry, เก็บ id ข้อความที่บอทส่ง | FR-14, FR-19, FR-20 |
| web | ให้บริการไฟล์ใต้ `public/` เฉพาะ GET กันออกนอกโฟลเดอร์ ไม่แสดงรายการไฟล์ | FR-25,26,28 |
| purge | ลบข้อมูลและรายงาน | FR-09 |

## 5. โมเดลข้อมูล (SQLite `live/store.sqlite`)

| ตาราง | คอลัมน์หลัก | หมายเหตุ |
|---|---|---|
| `messages` | `id` (LINE message id), `ts` (เวลา event), `sender_id`, `sender_name`, `kind` (`text`/`image`/`sticker`/`file`/`audio`/`video`/`bot`), `text`, `file_path`, `quoted_id`, `is_bot` | ไม่ซ้ำด้วย `id` ลบแถวเมื่อ unsend; ข้อความของบอทเก็บด้วย (`is_bot`) เพื่อให้เห็นบริบทและตรวจ reply |
| `jobs` | `id`, `message_id`, `status` (`queued`/`running`/`done`/`failed`), `webhook_received_at`, `ack_sent_at`, `ack_channel` (`reply`/`push`), `created_at`, `started_at`, `finished_at`, `conversation_id`, `error`, `artifact_token`, `push_count` | งานค้างตอนเริ่ม server → `failed` |
| `outbox` | `id`, `kind` (`reply`/`push`), `reply_token`, `text`, `status`, `attempts`, `next_at`, `job_id` | retry ทุก 15 วินาที สูงสุด 10 นาที |
| `state` | `key`, `value` | เก็บ `conversation_id` ของกลุ่ม, รายการ conversation id ทั้งหมดที่บอทสร้าง (ให้ purge) |
| `artifacts` | `token`, `job_id`, `title`, `created_at` | รายการผลงาน บอก agent ตอนสั่งต่อ (FR-22.2) |

ชื่อสมาชิกดึงจาก LINE (`group member profile`) แล้วเก็บชั่วคราวใน `messages.sender_name`

## 6. ลำดับการทำงานหลัก

### 6.1 ข้อความเข้า → เก็บ → ตัดสิน → งาน

```mermaid
sequenceDiagram
    participant L as LINE
    participant W as webhook
    participant S as store
    participant T as trigger/classifier
    participant Q as queue
    participant R as runner
    participant A as agy
    participant O as outbox
    L->>W: POST /hook (signature)
    W->>W: ตรวจ signature, กรอง groupId
    W->>S: เก็บข้อความ (รูปโหลดทันที)
    W-->>L: 200
    W->>T: ชั้น 1
    alt ไม่ผ่านชั้น 1
        T-->>W: เงียบ (เก็บแล้ว)
    else @mention/reply
        T->>Q: เข้าคิว
    else มีคำว่า ส้ม
        T->>T: ชั้น 2 (agy warm)
        alt addressed = false
            T-->>W: เงียบ
        else addressed = true
            T->>Q: เข้าคิว
        end
    end
    Q->>O: ตอบรับ (reply) / รับคิวลำดับ N
    Q->>R: ถึงคิว
    R->>A: spawn agy -p ... --conversation
    A-->>R: step_update (tool_name)
    R->>O: ความคืบหน้า (push) เมื่อเกิน 30 วิ ไม่เกิน 2 ครั้ง
    A-->>R: result
    R->>R: sanitize, ประกอบลิงก์ผลงาน
    R->>O: ผลสุดท้าย (push)
```

ถ้าชั้น 2 ล้มเหลวหรือเกิน 20 วินาที (DEC-15 ใน §11) ใช้กฎสำรอง: ข้อความที่ขึ้นต้นด้วย "ส้ม"/"พี่ส้ม" (ไม่รวมคำต่อท้ายเช่น "ส้มตำ") ถือว่าเรียก ที่เหลือเงียบ

### 6.2 การเรียก agy

- คำสั่ง: `agy -p <prompt> --output-format stream-json --dangerously-skip-permissions [--conversation <id>]` ตั้ง `cwd` เป็น `live/workspace/` และปิด stdin (เลี่ยงบั๊ก stdin ค้างใน issue #76) ตั้ง env `AGY_CLI_AUTO_COMPACT_OVERRIDE=80%` (FR-21.3)
- งานแรกของกลุ่มไม่มี `--conversation` ดึง `conversation_id` จาก event `init` เก็บใน `state`
- ถ้าต่อ conversation เดิมไม่ได้ ให้ลองใหม่ 1 ครั้งโดยไม่ใช้ `--conversation` แล้วแจ้งในกลุ่มสั้นๆ (FR-21.2)
- event ที่ใช้: `init` (conversation_id), `step_update` (`step_type=tool`, `tool_name` → ความคืบหน้า), `result` (`status`, `response`, `error`)
- แยก error ตาม `result.status` และ exit code: `ERROR`/exit ≠ 0, ข้อความที่บอกว่าโควตาหมด, เกินเวลา, ไม่มี output
- ยุติ: เมื่อครบ 10 นาที ใช้ `taskkill /PID <pid> /T /F` แล้วตรวจไม่มี process ค้าง (FR-17.2)

### 6.3 ตัวอย่างรูปแบบ prompt ของงานหลัก

ประกอบจากส่วนต่อไปนี้ตามลำดับ (ข้อความในไฟล์ `prompts/system.md` ติดตามด้วย git)
1. ตัวตนและน้ำเสียงของพี่ส้ม (ไทย สุภาพ เป็นกันเอง มุกอยู่ในข้อความ ไม่อยู่ในผลงาน I-4.3)
2. ข้อห้าม 3 ข้อตาม I-8.1–8.3 (best-effort ตาม R-1)
3. กติกาคำตอบ: ข้อความธรรมดา ไม่ใช้ markdown ไม่ใส่พาธเครื่อง ไม่เกิน 1,000 ตัวอักษร ถ้าทำไม่ได้ให้ขอโทษและบอกเหตุผลตรงๆ (I-4.2)
4. สภาพแวดล้อม: ทำงานเฉพาะใน `live/workspace/`, ผลงานให้เขียนที่ `public/<token>/` ของงานนี้ (token ที่ server สร้างให้) สไลด์เป็น HTML ไฟล์เดียว, ไฟล์แชทอยู่ที่ `chat/<วันนี้>.md`, รูปอยู่ที่ `chat/img/`, วันและเวลาปัจจุบัน (Asia/Bangkok)
5. ข้อความใหม่ตั้งแต่งานก่อน (ฝังตรงๆ ในข้อความ) และรายการผลงานเดิมพร้อมลิงก์
6. คำสั่งจริง: ชื่อผู้สั่ง ข้อความ และไฟล์รูปที่แนบ (ถ้ามี)

agent ไม่ต้องพิมพ์ URL ผลงาน server เป็นคนต่อท้ายลิงก์ให้จาก token (FR-25, FR-26) ส่วนลิงก์จากการค้นเว็บใช้ตามที่ agent ตอบ (FR-27)

## 7. ตัวทำความสะอาดคำตอบ (`sanitize`)

ลำดับ
1. ลบ markdown ที่ LINE ไม่แสดง (`**`, `__`, `# `, ``` ` ``` , `[ข้อความ](ลิงก์)` → `ข้อความ: ลิงก์`)
2. ลบพาธเครื่อง (`C:\...`, `file:///...`, ชื่อผู้ใช้เครื่อง) ทั้งในรูปลิงก์และข้อความ
3. ตรวจความยาว ถ้าเกิน 1,000 ตัวอักษร ให้ runner ส่งคำขอย่อ 1 ครั้งผ่าน conversation เดิม ถ้ายังเกินให้ตัดและต่อท้าย "(ตัดข้อความแล้ว)"
4. ต่อลิงก์ผลงาน (ถ้างานนี้สร้างผลงาน) เป็นบรรทัดท้าย

## 8. ทางเข้าสาธารณะและลิงก์ผลงาน

- ngrok dev domain ฟรี (`*.ngrok-free.dev`) ชี้มาที่ `127.0.0.1:<port>` ใช้ทั้ง `/hook` (webhook) และ `/s/<token>/...` (ผลงาน)
- token ของผลงานสุ่มด้วย `crypto.randomBytes(24)` เข้ารหัส base64url ไม่เดาได้ (AC-FR-28.2)
- `web` ตอบเฉพาะ GET ใต้ `/s/` กัน `..` ออกนอกโฟลเดอร์ ไม่แสดงรายการไฟล์ และกำหนดชนิดไฟล์ที่เหมาะสมให้ HTML/PDF/รูป
- ถ้าบนมือถือเจอหน้าเตือนของ ngrok ก่อนเปิดลิงก์ ให้สลับเป็นทางเลือก A (ผลงานผ่าน Cloudflare quick tunnel) โดยเปลี่ยนแค่ `PUBLIC_BASE_URL_ARTIFACTS` ใน config
- ปิดลิงก์หลังเดโม: หยุด tunnel และ `npm run purge` ลบไฟล์ (AC-FR-28.3)
- รายการตรวจก่อนเดโมต้องมี: ตั้ง webhook URL ใน LINE console ให้ตรงกับโดเมนปัจจุบัน (AC-FR-28.4)

## 9. ความเป็นส่วนตัวและการลบ

- เก็บเฉพาะกลุ่ม `TARGET_GROUP_ID` ที่ตั้งใน `.env` ถ้ายังไม่ตั้ง ไม่เก็บอะไร แสดงแค่ `groupId` ที่เห็นใน log (FR-06.3, 06.4)
- เมื่อ `join` ส่งข้อความแจ้งสมาชิก (ข้อความคงที่ใน config) ว่าข้อความและรูปถูกเก็บและส่งให้ AI จนจบเดโม ส่งเข้ากลุ่มใดก็ได้ที่บอทถูกเชิญ แต่ไม่เก็บอะไรจากกลุ่มอื่น (FR-08)
- `unsend` ลบแถวใน `messages` และไฟล์รูป แล้วสร้างไฟล์แชทรายวันใหม่ครั้งถัดไปที่เรียก (FR-05)
- log อยู่ที่ `live/logs/` ซ่อน secret และบันทึกแค่รหัสข้อความกับความยาว ไม่เก็บเนื้อหาแชทซ้ำ (NFR-03.2)
- `npm run purge` (รันตอน server หยุด)
  1. อ่านรายการ conversation id ที่บอทสร้างจาก `state`
  2. ลบ `~/.gemini/antigravity-cli/conversations/<id>.db` และ `brain/<id>/` ของแต่ละ id
  3. ลบแถวของ id นั้นใน `conversation_summaries.db` ทั้ง 3 ตาราง (`conversation_summaries`, `conversations_fts`, `conversation_parents` ตามคอลัมน์ `conversation_id`/`parent_id`)
  4. ลบ `live/` ทั้งหมด
  5. พิมพ์รายงานรายการที่ลบพร้อมจำนวน (AC-FR-09.2) ไม่แตะ conversation อื่นของเจ้าของเครื่อง
- ข้อจำกัดที่ยอมรับ: ไฟล์ที่ agent สร้างนอก `live/workspace/` ลบอัตโนมัติไม่ได้ (OQ-8) ให้ prompt สั่งทำงานเฉพาะในโฟลเดอร์นี้ และรายการตรวจหลังเดโมให้คนไล่ดู

## 10. การทดสอบ (โยงกับ AC)

### 10.1 ชุดทดสอบ

| ชุด | คำสั่ง | ใช้อะไร | ครอบ AC |
|---|---|---|---|
| unit | `npm test` | ฟังก์ชันล้วน (trigger ชั้น 1, sanitize, progress, signature, เรียงเวลา) | AC-FR-10.x, FR-16.2, FR-19.5 (ข้อความ error), FR-30.3-30.4, FR-07.x, FR-01.4-01.5 |
| integration | `npm test` | server จริง + `fake-line` + `agy-stub` | AC-FR-01,02,03,04,05,06,08,09,10.3,11.3,12,13.1,14,15,16,17,18,19,20,21,22,23.1,24.2,28,29.1,30, NFR-01,02,03.2 (AC-FR-23.1 และ 11.3 ย้ายมาตรวจด้วย stub เพราะตรวจได้แน่นอน) |
| agy จริง | `npm run test:live` | server จริง + `fake-line` + **agy จริง** | AC-FR-11.1-11.2, AC-FR-13.1, D1: FR-24.1-24.4, D2: FR-25.1-25.3, D3: FR-26.1-26.2, D4: FR-27.1-27.2 |
| human | บันทึกที่คนตรวจ | ซ้อมจริงใน LINE | ทุก AC `[HUMAN]` |

### 10.2 ตัวช่วยทดสอบ
- `fake-line.js`: HTTP server ที่เลียนแบบ reply/push/content/profile ของ LINE บันทึกทุกการเรียกและฉีดความล้มเหลวได้ (token หมดอายุ, 429, หลุดการเชื่อมต่อ) กับตัวยิง webhook ที่เซ็น signature ด้วย secret ทดสอบ (server อ่าน base URL จาก `LINE_API_BASE`)
- `agy-stub.js`: สคริปต์ Node ที่เลียนแบบ output ของ agy (`init`/`step_update`/`result`) โหมดที่ควบคุมด้วย argument/env: ตอบปกติ, ช้า, พร้อม step หลายตัว, ล้มเหลว, โควตาหมด, ค้าง (ไม่จบ), ต่อ conversation ไม่ได้, ตอบยาวเกิน, ตอบมีพาธเครื่องและ markdown
- ชุดข้อความของ trigger, สคริปต์แชทและคำสั่งของ D1–D4, รูปทดสอบ เป็นไฟล์ใน `test/fixtures/` (ตายตัว ไม่สุ่ม)

### 10.3 สัญญาที่ test คาดหวังจาก src (ต้องทำตามตอน Implement ถ้าจะเปลี่ยนให้แก้ test ก่อน)

test เป็นผู้กำหนดรูปร่างของ src ที่ DESIGN ยังไม่ได้ลงรายละเอียด สรุปไว้ที่นี่เพื่อให้ตรวจได้

| เรื่อง | สัญญา |
|---|---|
| จุดเริ่ม | `src/index.js` ส่งออก `startApp({env}) → Promise<{port, close({abandonJobs?})}>` `PORT=0` = สุ่มพอร์ต, ฟัง `127.0.0.1`, `close({abandonJobs:true})` จำลองดับกลางงาน (ฆ่า agy ที่รันอยู่ แต่ไม่แก้สถานะงานใน SQLite) |
| ทางเข้า HTTP | `POST /hook` (signature ผิด → 4xx), `GET /s/<token>/...` |
| config (env) | `PORT`, `LIVE_DIR`, `TARGET_GROUP_ID`, `LINE_CHANNEL_SECRET`, `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_API_BASE` (ใช้ทั้ง api และ api-data), `PUBLIC_BASE_URL`, `AGY_BIN` (ค่าเริ่มต้น `agy`), `AGY_ARGS` (JSON array นำหน้า argument), `AGY_HOME` (ค่าเริ่มต้น `~/.gemini/antigravity-cli`, ใช้ตอน purge), `JOB_TIMEOUT_MS` (600000), `PROGRESS_FIRST_MS` (30000), `PROGRESS_GAP_MS` (60000), `OUTBOX_RETRY_MS` (15000), `OUTBOX_MAX_MS` (600000), `CLASSIFIER_TIMEOUT_MS` (20000) |
| SQLite | ตามส่วนที่ 5: ตาราง `messages` (`id, ts, sender_id, sender_name, kind, text, file_path, quoted_id, is_bot`; `file_path` เป็นเส้นทางสัมพัทธ์กับ `live/workspace/` เช่น `chat/img/<messageId>.png`), `jobs` (`status, webhook_received_at, ack_sent_at, ack_channel, conversation_id` เวลาเป็น epoch ms) |
| ไฟล์ | log อยู่ `live/logs/*` (มี groupId เมื่อยังไม่ตั้งค่า แต่ไม่มีเนื้อหาข้อความ/secret), แชทรายวัน `live/workspace/chat/YYYY-MM-DD.md` (Asia/Bangkok), ผลงาน `live/workspace/public/<token>/` |
| ข้อความที่ส่ง | ข้อความแรกของงานคือตอบรับด้วย reply (ถ้าใช้ไม่ได้ใช้ push) ข้อความสุดท้ายคือผลลัพธ์ ที่อยู่ระหว่างกลางคือความคืบหน้า ข้อความคิวเต็มมีคำว่า "เต็ม" ข้อความรับคิวมีเลขลำดับและคำว่า "คิว" ข้อความขอโทษมีคำว่า "ขอโทษ" (error โควตามีคำว่า "โควตา", เกินเวลามีคำว่า "นาน" หรือ "เวลา") |
| agy ปลอม (`test/stubs/agy-stub.js`) | เลียนแบบรูปแบบจริงของ agy 1.5.8 (ตรวจแล้ว): stdout เป็น NDJSON `{"event":"init","conversation_id"}`, `{"event":"step_update","step_update":{"step_type":"tool","tool_name"}}`, `{"event":"result","result":{"status","response","error"}}` งานหลักเรียก `-p <prompt> --output-format stream-json [--conversation id] --dangerously-skip-permissions` ชั้น 2 เรียก `--input-format stream-json --output-format stream-json -p= --effort low` (ต้องเขียน `-p=` ติดกัน) แล้วเขียน 1 บรรทัด `{"event":"user","message":{"content":"..."}}` ต่อข้อความทาง stdin อ่าน `result.response` เป็น `YES`/`NO` |
| โมดูลที่ test หน่วยเรียก | `trigger.layer1(msg,{botMessageIds}) → 'none'\|'candidate'\|'direct'`; `webhook.verifySignature(raw,secret,header)`; `sanitize.{sanitize, finalize(text,{shorten}), describeError(raw,{secrets})}`; `store.openStore(path) → {addMessage, listMessages, deleteMessage, close}`; `context.{buildPrompt, renderChatDay}`; `queue.createQueue({max, runJob}) → {submit}`; `web.newToken()`; `progress.progressText(tool)`; `purge.purge({env}) → {messages, images, artifacts, conversations, text}` |

### 10.4 หลักการ
- test live ตรวจเฉพาะสิ่งที่เช็กได้แน่นอน (เงียบหรือไม่เงียบ, มีลิงก์, HTTP 200) ตามกลยุทธ์ใน REQUIREMENTS §1
- ก่อนรันทดสอบครั้งแรก ต้องเห็น test ล้มก่อน (กฎ CLAUDE.md ขั้น 3)

## 11. สิ่งที่ผมตัดสินเองระหว่างเขียน (ขอให้ตรวจ)

ข้อต่อไปนี้ไม่ได้ผ่านการ grill โดยตรง ผมเติมเพื่อให้ design ครบ เป็นการตัดสินใจที่ย้อนกลับได้ ถ้าไม่เห็นด้วยบอกได้เลย

| รหัส | เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|---|
| DEC-15 | ชั้น 2 ล้มเหลวหรือเกิน 20 วินาที | ใช้กฎสำรอง: ข้อความขึ้นต้นด้วย "ส้ม"/"พี่ส้ม" ถือว่าเรียก ที่เหลือเงียบ | กันกรณีเงียบหมดเมื่อชั้น 2 พัง โดยไม่เสี่ยงตอบพร่ำเพรื่อ |
| DEC-16 | บริบทที่ให้ชั้น 2 | ข้อความที่จะตัดสิน + 5 ข้อความก่อนหน้า (ข้อความล้วน) | ให้ตัดสินกำกวมอย่าง "ส้มมาแล้วหรือยัง" ได้ |
| DEC-17 | ข้อความของบอทเอง | เก็บเข้า store (`is_bot`) และอยู่ในไฟล์แชทรายวัน | ให้ agent เห็นว่าเคยตอบอะไร และเอา `id` ไปเทียบ `quotedMessageId` ตอนมี reply |
| DEC-18 | ความจุคิว | นับรวมงานที่กำลังทำ (สูงสุด 3 งานที่ยังไม่จบ) | ตรงกับ AC-FR-18.3 |
| DEC-19 | คิวหลังรีสตาร์ท | ไม่กู้ ตามข้อ DEC-10 | เหมือนกัน |
| DEC-20 | ไฟล์แชทรายวัน | สร้างใหม่ทั้งหมดจาก store ทุกครั้งที่เรียก agy | ง่ายและตรงกับ unsend ปริมาณเดโมเล็ก |
| DEC-21 | ความพยายามส่งซ้ำ (outbox) | ทุก 15 วินาที สูงสุด 10 นาที แล้วทิ้งและบันทึก log | ครอบ AC-FR-19.3-19.4 |

### ความเสี่ยงเรื่องเวลาตอบรับ (AC-FR-14.1 นับจากรับ webhook)

ข้อความที่ต้องผ่านชั้น 2 ต้องรอ AI ตัดสินก่อนจึงตอบรับได้ วัดเบื้องต้นได้ราว 3–6 วินาทีแบบ warm และราว 9 วินาทีแบบ cold (ตัวอย่างน้อย) ซึ่งอาจเกือบชนเป้า 10 วินาที ถ้าวัดจริงแล้วเกิน มีทางแก้ที่ยังไม่ได้ตัดสิน (ให้เจ้าของโปรเจกต์เลือกหลังวัด): ข้อความที่มี "ส้ม" เป็นคำเดี่ยว (ไม่ใช่ "ส้มตำ" ฯลฯ) ในตำแหน่งต้นประโยค ให้ตอบรับทันทีโดยไม่รอชั้น 2 แล้วค่อยให้ชั้น 2 ตัดสินว่าจะทำงานต่อหรือเงียบ ราคาที่ต้องจ่ายคือมีโอกาสตอบรับผิดตัวเป็นครั้งคราว (reply ฟรี แต่รบกวนแชท) ตอนนี้ **ยังไม่ทำ** ตามที่ระบุใน AC-FR-14.1 เดิม และ DEC-09 เก็บข้อมูลเวลาไว้ให้ตัดสินใจ

## 12. ข้อที่ยังไม่ยืนยัน (ต้องตรวจในขั้น Test/Implement)

1. **reply token** อายุราว 1 นาทีหรือไม่ และ AI ตอบทันไหม (OQ-4 ผู้ใช้ทดสอบเอง)
2. **หน้าเตือนของ ngrok ฟรี** บนมือถือ (DEC-05 ตัดสินจากผลทดสอบจริง)
3. ~~`--json-schema` กับ stream-json ค้างไว้~~ ไม่ใช้ ตัวตัดสินตอบ `YES`/`NO` แล้ว parse (ตรวจกับ agy จริงแล้วว่า stdin แบบ stream-json ใช้ได้ ดู §10.3)
4. **ข้อความ error ของ agy** ตอนโควตาหมด/ต่อ conversation ไม่ได้ เป็นอย่างไร (ต้องจับรูปแบบก่อนเขียนตัวแยกประเภท)
5. ~~schema ของ `conversation_summaries.db`~~ ตรวจแล้วในขั้น Test: ตาราง `conversation_summaries`, `conversations_fts` (FTS5 หลายแถวต่อ id), `conversation_parents` ลบแถวตาม `conversation_id` (ดู REQUIREMENTS OQ-6)
6. **`AGY_CLI_AUTO_COMPACT_OVERRIDE` ใช้ผลในโหมด `-p` ไหม** (AC-FR-21.3 ตรวจแค่ว่าตั้ง env ส่วนผลจริงตรวจด้วย AC-FR-21.4 `[HUMAN]`)
7. **`quotedMessageId` และ id ข้อความที่ push** ของ LINE มีให้ใช้ตามที่คิด (ตรวจกับ API จริงตอนต่อ LINE)
8. **ความเร็วชั้น 2 แบบ warm** วัดซ้ำด้วยข้อความจริง
9. **OQ-1, OQ-2, OQ-4, OQ-5, OQ-7, OQ-8** ใน REQUIREMENTS ยังเปิดอยู่

## 13. ตารางครอบคลุม: ข้อกำหนด → โมดูล

| FR / NFR | โมดูลหลัก | DEC |
|---|---|---|
| FR-01, FR-02, FR-03 | webhook, store, line | DEC-17 |
| FR-04 | context, store | DEC-20 |
| FR-05 | webhook, store | |
| FR-06, FR-07 | webhook, config | DEC-02 |
| FR-08 | webhook, outbox | |
| FR-09 | purge | DEC-12 |
| FR-10 | trigger | |
| FR-11 | classifier | DEC-04, DEC-15, DEC-16 |
| FR-12 | trigger, queue | |
| FR-13 | runner, context | DEC-03 |
| FR-14 | queue, outbox | DEC-09 |
| FR-15 | progress, runner | DEC-07 |
| FR-16 | sanitize, outbox | DEC-08 |
| FR-17 | runner | DEC-11 |
| FR-18 | queue | DEC-18 |
| FR-19 | runner, outbox, index | DEC-10, DEC-13, DEC-21 |
| FR-20 | outbox, progress | DEC-07, DEC-09 |
| FR-21 | runner, agy | DEC-03 |
| FR-22 | context, runner, web | DEC-06 |
| FR-23 | context | |
| FR-24 | context, runner | |
| FR-25, FR-26, FR-28 | web, runner, context | DEC-05, DEC-06 |
| FR-27 | runner (agy search_web) | |
| FR-29 | context (prompts/system.md) | |
| FR-30 | sanitize, prompts | DEC-08 |
| FR-31 | ขั้นตอนซ้อม (ไม่ใช่โค้ด) | DEC-14 |
| NFR-01 | webhook | |
| NFR-02 | store | |
| NFR-03 | config, log | DEC-02 |

## 14. เกณฑ์ผ่านประตูขั้น 2

- [ ] ทุก FR/NFR มีโมดูลรองรับ (ส่วนที่ 13)
- [ ] ทุกการตัดสินใจหลักมีทางเลือกที่ไม่เลือกและเหตุผล (ส่วนที่ 2)
- [ ] ข้อที่ผมตัดสินเอง (ส่วนที่ 11) คนตรวจแล้ว
- [ ] ข้อที่ยังไม่ยืนยัน (ส่วนที่ 12) มีที่ตรวจและรู้ว่าตรวจในขั้นไหน
- [ ] การแก้ไข REQUIREMENTS ในส่วนที่ 10 ของไฟล์นั้น คนอนุมัติแล้ว
- [ ] **คนเลือกแบบและอนุมัติ** ก่อนเข้าขั้น 3 Test
