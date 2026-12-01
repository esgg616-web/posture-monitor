// calibration.js — ตัวเก็บตัวอย่างสำหรับปรับเทียบ, เรียนรู้อัตโนมัติ, ตรวจกล้องขยับ (คลาสล้วน ทดสอบได้)
import { LM, vis } from './metrics.js';
import { summarize, passesStandard } from './profile.js';

/**
 * เก็บตัวอย่างค่าตัวชี้วัดเป็นช่วงเวลา
 * phase: prep (นับถอยหลัง) → waitStill (ถ้าต้องนิ่ง) → capture → done | timeout
 */
export class Capture {
  constructor({ prepSec = 0, captureSec, requireStill = false, stillSec = 0, intervalMs = 100, timeoutSec = Infinity, minSamples = 5 }) {
    Object.assign(this, { prepSec, captureSec, requireStill, stillSec, intervalMs, timeoutSec, minSamples });
    this.samples = [];
    this.phase = 'idle';
  }

  start(t) {
    this.t0 = t;
    this.samples = [];
    this.lastSample = -Infinity;
    this.stillSince = null;
    this.phase = this.prepSec > 0 ? 'prep' : this.requireStill ? 'waitStill' : 'capture';
    this.captureStart = this.phase === 'capture' ? t : null;
    return this;
  }

  /** @param {{ok:boolean, still:boolean}} f */
  add(t, values, { ok, still }) {
    if (this.phase === 'done' || this.phase === 'timeout' || this.phase === 'idle') return;
    if (t - this.t0 > this.timeoutSec) { this.phase = 'timeout'; return; }

    if (this.phase === 'prep') {
      if (t - this.t0 < this.prepSec) return;
      this.phase = this.requireStill ? 'waitStill' : 'capture';
      if (this.phase === 'capture') this.captureStart = t;
    }

    if (this.phase === 'waitStill') {
      if (ok && still) {
        this.stillSince ??= t;
        if (t - this.stillSince >= this.stillSec) { this.phase = 'capture'; this.captureStart = t; }
      } else {
        this.stillSince = null;
      }
      return;
    }

    if (this.phase === 'capture') {
      if (this.requireStill && !still) {   // ขยับระหว่างเก็บ → เริ่มเก็บใหม่
        this.phase = 'waitStill';
        this.stillSince = null;
        this.samples = [];
        return;
      }
      if (ok && t * 1000 - this.lastSample >= this.intervalMs) {
        this.samples.push(values);
        this.lastSample = t * 1000;
      }
      if (t - this.captureStart >= this.captureSec) this.phase = 'done';
    }
  }

  status(t) {
    switch (this.phase) {
      case 'prep': return { phase: 'prep', countdown: Math.ceil(this.prepSec - (t - this.t0)), progress: 0 };
      case 'waitStill': return { phase: 'waitStill', progress: 0 };
      case 'capture': return { phase: 'capture', progress: Math.min(1, (t - this.captureStart) / this.captureSec) };
      default: return { phase: this.phase, progress: this.phase === 'done' ? 1 : 0 };
    }
  }

  result() {
    return { ok: this.samples.length >= this.minSamples, count: this.samples.length, medians: summarize(this.samples) };
  }
}

/**
 * เรียนรู้ท่าปกติอัตโนมัติในช่วงแรกของการใช้งาน
 * คัดเฉพาะตัวอย่างที่ (1) ข้อมูลชัด (2) นิ่ง (3) ผ่านเกณฑ์มาตรฐาน
 */
export class AutoCalibrator {
  constructor(cfg) {
    this.cfg = cfg;
    this.active = false;
    this.samples = [];
  }

  start(t) {
    this.active = true;
    this.t0 = t;
    this.resetSamples();
  }

  resetSamples() {
    this.samples = [];
    this.lastSample = -Infinity;
  }

  stop() { this.active = false; }

  /** @param {boolean} standard true = รับเฉพาะตัวอย่างที่ผ่านเกณฑ์มาตรฐาน (โหมด Accessibility ใช้ false) */
  add(t, values, ok, { standard = true } = {}) {
    if (!this.active || !ok) return;
    if (standard ? !passesStandard(values) : !Number.isFinite(values.neckAngle) && !Number.isFinite(values.shoulderTilt)) return;
    if ((t - this.lastSample) * 1000 < this.cfg.sampleIntervalMs) return;
    this.samples.push({ t, values });
    this.lastSample = t;
  }

