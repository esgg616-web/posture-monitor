import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics, buildItems, deviation, LM, sagittalAngle, metricValues } from '../js/metrics.js';
import { OneEuroFilter, SubsetSmoother, ScalarSmoother } from '../js/one-euro.js';
import { BIOMECH } from '../js/config.js';
import { defaultProfile } from '../js/profile.js';
import { FRAME, makePose, makeFace } from './helpers.js';

const items = (m, p = defaultProfile()) => buildItems(m, p, BIOMECH);

test('ท่าตรง: มุมคอ ~0°, ไม่มีระยะเบี่ยงเกินเกณฑ์', () => {
  const { lm, world } = makePose();
  const m = computeMetrics(lm, world, FRAME);
  assert.equal(m.valid, true);
  assert.ok(Math.abs(m.neckAngle) < 1);
  assert.ok(Math.abs(m.shoulderTilt) < 0.5);
  const it = items(m);
  assert.ok(it.neck.dev < it.neck.warn);
  assert.equal(it.pitch.available, false, 'ไม่มีใบหน้า → pitch วัดไม่ได้');
});

test('คอยื่น 10 ซม.: มุมคอ ~22°, ภาระคอ = 5 + 4.5 × 3.94 กก.', () => {
  const { lm, world } = makePose({ headForwardM: 0.10 });
  const m = computeMetrics(lm, world, FRAME);
  assert.ok(Math.abs(m.neckAngle - Math.atan2(0.10, 0.25) * 180 / Math.PI) < 0.01);
  const it = items(m);
  assert.ok(Math.abs(it.forward.dev - 10) < 1e-6);
  assert.ok(Math.abs(it.forward.load - (5 + 4.5 * (10 / 2.54))) < 1e-6);
});

test('ภาระคอคิดจากการยื่นเทียบท่าปกติของผู้ใช้', () => {
  const { lm, world } = makePose({ headForwardM: 0.04 });
  const p = defaultProfile();
  p.metrics.forward.base = 4; // ท่าปกติของผู้ใช้หูอยู่หน้าไหล่ 4 ซม. อยู่แล้ว
  const it = items(computeMetrics(lm, world, FRAME), p);
  assert.ok(Math.abs(it.forward.dev) < 1e-6);
  assert.equal(it.forward.load, 5);
});

test('ไหล่ซ้ายต่ำกว่า → shoulderTilt เป็นบวก, ระยะเบี่ยงแบบ abs', () => {
  const m = computeMetrics(...Object.values(makePose({ tiltPx: 30 })), FRAME);
  assert.ok(m.shoulderTilt > 5);
  assert.ok(items(m).tilt.dev > 5);
});

test('ลำตัวเอนไปหน้า → trunkAngle เป็นบวก', () => {
  const m = computeMetrics(...Object.values(makePose({ trunkForwardM: 0.2 })), FRAME);
  assert.ok(m.trunkAngle > 20);
});

test('มือใกล้คาง → dev ≥ 1 (เกินเกณฑ์)', () => {
  const near = items(computeMetrics(...Object.values(makePose({ handAtChin: true })), FRAME));
  const far = items(computeMetrics(...Object.values(makePose()), FRAME));
  assert.ok(near.chin.dev >= 1);
  assert.ok(far.chin.dev < 1);
});

test('ไม่เห็นไหล่ → valid=false', () => {
  const { lm, world } = makePose();
  lm[LM.LEFT_SHOULDER].visibility = 0.2;
  assert.equal(computeMetrics(lm, world, FRAME).valid, false);
});

test('ข้อมูลใบหน้า: สัดส่วนไหล่/หน้า, ระยะ, ความกว้างไหล่จริง', () => {
  const { lm, world } = makePose();
  const m = computeMetrics(lm, world, FRAME, makeFace({ faceWidthPx: 160, distanceCm: 60 }));
  const shoulderPx = 0.24 * FRAME.width;
  assert.ok(Math.abs(m.shoulderFaceRatio - shoulderPx / 160) < 1e-9);
  assert.equal(m.distanceCm, 60);
  assert.ok(Math.abs(m.shoulderWidthCm - (shoulderPx * 60) / 1065) < 1e-9);
});

