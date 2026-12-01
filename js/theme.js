// theme.js — สลับธีมสว่าง/มืด (จำค่าไว้ในเครื่อง, ค่าเริ่มต้นตามระบบ)
// หมายเหตุ: index.html มีสคริปต์สั้น ๆ ใน <head> ตั้งธีมก่อนโหลด CSS เพื่อไม่ให้หน้าจอกะพริบสีขาว
import { THEME_KEY } from './config.js';

export const THEME_PREFS = ['system', 'light', 'dark'];
const META_COLOR = { light: '#2563eb', dark: '#0f1419' };

export function loadThemePref(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(THEME_KEY);
    return THEME_PREFS.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePref(pref, storage = globalThis.localStorage) {
  try {
    if (pref === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, pref);
  } catch { /* ignore */ }
}

/** ค่าที่ใช้จริง: 'light' | 'dark' */
export function resolveTheme(pref, systemDark) {
  return pref === 'light' || pref === 'dark' ? pref : (systemDark ? 'dark' : 'light');
}

/** ปุ่มสลับ: จากธีมที่เห็นอยู่ → อีกธีมหนึ่ง (บันทึกเป็นค่าที่ผู้ใช้เลือกเอง) */
export const toggledTheme = (current) => (current === 'dark' ? 'light' : 'dark');

export class ThemeController {
  constructor({ doc = globalThis.document, win = globalThis.window, storage = globalThis.localStorage } = {}) {
    this.doc = doc;
    this.storage = storage;
    this.mq = win?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    this.pref = loadThemePref(storage);
    this.listeners = new Set();
    this.mq?.addEventListener?.('change', () => { if (this.pref === 'system') this.apply(); });
    this.apply();
  }

  get current() { return resolveTheme(this.pref, !!this.mq?.matches); }

  apply() {
    const t = this.current;
    const root = this.doc?.documentElement;
    if (root) root.dataset.theme = t;
    this.doc?.querySelector?.('meta[name="theme-color"]')?.setAttribute('content', META_COLOR[t]);
    for (const fn of this.listeners) fn(t, this.pref);
    return t;
  }

  set(pref) {
    this.pref = THEME_PREFS.includes(pref) ? pref : 'system';
    saveThemePref(this.pref, this.storage);
    return this.apply();
  }

  toggle() { return this.set(toggledTheme(this.current)); }

  onChange(fn) { this.listeners.add(fn); fn(this.current, this.pref); }
}
