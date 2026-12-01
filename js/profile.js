// profile.js — เกณฑ์เฉพาะบุคคล: ค่าเริ่มต้น, 2-Point Calibration, ผ่อนเกณฑ์, ปรับฐานเมื่อกล้องขยับ, localStorage
// (ฟังก์ชันล้วน — คืนโปรไฟล์ใหม่เสมอ ไม่แก้ของเดิม)
import { METRIC_SPECS, CHIN, CALIBRATION, FALSE_ALARM, STORAGE_KEY } from './config.js';
import { deviation } from './metrics.js';

export const PROFILE_VERSION = 2;

const clone = (o) => JSON.parse(JSON.stringify(o));

export function defaultProfile() {
  const metrics = {};
  for (const [k, s] of Object.entries(METRIC_SPECS)) {
    metrics[k] = { valueKey: s.valueKey, mode: s.mode, base: s.base, warn: s.warn, bad: s.bad, minWarn: s.minWarn };
  }
  return {
    version: PROFILE_VERSION,
    source: 'default',          // 'default' | 'auto' | 'manual'
    metrics,
    chinRestMax: CHIN.restMax,
    yawBase: 0,
    calibratedKeys: [],
    relaxCount: {},
    updatedAt: null,
  };
}

// ── สถิติ ──

export function median(arr) {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const mIdx = Math.floor(a.length / 2);
  return a.length % 2 ? a[mIdx] : (a[mIdx - 1] + a[mIdx]) / 2;
}

/**
 * ค่ามัธยฐานของแต่ละฟิลด์ · ต้องมีค่าที่ใช้ได้ ≥ minFrac ของตัวอย่าง ไม่งั้นได้ null
 * @param {Array<object>} samples
 */
export function summarize(samples, minFrac = 0.5) {
  const out = {};
  if (!samples.length) return out;
  const keys = new Set(samples.flatMap((s) => Object.keys(s)));
  for (const k of keys) {
    const vals = samples.map((s) => s[k]).filter(Number.isFinite);
    out[k] = vals.length >= samples.length * minFrac ? median(vals) : null;
  }
  return out;
}

export function separation(mode, good, bad) {
  if (!Number.isFinite(good) || !Number.isFinite(bad)) return null;
  if (mode === 'up') return bad - good;
  if (mode === 'abs') return Math.abs(bad - good);
  if (mode === 'downPct') return good > 0 ? ((good - bad) / good) * 100 : null;
  return null;
}

// ── 2-Point Calibration ──

/**
 * @param {object} profile โปรไฟล์ปัจจุบัน
 * @param {object} good ค่ามัธยฐาน "ท่าปกติ" (key = valueKey)
 * @param {object} bad  ค่ามัธยฐาน "ท่าที่มักเผลอทำ"
 * @returns {{profile:object, changed:string[]}} changed = ตัวชี้วัดที่ได้เกณฑ์เฉพาะบุคคล
 */
export function profileFromTwoPoints(profile, good, bad, cfg = CALIBRATION) {
  const p = clone(profile);
  const changed = [];
  for (const [k, s] of Object.entries(p.metrics)) {
    const def = METRIC_SPECS[k];
    const g = good[s.valueKey];
    if (!Number.isFinite(g)) continue;
    s.base = g;
    const sep = separation(s.mode, g, bad[s.valueKey]);
    if (Number.isFinite(sep) && sep >= s.minWarn * cfg.sepFactorMin) {
      // เกณฑ์เริ่มเตือน = กึ่งกลางระหว่างสองท่า, เกณฑ์ "แย่" = ใกล้ท่าที่มักเผลอทำ
      s.warn = Math.max(s.minWarn, sep * cfg.warnFrac);
      s.bad = Math.max(s.warn * 1.3, sep * cfg.badFrac);
      changed.push(k);
    } else {
      // สองท่าไม่ต่างกันในตัวชี้วัดนี้ → ใช้ฐานของผู้ใช้ + ช่วงเกณฑ์มาตรฐาน
      s.warn = def.warn;
      s.bad = def.bad;
    }
  }
  if (Number.isFinite(good.headYaw)) p.yawBase = good.headYaw;
  p.source = 'manual';
  p.calibratedKeys = changed;
  p.relaxCount = {};
  p.updatedAt = new Date().toISOString();
  return { profile: p, changed };
}

