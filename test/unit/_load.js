// โหลดโมดูลของ src ตอนรันแต่ละเทสต์ เพื่อให้ผลล้มรายข้อ (ไม่ล้มทั้งไฟล์) ตอนที่ src ยังไม่มี
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const load = (name) => import(pathToFileURL(path.join(root, 'src', name)).href);
