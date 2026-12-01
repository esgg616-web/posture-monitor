// notify.js — ระดับการเตือนแบบไล่ระดับ, จำกัดจำนวนครั้ง/ชั่วโมง, Quiet Hours, เตือนพักทุก N นาที

export const ALERT_LEVELS = [
  { id: 'popup', label: 'ป๊อปอัป' },
  { id: 'soft', label: 'เสียงนุ่ม' },
  { id: 'clear', label: 'เสียงชัด' },
];

export function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** อยู่ในช่วงห้ามเตือนหรือไม่ (รองรับช่วงข้ามเที่ยงคืน เช่น 22:00–07:00) */
export function inQuietHours(date, start, end) {
  const s = parseHHMM(start);
  const e = parseHHMM(end);
  if (s == null || e == null || s === e) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  return s < e ? now >= s && now < e : now >= s || now < e;
}

export class AlertManager {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.history = [];
    this.level = 0;
    this.lastAlert = -Infinity;
  }

  /** ครั้งที่เหลือในชั่วโมงนี้ */
  remaining(t, maxPerHour) {
    this.history = this.history.filter((h) => t - h < 3600);
    return Math.max(0, maxPerHour - this.history.length);
  }

  /**
   * @param {number} t วินาที (นาฬิกาแบบเพิ่มขึ้นเสมอ)
   * @param {Date} date เวลาจริง (สำหรับ Quiet Hours)
   * @param {{maxAlertsPerHour:number, quietEnabled:boolean, quietStart:string, quietEnd:string}} s
   * @returns {{allowed:boolean, level?:number, reason?:'quiet'|'rate'}}
   */
  decide(t, date, s) {
    if (s.quietEnabled && inQuietHours(date, s.quietStart, s.quietEnd)) return { allowed: false, reason: 'quiet' };
    if (this.remaining(t, s.maxAlertsPerHour) <= 0) return { allowed: false, reason: 'rate' };

    const since = t - this.lastAlert;
    if (since > this.cfg.resetAfterSec) this.level = 0;
    else if (since <= this.cfg.escalateWithinSec) this.level = Math.min(this.level + 1, ALERT_LEVELS.length - 1);

    this.history.push(t);
    this.lastAlert = t;
    return { allowed: true, level: this.level };
  }
}

/**
 * จับเวลานั่งต่อเนื่อง: ครบ N นาที → ชวนลุก (แม้ท่าจะดี)
 * ผู้ใช้หายจากกล้อง ≥ absentResetSec = ลุกไปแล้ว → เริ่มนับใหม่
 * ไม่ลุกหลังเตือน → เตือนซ้ำทุก snoozeMinutes
 */
export class BreakTimer {
  constructor(cfg) {
    this.cfg = cfg;
    this.reset();
  }

  reset() {
    this.seated = 0;
    this.absentFor = 0;
    this.nextAt = null;
  }

  update({ present, dt, breakMinutes }) {
    let remind = false;
    let tookBreak = false;
    if (!present) {
      this.absentFor += dt;
      if (this.absentFor >= this.cfg.absentResetSec && this.seated > 0) {
        tookBreak = this.nextAt != null || this.seated >= 60; // นับว่าพักจริงเมื่อนั่งมาพอสมควรแล้ว
        this.seated = 0;
        this.nextAt = null;
      }
    } else {
      this.absentFor = 0;
      this.seated += dt;
      const target = this.nextAt ?? breakMinutes * 60;
      if (this.seated >= target) {
        remind = true;
        this.nextAt = this.seated + this.cfg.snoozeMinutes * 60;
      }
    }
    return { seatedSec: this.seated, remind, tookBreak };
  }
}
