// scoring.js — Hysteresis (เกณฑ์สองระดับ) + ความรุนแรงรวม + ระบบสะสมภาระท่าเสีย (ฟังก์ชัน/คลาสล้วน)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * ให้สถานะแบบมีความจำ: เข้า warn ที่ dev ≥ warn แต่ต้องลงต่ำกว่า warn − margin จึงกลับเป็น good
 * (bad ทำงานแบบเดียวกัน) → ไม่กระพริบเมื่อนั่งคาบเส้น
 */
export class HysteresisGrader {
  constructor(ratio = 0.2) {
    this.ratio = ratio;
    this.state = {};
  }

  reset() { this.state = {}; }

  grade(id, dev, warn, bad) {
    if (dev == null || !Number.isFinite(dev)) { delete this.state[id]; return 'na'; }
    const prev = this.state[id] ?? 'good';
    const h = this.ratio * warn;
    let s;
    if (dev >= bad) s = 'bad';
    else if (prev === 'bad' && dev >= bad - h && dev >= warn) s = 'bad';
    else if (dev >= warn) s = 'warn';
    else if ((prev === 'warn' || prev === 'bad') && dev >= warn - h) s = 'warn';
    else s = 'good';
    this.state[id] = s;
    return s;
  }

  /** ใส่ status + penalty ให้ทุกรายการ (แก้ในตัว และคืนค่าเดิม) */
  apply(items) {
    for (const it of Object.values(items)) {
      it.status = it.available ? this.grade(it.specKey, it.dev, it.warn, it.bad) : 'na';
      it.penalty = penaltyFor(it.status, it.dev, it.warn, it.bad);
    }
    return items;
  }
}

/** โทษ 0..1 ตามสถานะ: good = 0, warn = 0.3–1 ตามความรุนแรง, bad ≥ 0.8 */
export function penaltyFor(status, dev, warn, bad) {
  if (status === 'good' || status === 'na') return 0;
  if (!(bad > warn)) return 1;
  const p = 0.4 + 0.6 * clamp((dev - warn) / (bad - warn), 0, 1);
  if (status === 'bad') return Math.max(p, 0.8);
  return dev < warn ? 0.3 : p; // อยู่ในโซน hysteresis
}

/** ความรุนแรงรวม 0..1 (เฉลี่ยถ่วงน้ำหนักเฉพาะตัวชี้วัดที่วัดได้) */
export function severityOf(items, weights) {
  let w = 0;
  let p = 0;
  for (const it of Object.values(items)) {
    if (it.status === 'na' || it.status == null) continue;
    const wk = weights[it.key] ?? 0;
    w += wk;
    p += wk * (it.penalty ?? 0);
  }
  return w > 0 ? p / w : 0;
}

/** ปัญหาที่พบตอนนี้เป็นแค่ "ก้มจด/ก้มอ่าน" หรือไม่ (ได้เวลาอนุโลมนานกว่า) */
export function isWritingPose(items) {
  const flagged = Object.values(items).filter((i) => i.status === 'warn' || i.status === 'bad');
  return flagged.length > 0
    && flagged.some((i) => i.key === 'pitch')
    && flagged.every((i) => ['pitch', 'neck', 'forward'].includes(i.key));
}

/**
 * ภาระท่าเสียสะสม 0–100%
 *  - ท่าเสียต้องค้างเกินเวลาอนุโลมก่อนจึงเริ่มสะสม
 *  - อัตราสะสม ∝ ความรุนแรง (เสียเล็กน้อยช้า เสียมากเร็ว)
 *  - นั่งดี → ค่อย ๆ ลดลง
 *  - ขยับตัว/หันหัว/เอื้อม/ปรับเทียบ → หยุดนับ
 */
export class FatigueAccumulator {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.load = 0;
    this.badFor = 0;
    this.lastAlert = -Infinity;
    this.alarmed = false;
  }

  /**
   * @param {{severity:number, paused:boolean, writing:boolean, dt:number, now:number, writingGraceSec?:number|null}} p now = วินาที
   */
  update({ severity, paused, writing = false, dt, now, writingGraceSec = null }) {
    const c = this.cfg;
    dt = clamp(dt || 0, 0, c.maxDt);
    let phase;
    let graceLeft = 0;
    let alert = false;

    if (paused) {
      this.badFor = 0;   // ขยับตัว = ไม่ได้ค้างท่า → เริ่มนับอนุโลมใหม่
      phase = 'paused';
    } else if (severity <= 0) {
      this.badFor = 0;
      this.load = Math.max(0, this.load - (100 / c.recoverFullSec) * dt);
      phase = this.load > 0 ? 'recovering' : 'steady';
    } else {
      this.badFor += dt;
      const grace = writing ? (writingGraceSec ?? c.writingGraceSec) : c.graceSec;
      if (this.badFor < grace) {
        phase = writing ? 'grace-writing' : 'grace';
        graceLeft = grace - this.badFor;
      } else {
        this.load = Math.min(100, this.load + (100 / c.fullSec) * severity * dt);
        phase = 'accumulating';
      }
    }

    if (this.load >= 100 && now - this.lastAlert >= c.cooldownSec) {
      alert = true;
      this.alarmed = true;
      this.lastAlert = now;
      this.load = c.alertResetTo;
    }
    if (this.alarmed && this.load < c.rearmBelow) this.alarmed = false;

    return { load: this.load, health: 100 - this.load, phase, graceLeft, alert, alarmed: this.alarmed };
  }
}
