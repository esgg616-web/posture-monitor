// เทสต์เฟส 3: โหมด, ล็อกเป้าหมาย, ตรวจคนจริง, การแจ้งเตือน, พัก, ประหยัดพลังงาน, การตั้งค่า
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODES, effectiveProfile, applyDisabled, disabledSet } from '../js/modes.js';
import { TargetLocker, matchFace, poseCenter } from '../js/tracking.js';
import { LivenessDetector, binnedStd } from '../js/anti-cheat.js';
import { AlertManager, BreakTimer, inQuietHours, parseHHMM } from '../js/notify.js';
import { AdaptiveFps, WakeLockManager } from '../js/power.js';
import { sanitizeSettings, loadSettings, saveSettings, hasPrivacyAck, setPrivacyAck, clearAllStoredData } from '../js/settings.js';
import { defaultProfile, saveProfile, loadProfile } from '../js/profile.js';
import { HysteresisGrader } from '../js/scoring.js';
import { buildItems, computeMetrics } from '../js/metrics.js';
import { AutoCalibrator } from '../js/calibration.js';
import { TRACKING, LIVENESS, ALERTS, BREAK, BIOMECH, DEFAULT_SETTINGS, AUTO_CAL } from '../js/config.js';
import { FRAME, makePose, memoryStorage } from './helpers.js';

const S = (o = {}) => sanitizeSettings({ ...DEFAULT_SETTINGS, ...o });

// ── โหมด ──

test('โหมดเก้าอี้: เกณฑ์เท่าเดิม · โหมดเตียง/พื้น: ผ่อนหลังค่อมมากกว่าคอ', () => {
  const p = defaultProfile();
  const chair = effectiveProfile(p, S({ mode: 'chair' }));
  assert.equal(chair.metrics.trunk.warn, p.metrics.trunk.warn);
  const bed = effectiveProfile(p, S({ mode: 'bed' }));
  assert.ok(Math.abs(bed.metrics.trunk.warn - p.metrics.trunk.warn * MODES.bed.scale.trunk) < 1e-9);
  assert.ok(bed.metrics.trunk.warn / p.metrics.trunk.warn > bed.metrics.neck.warn / p.metrics.neck.warn);
  assert.equal(bed.metrics.neck.base, p.metrics.neck.base, 'ฐานไม่เปลี่ยน');
  assert.equal(p.metrics.trunk.warn, 9, 'ไม่แก้โปรไฟล์ต้นฉบับ');
});

test('โหมดเตียง: ลำตัวเอน 14° ไม่เตือน แต่โหมดเก้าอี้เตือน', () => {
  const { lm, world } = makePose({ trunkForwardM: 0.12 });
  const m = computeMetrics(lm, world, FRAME);
  const grade = (mode) => new HysteresisGrader(0.2).apply(buildItems(m, effectiveProfile(defaultProfile(), S({ mode })), BIOMECH)).trunk.status;
  assert.notEqual(grade('chair'), 'good');
  assert.equal(grade('bed'), 'good');
});

test('Accessibility: ปิดการตรวจบางข้อได้ (เฉพาะโหมดนี้)', () => {
  const m = computeMetrics(...Object.values(makePose({ tiltPx: 40 })), FRAME);
  const items = () => buildItems(m, defaultProfile(), BIOMECH);
  const a11y = S({ mode: 'accessibility', disabledMetrics: ['tilt', 'chin'] });
  const out = new HysteresisGrader().apply(applyDisabled(items(), a11y));
  assert.equal(out.tilt.status, 'na');
  assert.equal(out.tilt.disabled, true);
  assert.equal(out.chin.status, 'na');
  // โหมดเก้าอี้ไม่ยอมให้ปิด แม้ตั้งค่าค้างไว้
  assert.equal(disabledSet(S({ mode: 'chair', disabledMetrics: ['tilt'] })).size, 0);
  assert.notEqual(new HysteresisGrader().apply(applyDisabled(items(), S({ mode: 'chair', disabledMetrics: ['tilt'] }))).tilt.status, 'na');
});

