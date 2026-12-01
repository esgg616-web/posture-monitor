// one-euro.js — One Euro Filter (Casiez et al., 2012)
// ลดอาการสั่นตอนอยู่นิ่ง แต่ยังตอบสนองเร็วตอนขยับ (ดีกว่า EMA ที่หน่วงเท่ากันทุกกรณี)

class LowPass {
  constructor() { this.y = null; }
  filter(x, a) {
    this.y = this.y === null ? x : a * x + (1 - a) * this.y;
    return this.y;
  }
}

function smoothingAlpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  constructor({ minCutoff = 1.0, beta = 0.0, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = new LowPass();
    this.dx = new LowPass();
    this.tPrev = null;
  }

  /** @param {number} value  @param {number} tSec เวลาเป็นวินาที */
  filter(value, tSec) {
    if (this.tPrev === null || !Number.isFinite(this.x.y)) {
      this.tPrev = tSec;
      this.dx.y = 0;
      return this.x.filter(value, 1);
    }
    const dt = Math.max(tSec - this.tPrev, 1e-3);
    this.tPrev = tSec;
    const dValue = (value - this.x.y) / dt;
    const edx = this.dx.filter(dValue, smoothingAlpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, smoothingAlpha(cutoff, dt));
  }
}

const xyz = (params) => [0, 1, 2].map(() => new OneEuroFilter(params));

/** กรองจุดข้อต่อทั้งชุด (x, y, z) */
export class LandmarkSmoother {
  constructor(params, count = 33) {
    this.params = params;
    this.count = count;
    this.reset();
  }

  reset() {
    this.filters = Array.from({ length: this.count }, () => xyz(this.params));
  }

  apply(landmarks, tSec) {
    return landmarks.map((lm, i) => {
      const f = this.filters[i];
      if (!f) return lm;
      return { ...lm, x: f[0].filter(lm.x, tSec), y: f[1].filter(lm.y, tSec), z: f[2].filter(lm.z ?? 0, tSec) };
    });
  }
}

/** กรองเฉพาะบางจุด (เช่น 13 จุดสำคัญจาก 478 จุดบนใบหน้า) — จุดอื่นคงค่าเดิม */
export class SubsetSmoother {
  constructor(params, indices) {
    this.params = params;
    this.indices = indices;
    this.reset();
  }

  reset() {
    this.filters = new Map(this.indices.map((i) => [i, xyz(this.params)]));
  }

  apply(landmarks, tSec) {
    const out = landmarks.slice();
    for (const [i, f] of this.filters) {
      const lm = landmarks[i];
      if (!lm) continue;
      out[i] = { ...lm, x: f[0].filter(lm.x, tSec), y: f[1].filter(lm.y, tSec), z: f[2].filter(lm.z ?? 0, tSec) };
    }
    return out;
  }
}

/** กรองค่าตัวเลขรายฟิลด์ (เช่น pitch/yaw/roll) — ค่า null จะผ่านไปโดยไม่กรองและรีเซ็ตฟิลด์นั้น */
export class ScalarSmoother {
  constructor(params, keys) {
    this.params = params;
    this.keys = keys;
    this.reset();
  }

  reset() {
    this.filters = Object.fromEntries(this.keys.map((k) => [k, new OneEuroFilter(this.params)]));
  }

  apply(obj, tSec) {
    const out = { ...obj };
    for (const k of this.keys) {
      if (Number.isFinite(obj[k])) out[k] = this.filters[k].filter(obj[k], tSec);
      else this.filters[k].reset();
    }
    return out;
  }
}
