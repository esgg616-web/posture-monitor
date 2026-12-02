// head-pose.js — มุมศีรษะจริง, ระยะห่างจากม่านตา, ความกว้างใบหน้า (ฟังก์ชันล้วน ทดสอบได้)
//
// ระบบพิกัดของ facial transformation matrix (MediaPipe metric space):
//   right-handed, y ชี้ขึ้น, ใบหน้าที่มองตรงเข้ากล้องจะมีแกน z ของหน้าชี้มาทางกล้อง

const DEG = 180 / Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const FACE_LM = {
  FOREHEAD: 10,      // กลางหน้าผาก
  CHIN: 152,         // ปลายคาง
  CHEEK_R: 234,      // ขอบหน้าด้านขวาของผู้ใช้ (ซ้ายของภาพ)
  CHEEK_L: 454,
  IRIS_A: [469, 470, 471, 472],   // ขอบม่านตาข้างหนึ่ง (ขวา, บน, ซ้าย, ล่าง)
  IRIS_B: [474, 475, 476, 477],
};

/** จุดบนใบหน้าที่ต้องกรองด้วย One Euro Filter */
export const FACE_KEY_INDICES = [FACE_LM.FOREHEAD, FACE_LM.CHIN, FACE_LM.CHEEK_R, FACE_LM.CHEEK_L, 468, ...FACE_LM.IRIS_A, 473, ...FACE_LM.IRIS_B];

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

/**
 * มุมก้มศีรษะจากจุดบนใบหน้าโดยตรง (วิธีที่ 2 — ใช้ตรวจทิศของวิธีเมทริกซ์)
 * ระบบพิกัดของ Face Landmarker (ตามเอกสาร): y ภาพชี้ลง, z ยิ่งน้อย = ยิ่งใกล้กล้อง, z สเกลเดียวกับ x
 * ก้มหน้า → คางถอยห่างกล้อง (z มากขึ้น) และหน้าผากเข้าใกล้กล้อง → ค่าบวก
 * ค่าสัมบูรณ์มี offset ตามรูปหน้าแต่ละคน ใช้ดู "ทิศ/การเปลี่ยนแปลง" เท่านั้น
 */
export function landmarkPitch(lm, frame) {
  const f = lm?.[FACE_LM.FOREHEAD];
  const c = lm?.[FACE_LM.CHIN];
  if (!f || !c || !Number.isFinite(f.z) || !Number.isFinite(c.z)) return null;
  const dy = (c.y - f.y) * frame.height;
  const dz = (c.z - f.z) * frame.width;
  if (dy <= 0) return null;
  return Math.atan2(dz, dy) * DEG;
}

/** ค่าสหสัมพันธ์ Pearson */
export function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    sxy += a * b; sxx += a * a; syy += b * b;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

const sd = (arr) => {
  const m = arr.reduce((a, b) => a + b, 0) / arr.length;
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length);
};

/**
 * ตรวจทิศมุมก้ม-เงยขณะใช้งานจริง: เทียบ pitch จากเมทริกซ์กับ pitch จากจุดบนใบหน้า
 * ต้องมีการก้ม-เงยจริงพอสมควร (SD ≥ 3°) จึงตัดสิน · สวนทางชัดเจน (r ≤ −0.5) → กลับเครื่องหมาย
 */
export class PitchSignVerifier {
  constructor({ window = 300, minSamples = 60, minSd = 3, threshold = 0.5 } = {}) {
    Object.assign(this, { window, minSamples, minSd, threshold });
    this.reset();
  }

  reset() {
    this.a = [];
    this.b = [];
    this.status = 'pending';   // 'pending' | 'ok' | 'flipped'
    this.r = null;
  }

  get sign() { return this.status === 'flipped' ? -1 : 1; }

  add(matrixPitch, lmPitch) {
    if (!Number.isFinite(matrixPitch) || !Number.isFinite(lmPitch)) return this.status;
    this.a.push(matrixPitch);
    this.b.push(lmPitch);
    if (this.a.length > this.window) { this.a.shift(); this.b.shift(); }
    if (this.a.length >= this.minSamples && sd(this.a) >= this.minSd && sd(this.b) >= this.minSd) {
      this.r = pearson(this.a, this.b);
      if (this.r != null && this.r >= this.threshold) this.status = 'ok';
      else if (this.r != null && this.r <= -this.threshold) this.status = 'flipped';
    }
    return this.status;
  }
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
  out.pitchLm = landmarkPitch(lm, frame);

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
