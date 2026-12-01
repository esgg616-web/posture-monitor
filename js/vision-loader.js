// vision-loader.js — โหลด MediaPipe Tasks Vision ครั้งเดียว ใช้ร่วมกันระหว่าง Pose และ Face
import { VISION_BUNDLE_URL, WASM_PATH } from './config.js';

let visionModule = null;
let filesetPromise = null;

export async function loadVision() {
  try {
    visionModule ??= await import(VISION_BUNDLE_URL);
    filesetPromise ??= visionModule.FilesetResolver.forVisionTasks(WASM_PATH);
    return { vision: visionModule, fileset: await filesetPromise };
  } catch (err) {
    filesetPromise = null; // ให้กด "ลองอีกครั้ง" แล้วโหลดใหม่ได้
    throw err;
  }
}

/** สร้าง task ด้วย GPU ก่อน ถ้าไม่ได้ค่อยใช้ CPU */
export async function createWithFallback(TaskClass, fileset, makeOptions) {
  try {
    return { task: await TaskClass.createFromOptions(fileset, makeOptions('GPU')), delegate: 'GPU' };
  } catch (err) {
    console.warn(`[vision] GPU ไม่พร้อมสำหรับ ${TaskClass.name ?? 'task'} ใช้ CPU แทน:`, err);
    return { task: await TaskClass.createFromOptions(fileset, makeOptions('CPU')), delegate: 'CPU' };
  }
}

/** ตัวช่วยให้ timestamp เพิ่มขึ้นเสมอ (MediaPipe บังคับ) */
export function monotonic() {
  let last = -1;
  return (nowMs) => (last = Math.max(Math.round(nowMs), last + 1));
}
