// ตัวช่วยสร้างท่าจำลองสำหรับเทสต์
import { LM } from '../js/metrics.js';

export const FRAME = { width: 1280, height: 720 };

/** ผู้ใช้หันหน้าเข้ากล้อง (ไหล่ซ้ายของผู้ใช้อยู่ทางขวาของภาพ) */
export function makePose({ headForwardM = 0, tiltPx = 0, trunkForwardM = 0, handAtChin = false, shiftX = 0, shiftY = 0, hips = true } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.1 }));
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.1 }));
  const set = (i, x, y, wx, wy, wz) => {
    lm[i] = { x: x + shiftX, y: y + shiftY, z: 0, visibility: 0.99 };
    world[i] = { x: wx, y: wy, z: wz, visibility: 0.99 };
  };
  const sy = 0.55;
  set(LM.LEFT_SHOULDER, 0.62, sy + tiltPx / FRAME.height, 0.19, -0.5, -trunkForwardM);
  set(LM.RIGHT_SHOULDER, 0.38, sy, -0.19, -0.5, -trunkForwardM);
  set(LM.LEFT_EAR, 0.55, 0.32, 0.07, -0.75, -headForwardM - trunkForwardM);
  set(LM.RIGHT_EAR, 0.45, 0.32, -0.07, -0.75, -headForwardM - trunkForwardM);
  set(LM.LEFT_EYE, 0.52, 0.30, 0.03, -0.77, -0.1);
  set(LM.RIGHT_EYE, 0.48, 0.30, -0.03, -0.77, -0.1);
  set(LM.NOSE, 0.5, 0.33, 0, -0.74, -0.1);
  set(LM.MOUTH_LEFT, 0.52, 0.38, 0.02, -0.7, -0.09);
  set(LM.MOUTH_RIGHT, 0.48, 0.38, -0.02, -0.7, -0.09);
  if (hips) {
    set(LM.LEFT_HIP, 0.58, 0.95, 0.12, 0, 0);
    set(LM.RIGHT_HIP, 0.42, 0.95, -0.12, 0, 0);
  }
  if (handAtChin) set(LM.LEFT_WRIST, 0.505, 0.43, 0, -0.68, -0.15);
  else set(LM.LEFT_WRIST, 0.6, 0.9, 0.2, -0.1, -0.1);
  return { lm, world };
}

/** ผลใบหน้าจำลอง */
export function makeFace({ pitch = 0, yaw = 0, gazeDown = 0.1, faceWidthPx = 160, distanceCm = 60 } = {}) {
  return { pitch, yaw, roll: 0, gazeDown, faceWidthPx, faceWidthCorrected: faceWidthPx, distanceCm, focalPx: 1065 };
}

/** เมทริกซ์ 4×4 จากการหมุน (pitch ก้ม, yaw หัน) + เลื่อนแกน z */
export function makeMatrix({ pitch = 0, yaw = 0, roll = 0, tz = -50, columnMajor = true } = {}) {
  const r = (d) => (d * Math.PI) / 180;
  const [a, b, c] = [r(pitch), r(yaw), r(roll)];
  // R = Ry(yaw) · Rx(pitch) · Rz(roll)
  const Rx = [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Ry = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]];
  const Rz = [[Math.cos(c), -Math.sin(c), 0], [Math.sin(c), Math.cos(c), 0], [0, 0, 1]];
  const mul = (A, B) => A.map((row, i) => B[0].map((_, j) => row.reduce((s, _v, k) => s + A[i][k] * B[k][j], 0)));
  const R = mul(mul(Ry, Rx), Rz);
  const M = [[...R[0], 0], [...R[1], 0], [...R[2], tz], [0, 0, 0, 1]];
  const data = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) data.push(columnMajor ? M[j][i] : M[i][j]);
  return data;
}

export function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
