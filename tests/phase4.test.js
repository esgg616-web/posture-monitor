// เทสต์เฟส 4: สถิติเซสชัน, รายงาน/ความเสี่ยง, ท่ายืด, ประวัติ และความครบถ้วนของแอป (PWA, ปุ่ม, DOM)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { SessionStats, estimateSpinalLoadPct } from '../js/session.js';
import { buildReport, riskLevel, trendOf, saveSession, loadSessions, previousSession, compactReport } from '../js/report.js';
import { recommendStretches, STRETCHES, ISSUE_STRETCHES } from '../js/stretches.js';
import { MAX_SAVED_SESSIONS } from '../js/config.js';
import { memoryStorage } from './helpers.js';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');

const item = (key, status, extra = {}) => ({ key, specKey: key, status, available: true, ...extra });
function items({ neck = 'good', trunk = 'good', tilt = 'good', load = 5, trunkDev = 0 } = {}) {
  return {
    neck: item('neck', neck),
    pitch: { key: 'pitch', available: false, status: 'na' },
    forward: item('forward', 'good', { load }),
    trunk: item('trunk', trunk, { dev: trunkDev, bad: 19 }),
    tilt: item('tilt', tilt),
    chin: item('chin', 'good'),
  };
}

function simulate(plan) {
  const s = new SessionStats();
  s.reset({ mode: 'chair', startedAt: 0 });
  for (const [sec, frame] of plan) for (let i = 0; i < sec; i++) s.add(1, frame);
  return s;
}

test('SessionStats: แยกเวลาท่าดี/เสีย/ไม่อยู่ และรายอาการตามเวลาที่ตรวจข้อนั้นได้', () => {
  const s = simulate([
    [60, { kind: 'evaluated', items: items(), worst: 'good' }],
    [30, { kind: 'evaluated', items: items({ neck: 'bad', load: 14 }), worst: 'bad' }],
    [10, { kind: 'absent' }],
    [5, { kind: 'paused' }],
  ]);
  const sum = s.summary();
  assert.equal(sum.total, 105);
  assert.equal(sum.good, 60);
  assert.equal(sum.bad, 30);
  assert.equal(sum.absent, 10);
  assert.equal(sum.paused, 5);
  assert.equal(sum.issue.neck, 30);
  assert.equal(sum.measured.neck, 90);
  assert.equal(sum.measured.pitch, 0);
  assert.ok(Math.abs(sum.neckLoadAvg - (60 * 5 + 30 * 14) / 90) < 1e-9);
  assert.equal(sum.neckLoadMax, 14);
  assert.equal(sum.longestBad, 30);
  assert.equal(sum.minutes.length, 2);
});

test('แรงกดหมอนรองกระดูก: นั่งตรง ~100%, ค่อมถึงเกณฑ์ "ไม่ดี" ~165%', () => {
  assert.equal(estimateSpinalLoadPct({ available: true, dev: -3, bad: 19 }), 100);
  assert.equal(estimateSpinalLoadPct({ available: true, dev: 19, bad: 19 }), 165);
  assert.equal(estimateSpinalLoadPct({ available: false }), null);
});

test('riskLevel: Low / Medium / High ตามสัดส่วนท่าเสียและปัจจัยเสริม', () => {
  assert.equal(riskLevel({ badPct: 5, warnPct: 10, neckLoadAvg: 6, longestBadSec: 30, alertsPerHour: 0 }).level, 'low');
  assert.equal(riskLevel({ badPct: 15, warnPct: 20, neckLoadAvg: 6, longestBadSec: 30, alertsPerHour: 1 }).level, 'medium');
  const high = riskLevel({ badPct: 35, warnPct: 20, neckLoadAvg: 13, longestBadSec: 400, alertsPerHour: 5 });
  assert.equal(high.level, 'high');
  assert.ok(high.reasons.length >= 3);
});

test('trendOf: เทียบครึ่งแรก/ครึ่งหลัง', () => {
  const mk = (g) => ({ good: g, warn: 0, bad: 60 - g, other: 0 });
  assert.equal(trendOf([mk(20), mk(20), mk(50), mk(55)]).direction, 'better');
  assert.equal(trendOf([mk(55), mk(50), mk(20), mk(20)]).direction, 'worse');
  assert.equal(trendOf([mk(30), mk(30)]), null);
});

test('buildReport: สรุปครบ + ท่ายืดตรงกับอาการที่พบบ่อยสุด', () => {
  const s = simulate([
    [120, { kind: 'evaluated', items: items(), worst: 'good' }],
    [120, { kind: 'evaluated', items: items({ neck: 'bad', load: 12 }), worst: 'bad' }],
    [60, { kind: 'evaluated', items: items({ tilt: 'warn' }), worst: 'warn' }],
  ]);
  s.noteAlert(true);
  s.noteAlert(false);
  const r = buildReport(s.summary());
  assert.ok(Math.abs(r.goodPct - 40) < 1e-9);
  assert.ok(Math.abs(r.badPct - 40) < 1e-9);
  assert.equal(r.issues[0].key, 'neck');
  assert.ok(Math.abs(r.issues[0].pct - 40) < 1e-9);
  assert.equal(r.issues.find((i) => i.key === 'pitch'), undefined, 'ข้อที่วัดไม่ได้ไม่แสดง');
  assert.equal(r.alerts, 1);
  assert.equal(r.alertsSuppressed, 1);
  assert.equal(r.insufficient, false);
  assert.equal(r.risk.level, 'high');
  const ids = r.stretches.map((x) => x.id);
  assert.ok(ids.includes('chinTuck') && ids.includes('scm') && ids.includes('upperTrap'), ids.join());
  assert.ok(ids.includes('sideBend'), 'อาการอันดับ 2 (ไหล่เอียง 20%) ได้ท่าของตัวเองด้วย');
});

