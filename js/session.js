// session.js — เก็บสถิติตลอดเซสชัน (เวลาเท่านั้น ไม่เก็บภาพ) เพื่อทำรายงานสรุป

export const ISSUE_KEYS = ['neck', 'pitch', 'forward', 'trunk', 'tilt', 'chin'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * ประมาณแรงกดหมอนรองกระดูกบั้นเอว (% เทียบท่ายืนตรง)
 * อิงงานวัดแรงดันในหมอนรองกระดูกแบบ in-vivo (Nachemson; Wilke et al., 1999):
 *   นั่งตัวตรง ≈ ใกล้เคียงท่ายืน (~100%) · นั่งโน้มตัว/ค่อมไปหน้า ≈ 165–185%
 * ใช้เป็น "ตัวเปรียบเทียบภายในเซสชัน" เท่านั้น ไม่ใช่ค่าทางการแพทย์
 */
export function estimateSpinalLoadPct(trunkItem) {
  if (!trunkItem?.available || !Number.isFinite(trunkItem.dev) || !(trunkItem.bad > 0)) return null;
  const r = clamp(trunkItem.dev / trunkItem.bad, 0, 1.3);
  return 100 + 65 * r;
}

export class SessionStats {
  constructor() { this.reset(); }

  reset({ mode = 'chair', startedAt = Date.now() } = {}) {
    this.mode = mode;
    this.startedAt = startedAt;
    this.total = 0;
    this.absent = 0;
    this.unclear = 0;
    this.paused = 0;
    this.notLive = 0;
    this.good = 0;
    this.warn = 0;
    this.bad = 0;
    this.issue = Object.fromEntries(ISSUE_KEYS.map((k) => [k, 0]));
    this.measured = Object.fromEntries(ISSUE_KEYS.map((k) => [k, 0]));
    this.neckLoadSum = 0;
    this.neckLoadTime = 0;
    this.neckLoadMax = 0;
    this.spineSum = 0;
    this.spineTime = 0;
    this.alerts = 0;
    this.alertsSuppressed = 0;
    this.breakReminders = 0;
    this.breaksTaken = 0;
    this.falseAlarms = 0;
    this.curBad = 0;
    this.longestBad = 0;
    this.minutes = [];
  }

  /**
   * @param {number} dt วินาที
   * @param {{kind:'absent'|'unclear'|'paused'|'notLive'|'evaluated', items?:object, worst?:string}} f
   */
  add(dt, { kind, items, worst }) {
    if (!(dt > 0)) return;
    this.total += dt;
    const minute = Math.floor(this.total / 60);
    const bucket = (this.minutes[minute] ??= { good: 0, warn: 0, bad: 0, other: 0 });

    if (kind !== 'evaluated') {
      this[kind] += dt;
      bucket.other += dt;
      return;
    }

    this[worst] += dt;
    bucket[worst] += dt;

    for (const k of ISSUE_KEYS) {
      const it = items[k];
      if (!it?.available) continue;
      this.measured[k] += dt;
      if (it.status === 'warn' || it.status === 'bad') this.issue[k] += dt;
    }

    const load = items.forward?.load;
    if (Number.isFinite(load)) {
      this.neckLoadSum += load * dt;
      this.neckLoadTime += dt;
      this.neckLoadMax = Math.max(this.neckLoadMax, load);
    }
    const spine = estimateSpinalLoadPct(items.trunk);
    if (spine != null) {
      this.spineSum += spine * dt;
      this.spineTime += dt;
    }

    if (worst === 'good') this.curBad = 0;
    else {
      this.curBad += dt;
      this.longestBad = Math.max(this.longestBad, this.curBad);
    }
  }

  noteAlert(delivered) { if (delivered) this.alerts++; else this.alertsSuppressed++; }
  noteBreakReminder() { this.breakReminders++; }
  noteBreakTaken() { this.breaksTaken++; }
  noteFalseAlarm() { this.falseAlarms++; }

  summary() {
    return {
      mode: this.mode,
      startedAt: this.startedAt,
      endedAt: Date.now(),
      total: this.total,
      absent: this.absent,
      unclear: this.unclear,
      paused: this.paused,
      notLive: this.notLive,
      good: this.good,
      warn: this.warn,
      bad: this.bad,
      issue: { ...this.issue },
      measured: { ...this.measured },
      neckLoadAvg: this.neckLoadTime ? this.neckLoadSum / this.neckLoadTime : null,
      neckLoadMax: this.neckLoadTime ? this.neckLoadMax : null,
      spinePctAvg: this.spineTime ? this.spineSum / this.spineTime : null,
      alerts: this.alerts,
      alertsSuppressed: this.alertsSuppressed,
      breakReminders: this.breakReminders,
      breaksTaken: this.breaksTaken,
      falseAlarms: this.falseAlarms,
      longestBad: this.longestBad,
      minutes: this.minutes.map((m) => ({ ...(m ?? { good: 0, warn: 0, bad: 0, other: 0 }) })),
    };
  }
}
