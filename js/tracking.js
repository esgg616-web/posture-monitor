// tracking.js — ล็อกเป้าหมายคนเดิมเมื่อมีหลายคนในภาพ (เช่น มีคนเดินผ่านด้านหลัง)
import { LM, vis } from './metrics.js';

/** จุดศูนย์กลางของคน: กึ่งกลางไหล่ + จมูก, ขนาด = ความกว้างไหล่ (normalized) */
export function poseCenter(lm) {
  const ls = lm[LM.LEFT_SHOULDER];
  const rs = lm[LM.RIGHT_SHOULDER];
  const nose = lm[LM.NOSE];
  if (vis(ls) > 0.5 && vis(rs) > 0.5) {
    const sx = (ls.x + rs.x) / 2;
    const sy = (ls.y + rs.y) / 2;
    const hasNose = vis(nose) > 0.5;
    return {
      x: hasNose ? (sx + nose.x) / 2 : sx,
      y: hasNose ? (sy + nose.y) / 2 : sy,
      size: Math.hypot(ls.x - rs.x, ls.y - rs.y),
    };
  }
  if (vis(nose) > 0.5) return { x: nose.x, y: nose.y, size: 0 };
  return null;
}

export class TargetLocker {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.center = null;
    this.lastSeen = -Infinity;
  }

  /**
   * @param {Array<Array>} poses landmarks ของทุกคนในเฟรม
   * @param {number} t วินาที
   * @returns {number} index ของคนเป้าหมาย หรือ -1
   */
  select(poses, t) {
    const cands = poses
      .map((lm, i) => ({ i, c: poseCenter(lm) }))
      .filter((x) => x.c);
    if (!cands.length) return -1;

    let pick;
    if (this.center && t - this.lastSeen <= this.cfg.lostSec) {
      // ยังล็อกอยู่ → เลือกคนที่ใกล้ตำแหน่งเดิมที่สุด
      for (const x of cands) x.d = Math.hypot(x.c.x - this.center.x, x.c.y - this.center.y);
      pick = cands.reduce((a, b) => (b.d < a.d ? b : a));
      if (pick.d > this.cfg.maxJump) return -1; // คนเดิมหายไปชั่วคราว ไม่สลับไปจับคนอื่น
    } else {
      // ยังไม่มีเป้าหมาย / หายไปนาน → เลือกคนที่ใหญ่ที่สุด (ใกล้กล้อง) ถ้าเท่ากันเลือกคนที่อยู่กลางภาพ
      pick = cands.reduce((a, b) => {
        const sa = a.c.size - 0.1 * Math.abs(a.c.x - 0.5);
        const sb = b.c.size - 0.1 * Math.abs(b.c.x - 0.5);
        return sb > sa ? b : a;
      });
    }
    this.center = pick.c;
    this.lastSeen = t;
    return pick.i;
  }
}

/** จับคู่ใบหน้ากับคนเป้าหมาย: จมูกของ Face (จุด 1) ใกล้จมูกของ Pose ที่สุด */
export function matchFace(faces, poseLm, maxDist) {
  const nose = poseLm?.[LM.NOSE];
  if (!faces?.length || !nose) return -1;
  let best = -1;
  let bestD = Infinity;
  faces.forEach((f, i) => {
    const p = f.landmarks?.[1];
    if (!p) return;
    const d = Math.hypot(p.x - nose.x, p.y - nose.y);
    if (d < bestD) { bestD = d; best = i; }
  });
  return bestD <= maxDist ? best : -1;
}