test('buildReport: ข้อมูลน้อย → insufficient และไม่บันทึกประวัติ', () => {
  const s = simulate([[20, { kind: 'evaluated', items: items(), worst: 'good' }]]);
  const r = buildReport(s.summary());
  assert.equal(r.insufficient, true);
  const st = memoryStorage();
  assert.equal(saveSession(r, st).length, 0);
});

test('recommendStretches: ตามปัญหา, ไม่ซ้ำ, มีท่าทั่วไปเมื่อไม่พบปัญหา, เพิ่มลุกเดินเมื่อนั่งนาน', () => {
  const back = recommendStretches([{ key: 'trunk', pct: 50 }]);
  assert.deepEqual(back.map((x) => x.id), ISSUE_STRETCHES.trunk);
  const none = recommendStretches([{ key: 'neck', pct: 2 }]);
  assert.deepEqual(none.map((x) => x.id), ['shoulderRolls', 'chinTuck']);
  const long = recommendStretches([{ key: 'neck', pct: 30 }, { key: 'forward', pct: 25 }], { longSession: true });
  assert.equal(new Set(long.map((x) => x.id)).size, long.length);
  assert.ok(long.some((x) => x.id === 'walkBreak'));
  for (const ids of Object.values(ISSUE_STRETCHES)) for (const id of ids) {
    assert.ok(STRETCHES[id]?.steps.length >= 2, `${id} ต้องมีขั้นตอน`);
  }
});

test('ประวัติเซสชัน: เก็บเฉพาะตัวเลข, จำกัดจำนวน, หารอบก่อนในโหมดเดียวกัน', () => {
  const st = memoryStorage();
  const s = simulate([[120, { kind: 'evaluated', items: items(), worst: 'good' }]]);
  const r = buildReport(s.summary());
  for (let i = 0; i < MAX_SAVED_SESSIONS + 5; i++) saveSession({ ...r, mode: i % 2 ? 'bed' : 'chair' }, st);
  const list = loadSessions(st);
  assert.equal(list.length, MAX_SAVED_SESSIONS);
  assert.deepEqual(Object.keys(compactReport(r)).sort(), ['durationSec', 'endedAt', 'goodPct', 'issues', 'mode', 'risk']);
  assert.equal(previousSession(list, 'bed').mode, 'bed');
  assert.equal(previousSession([], 'chair'), null);
  const r2 = buildReport(s.summary(), { previous: { goodPct: 60, endedAt: 1 } });
  assert.ok(Math.abs(r2.compare.delta - 40) < 1e-9);
});

// ── ความครบถ้วนของแอป ──

test('Service Worker แคชไฟล์แอปครบทุกไฟล์และทุกไฟล์มีอยู่จริง', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const list = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
  for (const f of list) assert.ok(fs.existsSync(path.join(ROOT, f)), `ไม่พบ ${f}`);
  for (const f of fs.readdirSync(path.join(ROOT, 'js'))) assert.ok(list.includes(`js/${f}`), `sw.js ไม่ได้แคช js/${f}`);
  assert.ok(list.includes('index.html') && list.includes('css/styles.css') && list.includes('manifest.json'));
});

test('manifest.json ถูกต้องและไอคอนมีอยู่จริง', () => {
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(mf.display, 'standalone');
  assert.ok(mf.icons.some((i) => i.sizes === '512x512'));
  for (const i of mf.icons) assert.ok(fs.existsSync(path.join(ROOT, i.src)), i.src);
});

test('ไม่มีปุ่ม "เร็ว ๆ นี้" ค้าง และไม่มีปุ่มที่ถูกปิดถาวร', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('เร็ว ๆ นี้'));
  assert.ok(!/class="[^"]*\bsoon\b/.test(html));
  const css = fs.readFileSync(path.join(ROOT, 'css/styles.css'), 'utf8');
  assert.ok(!css.includes('เร็ว ๆ นี้'));
});

test('ทุก id ที่ JS อ้างถึงมีอยู่ใน index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const ids = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, 'js'))) {
    const src = fs.readFileSync(path.join(ROOT, 'js', f), 'utf8');
    for (const m of src.matchAll(/(?:\$|getElementById)\('([a-z0-9-]+)'\)/g)) ids.add(m[1]);
  }
  assert.ok(ids.size > 40);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `ไม่พบ #${id}`);
});
