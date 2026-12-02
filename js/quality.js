// quality.js — ตรวจแสง กรอบภาพ และความเชื่อถือของข้อมูล + ติดตามการเคลื่อนไหว
import { LM, vis } from './metrics.js';
import { FACE } from './config.js';

export class LightMeter {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 48;
    this.canvas.height = 36;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.last = null;
  }

  measure(video) {
    const { width: W, height: H } = this.canvas;
    this.ctx.drawImage(video, 0, 0, W, H);
    const d = this.ctx.getImageData(0, 0, W, H).data;
    let all = 0, center = 0, outer = 0, nc = 0, no = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        all += l;
        const inCenter = x > W * 0.25 && x < W * 0.75 && y > H * 0.2 && y < H * 0.85;
        if (inCenter) { center += l; nc++; } else { outer += l; no++; }
      }
    }
    const mean = all / (W * H);
    const c = center / nc;
    const o = outer / no;
    this.last = {
      mean, center: c, outer: o,
      dark: mean < 45,
      bright: mean > 235,
      backlit: o - c > 45 && c < 110,
    };
    return this.last;
  }
}

/**
 * @returns {{level:'good'|'fair'|'poor', confidence:number, reasons:string[]}}
 */
export function assessQuality(lm, light, metrics) {
  if (metrics?.view === 'side') return assessSideQuality(lm, light, metrics);
  const hard = [];
  const soft = [];

  const earV = Math.max(vis(lm[LM.LEFT_EAR]), vis(lm[LM.RIGHT_EAR]));
  const parts = [vis(lm[LM.NOSE]), earV, vis(lm[LM.LEFT_SHOULDER]), vis(lm[LM.RIGHT_SHOULDER])];
  const confidence = parts.reduce((a, b) => a + b, 0) / parts.length;

  if (vis(lm[LM.LEFT_SHOULDER]) < 0.5 || vis(lm[LM.RIGHT_SHOULDER]) < 0.5) hard.push('เห็นไหล่ไม่ครบทั้งสองข้าง');
  if (earV < 0.3 || vis(lm[LM.NOSE]) < 0.5) hard.push('มองไม่เห็นใบหน้า/หูชัดเจน (สวมฮู้ดหรือหันหน้าออก?)');
  if (light?.dark) hard.push('แสงน้อยเกินไป');
  if (light?.backlit) soft.push('ย้อนแสง — ลองหันหน้าเข้าหาแสง');
  if (light?.bright) soft.push('แสงจ้าเกินไป');

  if (metrics?.valid) {
    if (Number.isFinite(metrics.distanceCm)) {
      // มีระยะจริงจากม่านตา → ใช้ค่านี้
      if (metrics.distanceCm > FACE.maxDistanceCm) soft.push(`อยู่ไกลกล้องเกินไป (~${Math.round(metrics.distanceCm)} ซม.)`);
      if (metrics.distanceCm < FACE.minDistanceCm) soft.push(`อยู่ใกล้กล้องเกินไป (~${Math.round(metrics.distanceCm)} ซม.)`);
    } else {
      if (metrics.shoulderWidthNorm < 0.12) soft.push('อยู่ไกลกล้องเกินไป');
      if (metrics.shoulderWidthNorm > 0.75) soft.push('อยู่ใกล้กล้องเกินไป');
    }
    const edge = (p) => p.x < 0.02 || p.x > 0.98 || p.y > 0.98;
    if (edge(lm[LM.LEFT_SHOULDER]) || edge(lm[LM.RIGHT_SHOULDER])) hard.push('ไหล่ล้นขอบภาพ');
  }

  let level = 'good';
  if (hard.length || confidence < 0.55) level = 'poor';
  else if (soft.length || confidence < 0.75) level = 'fair';

  return { level, confidence, reasons: [...hard, ...soft] };
}

/** มุมกล้องด้านข้าง: ต้องเห็นหูและไหล่ข้างที่หันเข้ากล้องชัด ๆ */
function assessSideQuality(lm, light, metrics) {
  const hard = [];
  const soft = [];
  const pairs = [[LM.LEFT_EAR, LM.LEFT_SHOULDER], [LM.RIGHT_EAR, LM.RIGHT_SHOULDER]];
  const best = Math.max(...pairs.map(([e, s]) => Math.min(vis(lm[e]), vis(lm[s]))));
  const confidence = best;
  if (!metrics?.valid) hard.push('มองไม่เห็นหูและไหล่ด้านที่หันเข้ากล้อง — หันข้างให้กล้องตรง ๆ');
  if (light?.dark) hard.push('แสงน้อยเกินไป');
  if (light?.backlit) soft.push('ย้อนแสง — ลองหันหน้าเข้าหาแสง');
  if (light?.bright) soft.push('แสงจ้าเกินไป');
  if (metrics?.valid) {
    if (metrics.shoulderWidthNorm < 0.06) soft.push('อยู่ไกลกล้องเกินไป');
    if (metrics.shoulderWidthNorm > 0.5) soft.push('อยู่ใกล้กล้องเกินไป');
    const edge = (p) => p.x < 0.02 || p.x > 0.98 || p.y < 0.02 || p.y > 0.98;
    const s = metrics.side === 'left' ? [LM.LEFT_EAR, LM.LEFT_SHOULDER] : [LM.RIGHT_EAR, LM.RIGHT_SHOULDER];
    if (s.some((i) => edge(lm[i]))) hard.push('หูหรือไหล่ล้นขอบภาพ');
  }
  let level = 'good';
  if (hard.length || confidence < 0.55) level = 'poor';
  else if (soft.length || confidence < 0.75) level = 'fair';
  return { level, confidence, reasons: [...hard, ...soft] };
}

/** ความเร็วเฉลี่ยของจุดสำคัญ (หน่วย = ความกว้างไหล่/วินาที) — ใช้แยก "กำลังขยับ" ออกจาก "ค้างท่า" */
export class MotionTracker {
  constructor() { this.reset(); }
  reset() { this.prev = null; this.tPrev = 0; this.speed = 0; }

  update(lm, tSec, shoulderWidthNorm) {
    const idx = [LM.NOSE, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_WRIST, LM.RIGHT_WRIST];
    const pts = idx.map((i) => ({ x: lm[i].x, y: lm[i].y, v: vis(lm[i]) }));
    if (this.prev && shoulderWidthNorm > 0) {
      const dt = Math.max(tSec - this.tPrev, 1e-3);
      let sum = 0, n = 0;
      pts.forEach((p, k) => {
        const q = this.prev[k];
        if (p.v > 0.5 && q.v > 0.5) { sum += Math.hypot(p.x - q.x, p.y - q.y); n++; }
      });
      if (n) {
        const inst = sum / n / dt / Math.max(shoulderWidthNorm, 0.05);
        this.speed = 0.7 * this.speed + 0.3 * inst;
      }
    }
    this.prev = pts;
    this.tPrev = tSec;
    return this.speed;
  }
}