/** ตั้งเฉพาะ "ฐาน" จากค่ามัธยฐาน (ใช้กับ Auto-calibrate และปุ่ม "ขยับกล้อง") — เกณฑ์ warn/bad คงเดิม */
export function applyBaseline(profile, med, { source } = {}) {
  const p = clone(profile);
  for (const s of Object.values(p.metrics)) {
    if (Number.isFinite(med[s.valueKey])) s.base = med[s.valueKey];
  }
  if (Number.isFinite(med.headYaw)) p.yawBase = med.headYaw;
  if (source && p.source !== 'manual') p.source = source;
  p.updatedAt = new Date().toISOString();
  return p;
}

/**
 * กล้องขยับ: เลื่อนฐานตามผลต่าง "หลัง − ก่อน" กล้องขยับ
 * → ท่าทางของผู้ใช้เทียบกับฐานยังเหมือนเดิม (ไม่ต้องสมมติว่าผู้ใช้นั่งท่าดีตอนนั้น)
 */
export function rebaseByOffset(profile, pre, post) {
  const p = clone(profile);
  for (const s of Object.values(p.metrics)) {
    const a = pre[s.valueKey];
    const b = post[s.valueKey];
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(s.base)) continue;
    if (s.mode === 'downPct') { if (a > 0) s.base *= b / a; } else s.base += b - a;
  }
  if (Number.isFinite(pre.headYaw) && Number.isFinite(post.headYaw)) p.yawBase += post.headYaw - pre.headYaw;
  p.updatedAt = new Date().toISOString();
  return p;
}

/** ปุ่ม "เตือนผิด": ผ่อนเกณฑ์ของตัวชี้วัดที่กำลังเตือน (specKey) */
export function relaxProfile(profile, specKeys, cfg = FALSE_ALARM) {
  const p = clone(profile);
  const relaxed = [];
  for (const k of new Set(specKeys)) {
    if (k === 'chin') {
      p.chinRestMax = Math.max(CHIN.restMax / cfg.maxFactorFromDefault, p.chinRestMax * cfg.chinFactor);
      relaxed.push(k);
      continue;
    }
    const s = p.metrics[k];
    const def = METRIC_SPECS[k];
    if (!s || !def) continue;
    s.warn = Math.min(s.warn * cfg.factor, def.warn * cfg.maxFactorFromDefault);
    s.bad = Math.max(Math.min(s.bad * cfg.factor, def.bad * cfg.maxFactorFromDefault), s.warn * 1.2);
    relaxed.push(k);
  }
  for (const k of relaxed) p.relaxCount[k] = (p.relaxCount[k] ?? 0) + 1;
  p.updatedAt = new Date().toISOString();
  return { profile: p, relaxed };
}

/** ตัวอย่างนี้ "ผ่านเกณฑ์มาตรฐาน" หรือไม่ (ใช้คัดตัวอย่างสำหรับ Auto-calibrate) */
export function passesStandard(values) {
  const def = defaultProfile().metrics;
  if (!Number.isFinite(values.neckAngle)) return false;
  for (const k of ['neck', 'forward', 'trunk', 'tilt']) {
    const s = def[k];
    const d = deviation(values[s.valueKey], s);
    if (d != null && d >= s.warn) return false;
  }
  return true;
}

// ── localStorage ──

export function loadProfile(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p?.version !== PROFILE_VERSION || !p.metrics) return null;
    // เติมตัวชี้วัดที่อาจเพิ่มใหม่ในเวอร์ชันหลัง
    const def = defaultProfile();
    for (const k of Object.keys(def.metrics)) p.metrics[k] ??= def.metrics[k];
    p.relaxCount ??= {};
    return p;
  } catch {
    return null;
  }
}

export function saveProfile(profile, storage = globalThis.localStorage) {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(profile)); return true; } catch { return false; }
}

export function clearProfile(storage = globalThis.localStorage) {
  try { storage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}
