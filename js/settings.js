// settings.js — การตั้งค่าผู้ใช้ (โหมด, การแจ้งเตือน, Quiet Hours, พัก, ประหยัดพลังงาน) + localStorage
import { DEFAULT_SETTINGS, SETTINGS_KEY, SESSIONS_KEY, PRIVACY_KEY, STORAGE_KEY, THEME_KEY } from './config.js';

const MODES = ['chair', 'bed', 'accessibility'];
const METRICS = ['neck', 'pitch', 'forward', 'trunk', 'tilt', 'chin'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** ตรวจและเติมค่าให้ครบ — ค่าที่ผิดรูปจะถูกแทนด้วยค่าตั้งต้น */
export function sanitizeSettings(input = {}) {
  const d = DEFAULT_SETTINGS;
  const s = { ...d, ...(input && typeof input === 'object' ? input : {}) };
  const int = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : def);
  return {
    mode: MODES.includes(s.mode) ? s.mode : d.mode,
    disabledMetrics: Array.isArray(s.disabledMetrics) ? [...new Set(s.disabledMetrics.filter((k) => METRICS.includes(k)))] : [],
    sound: !!s.sound,
    quietEnabled: !!s.quietEnabled,
    quietStart: HHMM.test(s.quietStart) ? s.quietStart : d.quietStart,
    quietEnd: HHMM.test(s.quietEnd) ? s.quietEnd : d.quietEnd,
    maxAlertsPerHour: int(s.maxAlertsPerHour, 1, 30, d.maxAlertsPerHour),
    breakEnabled: !!s.breakEnabled,
    breakMinutes: int(s.breakMinutes, 10, 180, d.breakMinutes),
    adaptiveFps: !!s.adaptiveFps,
    wakeLock: !!s.wakeLock,
  };
}

export function loadSettings(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    return sanitizeSettings(raw ? JSON.parse(raw) : {});
  } catch {
    return sanitizeSettings({});
  }
}

export function saveSettings(settings, storage = globalThis.localStorage) {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings))); return true; } catch { return false; }
}

export function hasPrivacyAck(storage = globalThis.localStorage) {
  try { return storage?.getItem(PRIVACY_KEY) === '1'; } catch { return false; }
}

export function setPrivacyAck(on, storage = globalThis.localStorage) {
  try { if (on) storage?.setItem(PRIVACY_KEY, '1'); else storage?.removeItem(PRIVACY_KEY); } catch { /* ignore */ }
}

/** ลบทุกอย่างที่แอปเก็บในเครื่อง (ไม่รวมแคชไฟล์โมเดลใน Service Worker — ลบแยกด้วย clearModelCache) */
export function clearAllStoredData(storage = globalThis.localStorage) {
  for (const k of [SETTINGS_KEY, SESSIONS_KEY, PRIVACY_KEY, STORAGE_KEY, THEME_KEY]) {
    try { storage?.removeItem(k); } catch { /* ignore */ }
  }
}
