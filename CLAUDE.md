# CLAUDE.md — พี่ส้ม

โปรเจกต์นี้ทำตาม development cycle ด้านล่างเสมอ อ่าน `docs/Intent.md` เพื่อเข้าใจเป้าหมายก่อนเริ่มงานทุกครั้ง

## Development Cycle

```
Intent + Spec  →  Design  →  Test  →  Implement  →  Verify  →  Release
```

| ขั้น | ผลลัพธ์ | ประตู (คนต้องทำ) |
|---|---|---|
| 1. Intent + Spec | `INTENT.md`, `REQUIREMENTS.md` | คนอนุมัติ intent และ AC (acceptance criteria) |
| 2. Design | `DESIGN.md`, `CLAUDE.md` | คนเลือกแบบ |
| 3. Test | ไฟล์ test จาก AC | test ต้อง fail ก่อน |
| 4. Implement | code, หน้าเว็บ | test ผ่าน + คนอ่าน diff |
| 5. Verify | test, review | คนตัดสินว่าแก้ code หรือแก้ spec |
| 6. Release | git tag | checklist ผ่าน |

## ที่เก็บเอกสาร

- เอกสาร `.md` ทั้งหมดอยู่ใน `docs/` (เช่น `docs/Intent.md`, `docs/REQUIREMENTS.md`, `docs/DESIGN.md`)
- ยกเว้น `README.md` และ `CLAUDE.md` ที่อยู่ root (CLAUDE.md ต้องอยู่ root เพื่อให้ Claude Code อ่านเจอ)
- สร้างเอกสารใหม่ที่ `docs/` เสมอ

## กฎการทำงาน

- ทุกขั้นมีคนตรวจก่อนไปขั้นถัดไป ห้ามข้ามประตู ต้องรอคนอนุมัติ
- ย้อนกลับได้เสมอ เช่น ตอน Implement เจอกรณีที่ spec ไม่ได้เขียนไว้ ให้ทำตามลำดับนี้:
  1. เพิ่ม AC ใน `REQUIREMENTS.md`
  2. เพิ่ม test
  3. แก้ code
- ห้ามแก้ code อย่างเดียว ไม่งั้นไฟล์ spec จะไม่ตรงกับ code ที่ทำจริง
- เขียน test จาก AC ก่อนเขียน code และต้องเห็น test fail ก่อน
- ก่อน Release ต้องผ่าน checklist แล้วติด git tag