  progress() {
    if (!this.samples.length) return 0;
    const span = this.samples.at(-1).t - this.samples[0].t;
    return Math.min(1, Math.min(this.samples.length / this.cfg.minSamples, span / this.cfg.minSpanSec));
  }

  /** @returns {null | {done:true, ok:boolean, medians?:object}} */
  check(t) {
    if (!this.active) return null;
    if (this.progress() >= 1) {
      this.active = false;
      return { done: true, ok: true, medians: summarize(this.samples.map((s) => s.values)) };
    }
    if (t - this.t0 > this.cfg.windowSec) {
      this.active = false;
      return { done: true, ok: false };
    }
    return null;
  }
}

/** ประวัติค่าตัวชี้วัดย้อนหลังสั้น ๆ (ใช้หาค่า "ก่อนกล้องขยับ") */
export class MetricHistory {
  constructor(keepSec = 5) { this.keepSec = keepSec; this.items = []; }
  push(t, values) {
    this.items.push({ t, values });
    while (this.items.length && t - this.items[0].t > this.keepSec) this.items.shift();
  }
  window(t0, t1) { return this.items.filter((i) => i.t >= t0 && i.t <= t1).map((i) => i.values); }
  clear() { this.items = []; }
}

/**
 * ตรวจ "กล้องขยับ": ทุกจุดบนร่างกาย (หัว หู ไหล่ ...) เลื่อนไปทางเดียวกันพร้อมกันอย่างรวดเร็ว
 * ต่างจากคนเปลี่ยนท่าที่แต่ละส่วนเคลื่อนต่างกัน (เช่น โน้มหัวแต่ไหล่อยู่ที่เดิม)
 */
const SHIFT_POINTS = [LM.NOSE, LM.LEFT_EYE, LM.RIGHT_EYE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];

export class CameraShiftDetector {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.buf = [];
    this.lastShift = -Infinity;
    this.last = null;
  }

  /**
   * @param {Array} lm landmarks ดิบ (ยังไม่กรอง เพื่อไม่ให้ filter หน่วง)
   * @param {number} t วินาที
   * @param {number} aspect ความกว้าง/ความสูงของภาพ
   */
  update(lm, t, aspect = 16 / 9) {
    const c = this.cfg;
    const pts = SHIFT_POINTS.map((i) => ({ x: lm[i].x * aspect, y: lm[i].y, v: vis(lm[i]) }));
    this.buf.push({ t, pts });
    while (this.buf.length && t - this.buf[0].t > 1) this.buf.shift();

    let ref = null;
    for (const b of this.buf) { if (t - b.t >= c.windowSec) ref = b; else break; }
    if (!ref || t - this.lastShift < c.cooldownSec) return false;

    const d = [];
    pts.forEach((p, k) => {
      const q = ref.pts[k];
      if (p.v > 0.5 && q.v > 0.5) d.push({ x: p.x - q.x, y: p.y - q.y });
    });
    const sh = [5, 6].map((k) => ref.pts[k]);
    if (d.length < 5 || sh.some((s) => s.v < 0.5)) return false;

    const sw = Math.hypot(sh[0].x - sh[1].x, sh[0].y - sh[1].y);
    const mean = { x: d.reduce((a, v) => a + v.x, 0) / d.length, y: d.reduce((a, v) => a + v.y, 0) / d.length };
    const mMag = Math.hypot(mean.x, mean.y);
    const avgMag = d.reduce((a, v) => a + Math.hypot(v.x, v.y), 0) / d.length;
    if (sw <= 0 || mMag / sw < c.minMove || avgMag === 0) return false;

    const coherence = mMag / avgMag;
    const ux = mean.x / mMag;
    const uy = mean.y / mMag;
    const minAligned = Math.min(...d.map((v) => (v.x * ux + v.y * uy) / mMag));
    this.last = { coherence, minAligned, move: mMag / sw };

    if (coherence >= c.coherence && minAligned >= c.minAligned) {
      this.lastShift = t;
      this.buf = [];
      return true;
    }
    return false;
  }
}