test('สัดส่วนไหล่/หน้าไม่เปลี่ยนเมื่อขยับเข้าใกล้กล้อง (ทุกอย่างขยายเท่ากัน)', () => {
  const far = makePose();
  const m1 = computeMetrics(far.lm, far.world, FRAME, makeFace({ faceWidthPx: 160 }));
  // ใกล้ขึ้น 1.5 เท่า: ขยายพิกัดรอบจุดกลาง
  const near = makePose();
  near.lm = near.lm.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * 1.5, y: 0.5 + (p.y - 0.5) * 1.5 }));
  const m2 = computeMetrics(near.lm, near.world, FRAME, makeFace({ faceWidthPx: 240 }));
  assert.ok(Math.abs(m1.shoulderFaceRatio - m2.shoulderFaceRatio) < 1e-9);
  assert.ok(Math.abs(m1.shoulderTilt - m2.shoulderTilt) < 1e-9);
});

test('ไม่เห็นสะโพก + มีฐานสัดส่วนไหล่/หน้า → ใช้ "ไหล่ห่อ" แทนมุมลำตัว', () => {
  const { lm, world } = makePose({ hips: false });
  const p = defaultProfile();
  const m0 = computeMetrics(lm, world, FRAME, makeFace({ faceWidthPx: 160 }));
  p.metrics.slump.base = m0.shoulderFaceRatio;
  const m = computeMetrics(lm, world, FRAME, makeFace({ faceWidthPx: 160 / 0.88 })); // ไหล่แคบลง 12% เทียบหน้า
  const it = items(m, p);
  assert.equal(it.trunk.source, 'slump');
  assert.ok(Math.abs(it.trunk.dev - 12) < 1e-6);
});

test('deviation: up / abs / downPct / ฐานยังไม่รู้', () => {
  assert.equal(deviation(25, { mode: 'up', base: 5 }), 20);
  assert.equal(deviation(-3, { mode: 'abs', base: 1 }), 4);
  assert.ok(Math.abs(deviation(1.8, { mode: 'downPct', base: 2 }) - 10) < 1e-9);
  assert.equal(deviation(10, { mode: 'up', base: null }), null);
  assert.ok(Math.abs(sagittalAngle({ y: 0, z: 0 }, { y: -1, z: -1 }).angle - 45) < 1e-9);
});

test('metricValues คืนเฉพาะค่าที่ใช้ปรับเทียบ (null เมื่อวัดไม่ได้)', () => {
  const v = metricValues(computeMetrics(...Object.values(makePose()), FRAME));
  assert.equal(v.headPitch, null);
  assert.ok(Number.isFinite(v.neckAngle));
});

test('One Euro Filter ลดสัญญาณรบกวนขณะนิ่ง และตามทันเมื่อขยับ', () => {
  const f = new OneEuroFilter({ minCutoff: 1.0, beta: 0.4 });
  let seed = 42;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  let rawVar = 0;
  let outVar = 0;
  for (let i = 0; i < 300; i++) {
    const noise = rand() * 0.02;
    const out = f.filter(0.5 + noise, i / 30);
    if (i > 30) { rawVar += noise ** 2; outVar += (out - 0.5) ** 2; }
  }
  assert.ok(outVar < rawVar * 0.3);
  let v;
  for (let i = 300; i < 315; i++) v = f.filter(0.7, i / 30);
  assert.ok(v > 0.68);
});

test('SubsetSmoother กรองเฉพาะจุดที่กำหนด / ScalarSmoother ข้ามค่า null', () => {
  const s = new SubsetSmoother({ minCutoff: 1, beta: 0 }, [1]);
  s.apply([{ x: 0, y: 0 }, { x: 0, y: 0 }], 0);
  const out = s.apply([{ x: 1, y: 1 }, { x: 1, y: 1 }], 1 / 30);
  assert.equal(out[0].x, 1);       // ไม่ได้กรอง
  assert.ok(out[1].x < 1);         // กรองแล้ว
  const sc = new ScalarSmoother({ minCutoff: 1, beta: 0 }, ['a', 'b']);
  const r = sc.apply({ a: 1, b: null }, 0);
  assert.equal(r.b, null);
});
