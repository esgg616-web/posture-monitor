import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultProfile, median, summarize, separation, profileFromTwoPoints, applyBaseline,
  rebaseByOffset, relaxProfile, passesStandard, loadProfile, saveProfile, clearProfile,
} from '../js/profile.js';
import { METRIC_SPECS, CHIN } from '../js/config.js';
import { memoryStorage } from './helpers.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('median / summarize (ตัดค่า null, ต้องมีข้อมูลพอ)', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  const s = summarize([{ a: 1, b: null }, { a: 3, b: null }, { a: 2, b: 5 }]);
  assert.equal(s.a, 2);
  assert.equal(s.b, null); // มีค่าแค่ 1/3
});

test('separation ตามโหมด', () => {
  assert.equal(separation('up', 5, 25), 20);
  assert.equal(separation('abs', 1, -3), 4);
  near(separation('downPct', 2, 1.8), 10);
});

test('2-Point Calibration: เกณฑ์เริ่มเตือนอยู่กึ่งกลางระหว่างสองท่า', () => {
  const good = { neckAngle: 8, headForwardCm: 1, headPitch: -5, shoulderTilt: 0.5, shoulderFaceRatio: 2.4, headYaw: 3 };
  const bad = { neckAngle: 28, headForwardCm: 7, headPitch: 20, shoulderTilt: 1.0, shoulderFaceRatio: 2.1, headYaw: 4 };
  const { profile, changed } = profileFromTwoPoints(defaultProfile(), good, bad);
  const n = profile.metrics.neck;
  assert.equal(n.base, 8);
  assert.equal(n.warn, 10);     // (28−8)×0.5
  assert.equal(n.bad, 17);      // (28−8)×0.85
  assert.equal(profile.metrics.pitch.base, -5);
  assert.equal(profile.metrics.pitch.warn, 12.5);
  assert.ok(changed.includes('neck') && changed.includes('forward') && changed.includes('pitch') && changed.includes('slump'));
  // ไหล่เอียงต่างกันแค่ 0.5° → ใช้ช่วงมาตรฐาน แต่ฐานเป็นของผู้ใช้
  assert.ok(!changed.includes('tilt'));
  assert.equal(profile.metrics.tilt.base, 0.5);
  assert.equal(profile.metrics.tilt.warn, METRIC_SPECS.tilt.warn);
  // ไม่มีข้อมูลลำตัว → คงค่าเดิม
  assert.equal(profile.metrics.trunk.base, METRIC_SPECS.trunk.base);
  assert.equal(profile.source, 'manual');
  assert.equal(profile.yawBase, 3);
});

test('2-Point: สองท่าห่างกันน้อย → เกณฑ์ไม่ต่ำกว่า minWarn', () => {
  const { profile } = profileFromTwoPoints(defaultProfile(), { neckAngle: 10 }, { neckAngle: 18 });
  assert.equal(profile.metrics.neck.warn, METRIC_SPECS.neck.minWarn); // 8×0.5 = 4 < 5
});

test('applyBaseline ตั้งเฉพาะฐาน / ไม่เขียนทับโปรไฟล์ manual', () => {
  const p = applyBaseline(defaultProfile(), { neckAngle: 12, headPitch: 4 }, { source: 'auto' });
  assert.equal(p.metrics.neck.base, 12);
  assert.equal(p.metrics.neck.warn, METRIC_SPECS.neck.warn);
  assert.equal(p.source, 'auto');
  const manual = { ...defaultProfile(), source: 'manual' };
  assert.equal(applyBaseline(manual, {}, { source: 'auto' }).source, 'manual');
});

test('rebaseByOffset: กล้องขยับ → ฐานเลื่อนตามผลต่าง ท่าเทียบฐานคงเดิม', () => {
  const p0 = applyBaseline(defaultProfile(), { neckAngle: 10, headPitch: 0, shoulderFaceRatio: 2.4 });
  // ก่อนกล้องขยับผู้ใช้ค่อมอยู่ (neck 22) · หลังขยับวัดได้ 30 (กล้องต่ำลง +8°)
  const pre = { neckAngle: 22, headPitch: 10, shoulderFaceRatio: 2.2, headYaw: 0 };
  const post = { neckAngle: 30, headPitch: 18, shoulderFaceRatio: 2.2 * 1.1, headYaw: 5 };
  const p = rebaseByOffset(p0, pre, post);
  assert.equal(p.metrics.neck.base, 18);
  assert.equal(p.metrics.pitch.base, 8);
  near(p.metrics.slump.base, 2.4 * 1.1);
  assert.equal(p.yawBase, 5);
  // ระยะเบี่ยงของท่าปัจจุบันยังเท่าเดิม (12°) → ไม่ "ลืม" ว่าผู้ใช้ค่อมอยู่
  assert.equal(post.neckAngle - p.metrics.neck.base, pre.neckAngle - p0.metrics.neck.base);
});

test('relaxProfile (เตือนผิด): เกณฑ์หลวมขึ้น 15% มีเพดาน, เท้าคางเข้มน้อยลง', () => {
  const p0 = defaultProfile();
  const { profile, relaxed } = relaxProfile(p0, ['neck', 'chin', 'neck']);
  assert.deepEqual(relaxed, ['neck', 'chin']);
  near(profile.metrics.neck.warn, METRIC_SPECS.neck.warn * 1.15);
  assert.ok(profile.metrics.neck.bad > profile.metrics.neck.warn);
  near(profile.chinRestMax, CHIN.restMax * 0.85);
  assert.equal(profile.relaxCount.neck, 1);
  let p = p0;
  for (let i = 0; i < 30; i++) p = relaxProfile(p, ['neck']).profile;
  assert.ok(p.metrics.neck.warn <= METRIC_SPECS.neck.warn * 3 + 1e-9);
  assert.equal(p0.metrics.neck.warn, METRIC_SPECS.neck.warn, 'ไม่แก้โปรไฟล์เดิม');
});

test('passesStandard คัดเฉพาะตัวอย่างท่าดี', () => {
  assert.equal(passesStandard({ neckAngle: 8, headForwardCm: 1, shoulderTilt: 1 }), true);
  assert.equal(passesStandard({ neckAngle: 26, headForwardCm: 1 }), false);
  assert.equal(passesStandard({ neckAngle: 8, shoulderTilt: 6 }), false);
  assert.equal(passesStandard({ neckAngle: null }), false);
});

test('บันทึก/โหลด/ล้างโปรไฟล์ใน storage', () => {
  const st = memoryStorage();
  assert.equal(loadProfile(st), null);
  const p = applyBaseline(defaultProfile(), { neckAngle: 11 }, { source: 'auto' });
  assert.ok(saveProfile(p, st));
  assert.equal(loadProfile(st).metrics.neck.base, 11);
  st.setItem('posture-monitor.profile.v2', '{bad json');
  assert.equal(loadProfile(st), null);
  saveProfile(p, st);
  clearProfile(st);
  assert.equal(loadProfile(st), null);
});
