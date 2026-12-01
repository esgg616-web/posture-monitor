// เทสต์ระบบสลับธีม
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { ThemeController, resolveTheme, toggledTheme, loadThemePref, saveThemePref } from '../js/theme.js';
import { clearAllStoredData } from '../js/settings.js';
import { THEME_KEY } from '../js/config.js';
import { memoryStorage } from './helpers.js';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');

function fakeEnv(systemDark = false) {
  const root = { dataset: {} };
  const meta = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const doc = { documentElement: root, querySelector: () => meta };
  const listeners = [];
  const mq = { matches: systemDark, addEventListener: (_e, fn) => listeners.push(fn) };
  const win = { matchMedia: () => mq };
  return { doc, win, root, meta, mq, fireSystem(dark) { mq.matches = dark; listeners.forEach((f) => f()); } };
}

test('resolveTheme / toggledTheme', () => {
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(toggledTheme('dark'), 'light');
  assert.equal(toggledTheme('light'), 'dark');
});

test('ค่าเริ่มต้นตามระบบ และเปลี่ยนตามระบบเมื่อยังไม่ได้เลือกเอง', () => {
  const env = fakeEnv(true);
  const tc = new ThemeController({ doc: env.doc, win: env.win, storage: memoryStorage() });
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(env.meta.attrs.content, '#0f1419');
  env.fireSystem(false);
  assert.equal(env.root.dataset.theme, 'light');
  assert.equal(tc.pref, 'system');
});

test('ปุ่มสลับ: ขาว → ดำ → ขาว และจำค่าไว้ (ไม่ตามระบบอีก)', () => {
  const env = fakeEnv(false);
  const st = memoryStorage();
  const tc = new ThemeController({ doc: env.doc, win: env.win, storage: st });
  assert.equal(tc.toggle(), 'dark');
  assert.equal(env.root.dataset.theme, 'dark');
  assert.equal(st.getItem(THEME_KEY), 'dark');
  env.fireSystem(false);
  assert.equal(env.root.dataset.theme, 'dark', 'เลือกเองแล้วไม่เปลี่ยนตามระบบ');
  assert.equal(tc.toggle(), 'light');
  // เปิดแอปใหม่ → ได้ธีมเดิม
  const env2 = fakeEnv(true);
  new ThemeController({ doc: env2.doc, win: env2.win, storage: st });
  assert.equal(env2.root.dataset.theme, 'light');
});

test('เลือก "ตามระบบ" ลบค่าที่จำไว้ · ค่าผิดรูปถือเป็น "ตามระบบ" · ลบข้อมูลทั้งหมดล้างธีมด้วย', () => {
  const st = memoryStorage();
  saveThemePref('dark', st);
  saveThemePref('system', st);
  assert.equal(st.getItem(THEME_KEY), null);
  st.setItem(THEME_KEY, 'purple');
  assert.equal(loadThemePref(st), 'system');
  saveThemePref('dark', st);
  clearAllStoredData(st);
  assert.equal(loadThemePref(st), 'system');
});

test('CSS: ธีมมืดกำหนดตัวแปรครบทุกตัวที่ธีมสว่างมี และไม่มีสีพื้นหลังตายตัวหลงเหลือ', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
  const block = (sel) => css.slice(css.indexOf(sel)).split('}')[0];
  const vars = (b) => new Set([...b.matchAll(/(--[a-z-]+):/g)].map((m) => m[1]));
  const light = vars(block(':root {'));
  const dark = vars(block(':root[data-theme="dark"] {'));
  for (const v of light) {
    if (['--radius', '--font'].includes(v)) continue;
    assert.ok(dark.has(v), `ธีมมืดขาด ${v}`);
  }
  // พื้นหลังสีอ่อนแบบฝังตายตัว (นอกบล็อกตัวแปร) จะกลายเป็นแถบขาวในโหมดมืด
  const body = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  const offenders = [...body.matchAll(/background:\s*#(?:f[0-9a-f]{5}|e[0-9a-f]{5}|fff)\b/gi)].map((m) => m[0]);
  assert.deepEqual(offenders, []);
});

test('index.html ตั้งธีมก่อนโหลด CSS (กันจอกะพริบ) และมีปุ่มสลับ', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.indexOf("posture-monitor.theme") < html.indexOf('css/styles.css'));
  assert.ok(html.includes('id="btn-theme"'));
});