test('Accessibility: เรียนรู้ค่าเริ่มต้นของตัวเองแม้ไม่ผ่านเกณฑ์มาตรฐาน', () => {
  const run = (standard) => {
    const a = new AutoCalibrator(AUTO_CAL);
    a.start(0);
    let r = null;
    for (let i = 1; i <= 1300 && !r; i++) { a.add(i / 10, { neckAngle: 32, shoulderTilt: 9 }, true, { standard }); r = a.check(i / 10); }
    return r;
  };
  assert.equal(run(true).ok, false, 'โหมดมาตรฐานคัดทิ้งหมด');
  const r = run(false);
  assert.equal(r.ok, true);
  assert.equal(r.medians.neckAngle, 32);
  assert.equal(MODES.accessibility.standardFilter, false);
  assert.equal(MODES.accessibility.scoring, 'progress');
});

// ── ล็อกเป้าหมาย ──

test('ล็อกเป้าหมาย: คนแรก = คนที่ใหญ่สุด, คนเดินผ่านด้านหลังไม่ทำให้สลับ', () => {
  const user = makePose().lm;
  const passer = makePose({ shiftX: 0.3 }).lm.map((p) => ({ ...p, x: 0.8 + (p.x - 0.8) * 0.5, y: 0.4 + (p.y - 0.4) * 0.5 }));
  const L = new TargetLocker(TRACKING);
  assert.equal(L.select([passer, user], 0), 1);
  // ลำดับผลจากโมเดลสลับ → ยังได้คนเดิม
  assert.equal(L.select([user, passer], 0.1), 0);
  assert.equal(L.select([passer, user], 0.2), 1);
});

test('ล็อกเป้าหมาย: ผู้ใช้หายจากภาพ → ไม่จับคนอื่นแทนทันที, หายนานเกิน lostSec → ล็อกคนใหม่', () => {
  const user = makePose().lm;
  const other = makePose({ shiftX: 0.42 }).lm;
  const L = new TargetLocker(TRACKING);
  L.select([user], 0);
  assert.equal(L.select([other], 0.5), -1);
  assert.equal(L.select([other], 0.5 + TRACKING.lostSec + 0.1), 0);
});

test('poseCenter / matchFace', () => {
  const lm = makePose().lm;
  const c = poseCenter(lm);
  assert.ok(Math.abs(c.size - 0.24) < 1e-9);
  const face = (x) => ({ landmarks: Object.assign([], { 1: { x, y: 0.33 } }) });
  assert.equal(matchFace([face(0.9), face(0.51)], lm, TRACKING.faceMatchMax), 1);
  assert.equal(matchFace([face(0.9)], lm, TRACKING.faceMatchMax), -1);
});

// ── Anti-cheating ──

function liveRun({ swayAmp, jitter, blinkEvery = null, seconds = 40, fps = 15 }) {
  const det = new LivenessDetector(LIVENESS);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  let r;
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps;
    const sway = swayAmp * Math.sin(2 * Math.PI * t / 4); // โยกตามการหายใจ ~4 วิ/รอบ
    const lm = makePose({ shiftX: sway }).lm.map((p) => ({ ...p, x: p.x + rand() * jitter, y: p.y + rand() * jitter }));
    const blink = blinkEvery && i % Math.round(blinkEvery * fps) === 0 ? 0.9 : 0.05;
    r = det.update(t, lm, 0.24, 16 / 9, blinkEvery === undefined ? null : blink);
  }
  return r;
}

test('Anti-cheating: รูปถ่าย (jitter ของโมเดลอย่างเดียว ไม่กะพริบตา) → ไม่ใช่คนจริง', () => {
  const r = liveRun({ swayAmp: 0, jitter: 0.004, blinkEvery: null });
  assert.equal(r.live, false);
  assert.ok(r.std < LIVENESS.minStd, `std=${r.std}`);
});

