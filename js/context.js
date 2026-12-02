// context.js — แยกบริบทการเคลื่อนไหว: ขยับเร็ว / หันหัว / เอื้อมหยิบของ / นิ่ง
import { LM, vis } from './metrics.js';

/**
 * @returns {'moving'|'turning'|'reaching'|'still'}
 */
export function classifyContext({ speed, m, lm, frame, yawBase = 0 }, cfg) {
  if (speed > cfg.movingSpeed) return 'moving';

  if (m?.view !== 'side' && m?.face && Number.isFinite(m.headYaw) && Math.abs(m.headYaw - yawBase) > cfg.turnYawDeg) {
    return 'turning';
  }

  if (m?.valid && m.view !== 'side' && lm && frame) {
    const cx = m.shoulderMidPx.x;
    for (const i of [LM.LEFT_WRIST, LM.RIGHT_WRIST]) {
      if (vis(lm[i]) < 0.5) continue;
      const dx = Math.abs(lm[i].x * frame.width - cx);
      if (dx / m.shoulderWidthPx > cfg.reachRatio) return 'reaching';
    }
  }
  return 'still';
}

export const CONTEXT_TEXT = {
  moving: 'ขยับตัวอยู่ — หยุดนับภาระชั่วคราว',
  turning: 'หันศีรษะ — หยุดนับภาระชั่วคราว',
  reaching: 'เอื้อมหยิบของ — หยุดนับภาระชั่วคราว',
};
