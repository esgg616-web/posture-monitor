// report.js — สรุปผลเซสชัน: สัดส่วนท่า, รายอาการ, ระดับความเสี่ยง, แนวโน้ม, เทียบรอบก่อน (ฟังก์ชันล้วน)
import { RISK, SESSIONS_KEY, MAX_SAVED_SESSIONS } from './config.js';
import { ISSUE_KEYS } from './session.js';
import { recommendStretches } from './stretches.js';

export const ISSUE_LABELS = {
  neck: 'คอยื่น',
  pitch: 'ก้มศีรษะ',
  forward: 'ศีรษะยื่นไปหน้า',
  trunk: 'หลังค่อม / ไหล่ห่อ',
  tilt: 'ไหล่เอียง',
  chin: 'เท้าคาง',
};

const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);

/**
 * คะแนนความเสี่ยง 0–100+ :
 *   %เวลาท่าไม่ดี + 0.4 × %เวลาท่าเริ่มเสีย + ภาระคอเฉลี่ยสูง + ค้างท่าเสียนาน + เตือนถี่
 */
export function riskLevel({ badPct, warnPct, neckLoadAvg, longestBadSec, alertsPerHour }) {
  const reasons = [];
  let score = badPct + 0.4 * warnPct;
  if (badPct >= 20) reasons.push(`ท่าไม่ดี ${Math.round(badPct)}% ของเวลา`);
  if (neckLoadAvg > 12) { score += 10; reasons.push(`ภาระคอเฉลี่ยสูง (~${neckLoadAvg.toFixed(1)} กก.)`); }
  else if (neckLoadAvg > 9) { score += 5; reasons.push(`ภาระคอเฉลี่ยค่อนข้างสูง (~${neckLoadAvg.toFixed(1)} กก.)`); }
  if (longestBadSec > 300) { score += 10; reasons.push(`ค้างท่าเสียต่อเนื่องนานสุด ${Math.round(longestBadSec / 60)} นาที`); }
  else if (longestBadSec > 120) { score += 5; reasons.push(`ค้างท่าเสียต่อเนื่องนานสุด ${Math.round(longestBadSec / 60)} นาที`); }
  if (alertsPerHour > 4) { score += 5; reasons.push(`ถูกเตือนบ่อย (${alertsPerHour.toFixed(1)} ครั้ง/ชม.)`); }
  const level = score >= RISK.highAt ? 'high' : score >= RISK.mediumAt ? 'medium' : 'low';
  return { level, score: Math.round(score), reasons };
}

/** แนวโน้ม: %ท่าดีครึ่งแรก vs ครึ่งหลังของเซสชัน */
export function trendOf(minutes) {
  const evaluated = minutes.filter((m) => m.good + m.warn + m.bad > 5);
  if (evaluated.length < 4) return null;
  const half = Math.floor(evaluated.length / 2);
  const share = (arr) => {
    const g = arr.reduce((a, m) => a + m.good, 0);
    const t = arr.reduce((a, m) => a + m.good + m.warn + m.bad, 0);
    return pct(g, t);
  };
  const first = share(evaluated.slice(0, half));
  const second = share(evaluated.slice(half));
  const diff = second - first;
  return { first, second, diff, direction: diff > 10 ? 'better' : diff < -10 ? 'worse' : 'steady' };
}

/**
 * @param {ReturnType<import('./session.js').SessionStats['summary']>} s
 * @param {{previous?:object|null}} opts
 */
export function buildReport(s, { previous = null } = {}) {
  const evaluated = s.good + s.warn + s.bad;
  const goodPct = pct(s.good, evaluated);
  const warnPct = pct(s.warn, evaluated);
  const badPct = pct(s.bad, evaluated);
  const hours = Math.max(s.total / 3600, 1 / 60);

  const issues = ISSUE_KEYS
    .map((k) => ({ key: k, label: ISSUE_LABELS[k], pct: pct(s.issue[k], s.measured[k]), measuredSec: s.measured[k], sec: s.issue[k] }))
    .filter((i) => i.measuredSec > 0)
    .sort((a, b) => b.pct - a.pct);

  const risk = riskLevel({
    badPct, warnPct,
    neckLoadAvg: s.neckLoadAvg ?? 0,
    longestBadSec: s.longestBad,
    alertsPerHour: s.alerts / hours,
  });

  return {
    mode: s.mode,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    durationSec: s.total,
    evaluatedSec: evaluated,
    coveragePct: pct(evaluated, s.total),
    otherSec: { absent: s.absent, unclear: s.unclear, paused: s.paused, notLive: s.notLive },
    goodPct, warnPct, badPct,
    poorPct: warnPct + badPct,
    issues,
    neckLoadAvg: s.neckLoadAvg,
    neckLoadMax: s.neckLoadMax,
    spinePctAvg: s.spinePctAvg,
    risk,
    trend: trendOf(s.minutes),
    compare: previous ? { goodPct: previous.goodPct, delta: goodPct - previous.goodPct, endedAt: previous.endedAt } : null,
    alerts: s.alerts,
    alertsSuppressed: s.alertsSuppressed,
    breakReminders: s.breakReminders,
    breaksTaken: s.breaksTaken,
    falseAlarms: s.falseAlarms,
    longestBadSec: s.longestBad,
    minutes: s.minutes,
    insufficient: evaluated < 60,
    stretches: recommendStretches(issues, { longSession: s.total >= 30 * 60 }),
  };
}

// ── ประวัติเซสชัน (เก็บเฉพาะตัวเลขสรุป) ──

export function compactReport(r) {
  return {
    endedAt: r.endedAt,
    mode: r.mode,
    durationSec: Math.round(r.durationSec),
    goodPct: Math.round(r.goodPct * 10) / 10,
    risk: r.risk.level,
    issues: Object.fromEntries(r.issues.map((i) => [i.key, Math.round(i.pct)])),
  };
}

export function loadSessions(storage = globalThis.localStorage) {
  try {
    const arr = JSON.parse(storage?.getItem(SESSIONS_KEY) ?? '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveSession(report, storage = globalThis.localStorage) {
  if (report.insufficient) return loadSessions(storage);
  const list = [...loadSessions(storage), compactReport(report)].slice(-MAX_SAVED_SESSIONS);
  try { storage?.setItem(SESSIONS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  return list;
}

/** รอบก่อนหน้าในโหมดเดียวกัน (สำหรับ "วัดพัฒนาการเทียบตัวเอง") */
export function previousSession(sessions, mode) {
  for (let i = sessions.length - 1; i >= 0; i--) if (sessions[i].mode === mode) return sessions[i];
  return null;
}