test('Anti-cheating: คนจริงนั่งนิ่ง (โยกตัวเล็กน้อย + กะพริบตา) → คนจริง', () => {
  assert.equal(liveRun({ swayAmp: 0.006, jitter: 0.004, blinkEvery: 4 }).live, true);
});

test('Anti-cheating: นิ่งมากแต่ยังกะพริบตา → ยังนับเป็นคนจริง', () => {
  assert.equal(liveRun({ swayAmp: 0, jitter: 0.002, blinkEvery: 5 }).live, true);
});

test('Anti-cheating: ไม่มีข้อมูลใบหน้า ใช้การนิ่งอย่างเดียวแต่รอนานกว่า', () => {
  const det = new LivenessDetector(LIVENESS);
  const lm = makePose().lm;
  let r;
  for (let i = 0; i < 25 * 10; i++) r = det.update(i / 10, lm, 0.24, 16 / 9, null);
  assert.equal(r.live, true, 'ยังไม่ถึง noFaceStillSec');
  for (let i = 250; i < 40 * 10; i++) r = det.update(i / 10, lm, 0.24, 16 / 9, null);
  assert.equal(r.live, false);
});

test('binnedStd: เฉลี่ยรายวินาทีตัด jitter ความถี่สูงออก', () => {
  const samples = [];
  for (let i = 0; i < 100; i++) samples.push({ t: i / 10, pts: [{ x: i % 2 ? 1.01 : 0.99, y: 1 }] });
  assert.ok(binnedStd(samples, 1) < 0.002);
});

// ── การแจ้งเตือน ──

test('Quiet Hours: ช่วงข้ามเที่ยงคืนและช่วงในวันเดียว', () => {
  const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
  assert.equal(inQuietHours(at(23), '22:00', '07:00'), true);
  assert.equal(inQuietHours(at(6, 59), '22:00', '07:00'), true);
  assert.equal(inQuietHours(at(7), '22:00', '07:00'), false);
  assert.equal(inQuietHours(at(12, 30), '12:00', '13:00'), true);
  assert.equal(inQuietHours(at(13), '12:00', '13:00'), false);
  assert.equal(inQuietHours(at(10), '10:00', '10:00'), false);
  assert.equal(parseHHMM('25:00'), null);
});

test('AlertManager: ไล่ระดับ ป๊อปอัป → เสียงนุ่ม → เสียงชัด และกลับระดับแรกเมื่อเว้นนาน', () => {
  const a = new AlertManager(ALERTS);
  const s = S({ maxAlertsPerHour: 30 });
  const d = new Date(2026, 0, 1, 10);
  assert.equal(a.decide(0, d, s).level, 0);
  assert.equal(a.decide(300, d, s).level, 1);
  assert.equal(a.decide(600, d, s).level, 2);
  assert.equal(a.decide(900, d, s).level, 2, 'ไม่เกินระดับสูงสุด');
  assert.equal(a.decide(900 + 700, d, s).level, 2, 'เว้น 10–15 นาที คงระดับเดิม');
  assert.equal(a.decide(1600 + ALERTS.resetAfterSec + 1, d, s).level, 0);
});

test('AlertManager: จำกัดจำนวนครั้งต่อชั่วโมง และ Quiet Hours', () => {
  const a = new AlertManager(ALERTS);
  const s = S({ maxAlertsPerHour: 3 });
  const d = new Date(2026, 0, 1, 10);
  const res = [0, 60, 120, 180].map((t) => a.decide(t, d, s));
  assert.deepEqual(res.map((r) => r.allowed), [true, true, true, false]);
  assert.equal(res[3].reason, 'rate');
  assert.equal(a.decide(3601, d, s).allowed, true, 'ครบชั่วโมงแล้วเตือนได้อีก');
  const q = S({ quietEnabled: true, quietStart: '22:00', quietEnd: '07:00' });
  assert.deepEqual(new AlertManager(ALERTS).decide(0, new Date(2026, 0, 1, 23), q), { allowed: false, reason: 'quiet' });
});

