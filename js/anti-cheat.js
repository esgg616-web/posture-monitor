// anti-cheat.js — ตรวจว่าเป็นคนจริง ไม่ใช่ภาพนิ่ง/รูปถ่ายตั้งหน้ากล้อง
//
// คนจริงที่นั่งนิ่งที่สุดก็ยังโยกตัวตามการหายใจและกะพริบตาเป็นระยะ
// ภาพถ่ายจะมีแค่ jitter ความถี่สูงของโมเดล ซึ่งถูกเฉลี่ยทิ้งเมื่อรวมเป็นช่วงละ 1 วินาที
import { LM, vis } from './metrics.js';

const POINTS = [LM.NOSE, LM.LEFT_EYE, LM.RIGHT_EYE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER];

/** ส่วนเบี่ยงเบนมาตรฐานของค่าเฉลี่ยรายช่วง (เฉลี่ยทุกจุด, ทั้ง x และ y) */
export function binnedStd(samples, binSec) {
  if (samples.length < 2) return null;
  const bins = new Map();
  for (const s of samples) {
    const b = Math.floor(s.t / binSec);
    const acc = bins.get(b) ?? { n: 0, sum: s.pts.map(() => ({ x: 0, y: 0, n: 0 })) };
    s.pts.forEach((p, k) => { if (p) { acc.sum[k].x += p.x; acc.sum[k].y += p.y; acc.sum[k].n++; } });
    acc.n++;
    bins.set(b, acc);
  }
  const means = [...bins.values()].map((b) => b.sum.map((s) => (s.n ? { x: s.x / s.n, y: s.y / s.n } : null)));
  if (means.length < 3) return null;
  let total = 0;
  let count = 0;
  for (let k = 0; k < POINTS.length; k++) {
    const series = means.map((m) => m[k]).filter(Boolean);
    if (series.length < 3) continue;
    for (const axis of ['x', 'y']) {
      const mu = series.reduce((a, p) => a + p[axis], 0) / series.length;
      const v = series.reduce((a, p) => a + (p[axis] - mu) ** 2, 0) / series.length;
      total += Math.sqrt(v);
      count++;
    }
  }
  return count ? total / count : null;
}

export class LivenessDetector {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.buf = [];
    this.t0 = null;
    this.lastMoveT = null;
    this.lastBlinkT = null;
    this.lastFaceT = -Infinity;
    this.lastEval = -Infinity;
    this.std = null;
    this.suspicious = false;
  }

  /**
   * @param {number} t วินาที
   * @param {Array} lm landmarks ดิบ
   * @param {number} shoulderWidthNorm ความกว้างไหล่ (สัดส่วนความกว้างภาพ)
   * @param {number} aspect ความกว้าง/ความสูงภาพ
   * @param {number|null} blink คะแนนหลับตา 0–1 จาก Face (null = ไม่มีข้อมูลใบหน้า)
   */
  update(t, lm, shoulderWidthNorm, aspect, blink) {
    const c = this.cfg;
    this.t0 ??= t;
    this.lastMoveT ??= t;

    if (blink != null) {
      this.lastFaceT = t;
      if (blink >= c.blinkThreshold) this.lastBlinkT = t;
    }

    const sw = Math.max(shoulderWidthNorm || 0, 0.02);
    // ตำแหน่ง ÷ ความกว้างไหล่ → ไม่ขึ้นกับระยะห่างกล้อง
    const pts = POINTS.map((i) => (vis(lm[i]) > 0.5 ? { x: (lm[i].x * aspect) / (sw * aspect), y: lm[i].y / (sw * aspect) } : null));
    this.buf.push({ t, pts });
    while (this.buf.length && t - this.buf[0].t > c.windowSec) this.buf.shift();

    if ((t - this.lastEval) * 1000 >= c.evalEveryMs && this.buf.length && t - this.buf[0].t >= c.windowSec * 0.5) {
      this.lastEval = t;
      this.std = binnedStd(this.buf, c.binSec);
      const threshold = this.suspicious ? c.recoverStd : c.minStd;
      if (this.std == null || this.std >= threshold) this.lastMoveT = t;
    }

    const stillFor = t - this.lastMoveT;
    const faceRecent = t - this.lastFaceT < 2;
    const noBlinkFor = t - (this.lastBlinkT ?? this.t0);
    this.suspicious = faceRecent
      ? stillFor >= c.stillSec && noBlinkFor >= c.blinkTimeoutSec
      : stillFor >= c.noFaceStillSec;

    return { live: !this.suspicious, std: this.std, stillFor, noBlinkFor };
  }
}
