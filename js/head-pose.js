// head-pose.js — มุมศีรษะจริง, ระยะห่างจากม่านตา, ความกว้างใบหน้า (ฟังก์ชันล้วน ทดสอบได้)
//
// ระบบพิกัดของ facial transformation matrix (MediaPipe metric space):
//   right-handed, y ชี้ขึ้น, ใบหน้าที่มองตรงเข้ากล้องจะมีแกน z ของหน้าชี้มาทางกล้อง

const DEG = 180 / Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const FACE_LM = {
  CHEEK_R: 234,      // ขอบหน้าด้านขวาของผู้ใช้ (ซ้ายของภาพ)
  CHEEK_L: 454,
  IRIS_A: [469, 470, 471, 472],   // ขอบม่านตาข้างหนึ่ง (ขวา, บน, ซ้าย, ล่าง)
  IRIS_B: [474, 475, 476, 477],
};

/** จุดบนใบหน้าที่ต้องกรองด้วย One Euro Filter */
export const FACE_KEY_INDICES = [FACE_LM.CHEEK_R, FACE_LM.CHEEK_L, 468, ...FACE_LM.IRIS_A, 473, ...FACE_LM.IRIS_B];

/**
 * ดึงเมทริกซ์หมุน 3×3 จาก 4×4 (ตรวจเองว่าเป็น column-major หรือ row-major
 * จากตำแหน่งของค่าการเลื่อนแกน z ซึ่งมีค่ามากเสมอเพราะหน้าอยู่ห่างกล้องหลายสิบ ซม.)
 */
export function rotationFromMatrix(data) {
  if (!data || data.length < 16) return null;
  const colMajor = Math.abs(data[14]) >= Math.abs(data[11]);
  const at = (r, c) => (colMajor ? data[c * 4 + r] : data[r * 4 + c]);
  return [
    [at(0, 0), at(0, 1), at(0, 2)],
    [at(1, 0), at(1, 1), at(1, 2)],
    [at(2, 0), at(2, 1), at(2, 2)],
  ];
}

/**
 * @returns {{pitch:number, yaw:number, roll:number}} องศา
 *   pitch + = ก้มหน้า, yaw = หันซ้าย/ขวา, roll = เอียงศีรษะ
 */
export function eulerFromRotation(R) {
  const f = { x: R[0][2], y: R[1][2], z: R[2][2] }; // ทิศที่ใบหน้าหันไป
  return {
    pitch: Math.atan2(-f.y, Math.hypot(f.x, f.z)) * DEG,
    yaw: Math.atan2(f.x, f.z) * DEG,
    roll: Math.atan2(R[1][0], R[0][0]) * DEG,
  };
}

export function focalFromFov(widthPx, hfovDeg) {
  return (widthPx / 2) / Math.tan((hfovDeg * Math.PI) / 360);
}

/** เส้นผ่านศูนย์กลางม่านตา (px) เฉลี่ยสองตา · ใช้ค่ามากสุดของแนวตั้ง/แนวนอนเพื่อลดผลจากการหันหน้า */
export function irisDiameterPx(lm, frame) {
  if (!lm || lm.length < 478) return null;
  const P = (i) => ({ x: lm[i].x * frame.width, y: lm[i].y * frame.height });
  const eye = ([a, b, c, d]) => Math.max(dist(P(a), P(c)), dist(P(b), P(d)));
  return (eye(FACE_LM.IRIS_A) + eye(FACE_LM.IRIS_B)) / 2;
}

export function distanceFromIrisCm(irisPx, focalPx, irisMm) {
  if (!(irisPx > 0) || !(focalPx > 0)) return null;
  return (focalPx * (irisMm / 10)) / irisPx;
}

function pairScore(blendshapes, left, right) {
  if (!blendshapes) return null;
  const pick = (name) => blendshapes.find((c) => c.categoryName === name)?.score;
  const l = pick(left);
  const r = pick(right);
  if (l == null && r == null) return null;
  return ((l ?? r) + (r ?? l)) / 2;
}

export const gazeDownScore = (bs) => pairScore(bs, 'eyeLookDownLeft', 'eyeLookDownRight');
/** คะแนนหลับตา 0–1 (ใช้ตรวจการกะพริบตา = คนจริง) */
export const blinkScore = (bs) => pairScore(bs, 'eyeBlinkLeft', 'eyeBlinkRight');

/**
 * รวมทุกค่าจากใบหน้า
 * @param {Array} lm 478 จุด normalized (กรองแล้ว)
 * @param {Float32Array|number[]|null} matrix 4×4
 * @param {Array|null} blendshapes
 * @param {{width:number,height:number}} frame
 * @param {{hfovDeg:number, irisMm:number}} opts
 */
export function computeFaceMetrics(lm, matrix, blendshapes, frame, { hfovDeg, irisMm }) {
  const out = { pitch: null, yaw: null, roll: null, gazeDown: gazeDownScore(blendshapes), blink: blinkScore(blendshapes) };

  const R = rotationFromMatrix(matrix);
  if (R) Object.assign(out, eulerFromRotation(R));

  out.focalPx = focalFromFov(frame.width, hfovDeg);
  out.irisPx = irisDiameterPx(lm, frame);
  out.distanceCm = distanceFromIrisCm(out.irisPx, out.focalPx, irisMm);

  const P = (i) => ({ x: lm[i].x * frame.width, y: lm[i].y * frame.height });
  out.faceWidthPx = dist(P(FACE_LM.CHEEK_R), P(FACE_LM.CHEEK_L));
  // ชดเชยการหันหน้า: ความกว้างที่เห็น ≈ ความกว้างจริง × cos(yaw)
  const cosYaw = Number.isFinite(out.yaw) ? Math.cos((out.yaw * Math.PI) / 180) : 1;
  out.faceWidthCorrected = out.faceWidthPx / Math.max(cosYaw, 0.5);

  return out;
}