test('BreakTimer: ครบ 40 นาทีเตือน (แม้ท่าดี), ไม่ลุก → เตือนซ้ำทุก 10 นาที, ออกจากกล้อง ≥ 1 นาที → นับใหม่', () => {
  const b = new BreakTimer(BREAK);
  let reminds = 0;
  for (let i = 0; i < 40 * 60; i++) if (b.update({ present: true, dt: 1, breakMinutes: 40 }).remind) reminds++;
  assert.equal(reminds, 1);
  for (let i = 0; i < 10 * 60; i++) if (b.update({ present: true, dt: 1, breakMinutes: 40 }).remind) reminds++;
  assert.equal(reminds, 2);
  // หายจากกล้อง 30 วิ = ยังไม่นับว่าพัก
  for (let i = 0; i < 30; i++) b.update({ present: false, dt: 1, breakMinutes: 40 });
  assert.ok(b.seated > 0);
  let took = false;
  for (let i = 0; i < 40; i++) took = b.update({ present: false, dt: 1, breakMinutes: 40 }).tookBreak || took;
  assert.equal(took, true);
  assert.equal(b.seated, 0);
});

// ── ประหยัดพลังงาน ──

test('AdaptiveFps: นิ่งในท่าดีต่อเนื่อง → ลด FPS, ขยับ/เสียท่า → กลับเต็มทันที, ปิดได้', () => {
  const a = new AdaptiveFps({ high: 30, low: 10, stableSec: 8 });
  assert.equal(a.update(0, { calm: true }), 30);
  assert.equal(a.update(7.9, { calm: true }), 30);
  assert.equal(a.update(8.1, { calm: true }), 10);
  assert.equal(a.update(8.2, { calm: false }), 30);
  assert.equal(a.update(20, { calm: true, enabled: false }), 30);
});

test('WakeLockManager: ขอ/คืน และขอใหม่เมื่อกลับมาที่หน้า', async () => {
  let requests = 0;
  const makeSentinel = () => {
    const s = { released: false, release: async () => { s.released = true; }, addEventListener() {} };
    return s;
  };
  const nav = { wakeLock: { request: async () => { requests++; return makeSentinel(); } } };
  const w = new WakeLockManager(nav);
  assert.equal(w.supported, true);
  await w.enable();
  assert.equal(w.active, true);
  w.sentinel.released = true; // ระบบปล่อยเองตอนสลับแท็บ
  await w.onVisible();
  assert.equal(requests, 2);
  await w.disable();
  assert.equal(w.active, false);
  await w.onVisible();
  assert.equal(requests, 2, 'ปิดแล้วไม่ขอใหม่');
  assert.equal(new WakeLockManager({}).supported, false);
});

// ── การตั้งค่า ──

test('sanitizeSettings: ค่าผิดรูปถูกแทนด้วยค่าตั้งต้น', () => {
  const s = sanitizeSettings({ mode: 'x', quietStart: '7am', maxAlertsPerHour: 999, breakMinutes: 'abc', disabledMetrics: ['tilt', 'bogus', 'tilt'] });
  assert.equal(s.mode, 'chair');
  assert.equal(s.quietStart, DEFAULT_SETTINGS.quietStart);
  assert.equal(s.maxAlertsPerHour, 30);
  assert.equal(s.breakMinutes, DEFAULT_SETTINGS.breakMinutes);
  assert.deepEqual(s.disabledMetrics, ['tilt']);
});

test('บันทึก/โหลดการตั้งค่า, ความยินยอม และลบข้อมูลทั้งหมด', () => {
  const st = memoryStorage();
  assert.equal(loadSettings(st).mode, 'chair');
  saveSettings({ ...DEFAULT_SETTINGS, mode: 'bed', quietEnabled: true }, st);
  assert.equal(loadSettings(st).mode, 'bed');
  setPrivacyAck(true, st);
  assert.equal(hasPrivacyAck(st), true);
  saveProfile(defaultProfile(), st);
  clearAllStoredData(st);
  assert.equal(loadSettings(st).mode, 'chair');
  assert.equal(hasPrivacyAck(st), false);
  assert.equal(loadProfile(st), null);
});
