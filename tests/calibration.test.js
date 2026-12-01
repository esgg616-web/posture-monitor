import test from 'node:test';
import assert from 'node:assert/strict';
import { Capture, AutoCalibrator, CameraShiftDetector, MetricHistory } from '../js/calibration.js';
import { classifyContext } from '../js/context.js';
import { computeMetrics, LM } from '../js/metrics.js';
import { CAMERA_SHIFT, AUTO_CAL, CONTEXT } from '../js/config.js';
import { FRAME, makePose, makeFace } from './helpers.js';

const OK = { ok: true, still: true };

test('Capture: นับถอยหลัง → เก็บตัวอย่าง → เสร็จ พร้อมค่ามัธยฐาน', () => {
  const c = new Capture({ prepSec: 2, captureSec: 3, intervalMs: 100, minSamples: 10 }).start(0);
  for (let i = 1; i <= 60; i++) {
    const t = i / 10;
    c.add(t, { neckAngle: 10 + (i % 3) }, OK);
    if (t === 1) assert.equal(c.status(t).phase, 'prep');
  }
  assert.equal(c.phase, 'done');
  const r = c.result();
  assert.ok(r.ok);
  assert.equal(r.medians.neckAngle, 11);
});

test('Capture (requireStill): ขยับระหว่างเก็บ → เริ่มเก็บใหม่ / ไม่นิ่งเลย → หมดเวลา', () => {
  const c = new Capture({ captureSec: 1, requireStill: true, stillSec: 0.5, intervalMs: 100, minSamples: 5, timeoutSec: 10 }).start(0);
  let t = 0;
  const step = (still, n) => { for (let i = 0; i < n; i++) { t += 0.1; c.add(t, { a: 1 }, { ok: true, still }); } };
  step(true, 8);   // นิ่ง 0.5 วิ แล้วเริ่มเก็บ
  assert.equal(c.phase, 'capture');
  step(false, 1);  // ขยับ
  assert.equal(c.phase, 'waitStill');
  step(true, 20);
  assert.equal(c.phase, 'done');

  const c2 = new Capture({ captureSec: 1, requireStill: true, stillSec: 0.5, timeoutSec: 2 }).start(0);
  for (let i = 1; i <= 30; i++) c2.add(i / 10, {}, { ok: true, still: false });
  assert.equal(c2.phase, 'timeout');
});

test('AutoCalibrator: ใช้เฉพาะตัวอย่างท่าดี ได้ค่าฐานเมื่อครบจำนวน/ช่วงเวลา', () => {
  const a = new AutoCalibrator(AUTO_CAL);
  a.start(0);
  let r = null;
  for (let i = 1; i <= 120 * 10 && !r; i++) {
    const t = i / 10;
    const goodPose = i % 4 !== 0;
    const v = goodPose ? { neckAngle: 9, headPitch: 3, shoulderTilt: 1 } : { neckAngle: 35, headPitch: 25 };
    a.add(t, v, true);
    r = a.check(t);
  }
  assert.ok(r?.ok);
  assert.equal(r.medians.neckAngle, 9, 'ตัวอย่างท่าแย่ถูกคัดทิ้ง');
  assert.equal(r.medians.headPitch, 3);
  assert.equal(a.active, false);
});

test('AutoCalibrator: ข้อมูลไม่พอภายในเวลา → ไม่สำเร็จ', () => {
  const a = new AutoCalibrator({ ...AUTO_CAL, windowSec: 5 });
  a.start(0);
  let r = null;
  for (let i = 1; i <= 70 && !r; i++) { a.add(i / 10, { neckAngle: 40 }, true); r = a.check(i / 10); }
  assert.deepEqual(r, { done: true, ok: false });
});

function feed(det, poses, fps = 30) {
  let hit = false;
  poses.forEach((lm, i) => { if (det.update(lm, i / fps, FRAME.width / FRAME.height)) hit = true; });
  return hit;
}

test('ตรวจกล้องขยับ: ทุกจุดเลื่อนพร้อมกันเร็ว ๆ → ใช่', () => {
  const det = new CameraShiftDetector(CAMERA_SHIFT);
  const poses = [];
  for (let i = 0; i < 15; i++) poses.push(makePose().lm);
  for (let i = 1; i <= 8; i++) poses.push(makePose({ shiftX: 0.02 * i, shiftY: 0.012 * i }).lm);
  assert.equal(feed(det, poses), true);
});

test('ตรวจกล้องขยับ: โน้มศีรษะไปหน้า (หัวขยับ ไหล่นิ่ง) → ไม่ใช่', () => {
  const det = new CameraShiftDetector(CAMERA_SHIFT);
  const poses = [];
  for (let i = 0; i < 15; i++) poses.push(makePose().lm);
  for (let i = 1; i <= 8; i++) {
    const { lm } = makePose();
    for (const k of [LM.NOSE, LM.LEFT_EYE, LM.RIGHT_EYE, LM.LEFT_EAR, LM.RIGHT_EAR]) lm[k] = { ...lm[k], y: lm[k].y + 0.02 * i };
    poses.push(lm);
  }
  assert.equal(feed(det, poses), false);
});

test('ตรวจกล้องขยับ: ขยับช้า ๆ ไม่นับ', () => {
  const det = new CameraShiftDetector(CAMERA_SHIFT);
  const poses = [];
  for (let i = 0; i < 90; i++) poses.push(makePose({ shiftX: 0.0005 * i }).lm);
  assert.equal(feed(det, poses), false);
});

test('MetricHistory เก็บเฉพาะช่วงเวลาล่าสุด', () => {
  const h = new MetricHistory(2);
  for (let i = 0; i <= 50; i++) h.push(i / 10, { v: i });
  assert.equal(h.items[0].values.v, 30);
  assert.deepEqual(h.window(4.5, 4.7).map((x) => x.v), [45, 46, 47]);
});

test('แยกบริบท: ขยับเร็ว / หันหัว / เอื้อม / นิ่ง', () => {
  const { lm, world } = makePose();
  const m = computeMetrics(lm, world, FRAME, makeFace());
  const base = { m, lm, frame: FRAME, yawBase: 0 };
  assert.equal(classifyContext({ ...base, speed: 0.1 }, CONTEXT), 'still');
  assert.equal(classifyContext({ ...base, speed: 2 }, CONTEXT), 'moving');
  const turned = computeMetrics(lm, world, FRAME, makeFace({ yaw: 40 }));
  assert.equal(classifyContext({ ...base, m: turned, speed: 0.1 }, CONTEXT), 'turning');
  const reach = makePose();
  reach.lm[LM.RIGHT_WRIST] = { x: 0.05, y: 0.5, z: 0, visibility: 0.9 };
  const mr = computeMetrics(reach.lm, reach.world, FRAME);
  assert.equal(classifyContext({ speed: 0.1, m: mr, lm: reach.lm, frame: FRAME }, CONTEXT), 'reaching');
});
