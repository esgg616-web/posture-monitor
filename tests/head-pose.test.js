import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rotationFromMatrix, eulerFromRotation, focalFromFov, irisDiameterPx, distanceFromIrisCm,
  gazeDownScore, computeFaceMetrics,
} from '../js/head-pose.js';
import { FRAME, makeMatrix } from './helpers.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('มุมศีรษะ: ก้ม 20° อ่านได้ pitch = 20 ทั้ง column-major และ row-major', () => {
  for (const columnMajor of [true, false]) {
    const e = eulerFromRotation(rotationFromMatrix(makeMatrix({ pitch: 20, columnMajor })));
    near(e.pitch, 20);
    near(e.yaw, 0);
  }
});

test('มุมศีรษะ: หัน 30° ไม่ทำให้ pitch เพี้ยน / เอียง 10° อ่าน roll ได้', () => {
  const e = eulerFromRotation(rotationFromMatrix(makeMatrix({ pitch: 15, yaw: 30 })));
  near(e.pitch, 15);
  near(e.yaw, 30);
  const r = eulerFromRotation(rotationFromMatrix(makeMatrix({ roll: 10 })));
  near(r.roll, 10);
  near(r.pitch, 0);
});

test('ระยะห่างจากม่านตา: focal 1065 px, ม่านตา 20 px → ~62 ซม.', () => {
  const f = focalFromFov(1280, 62);
  near(f, 640 / Math.tan((31 * Math.PI) / 180));
  near(distanceFromIrisCm(20, f, 11.7), (f * 1.17) / 20);
  assert.equal(distanceFromIrisCm(0, f, 11.7), null);
});

function faceLandmarks(irisRadiusPx, cheekHalfPx = 80) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const put = (i, px, py) => { lm[i] = { x: px / FRAME.width, y: py / FRAME.height, z: 0 }; };
  const iris = (base, cx, cy) => {
    put(base, cx, cy);
    put(base + 1, cx + irisRadiusPx, cy);
    put(base + 2, cx, cy - irisRadiusPx);
    put(base + 3, cx - irisRadiusPx, cy);
    put(base + 4, cx, cy + irisRadiusPx);
  };
  iris(468, 600, 300);
  iris(473, 680, 300);
  put(234, 640 - cheekHalfPx, 330);
  put(454, 640 + cheekHalfPx, 330);
  return lm;
}

test('เส้นผ่านศูนย์กลางม่านตาและระยะ: ม่านตาใหญ่ขึ้น 2 เท่า = ใกล้ขึ้นครึ่งหนึ่ง', () => {
  const d1 = irisDiameterPx(faceLandmarks(10), FRAME);
  near(d1, 20);
  const m1 = computeFaceMetrics(faceLandmarks(10), makeMatrix(), null, FRAME, { hfovDeg: 62, irisMm: 11.7 });
  const m2 = computeFaceMetrics(faceLandmarks(20), makeMatrix(), null, FRAME, { hfovDeg: 62, irisMm: 11.7 });
  near(m2.distanceCm * 2, m1.distanceCm);
  near(m1.faceWidthPx, 160);
});

test('ความกว้างหน้าถูกชดเชยเมื่อหันหน้า (÷ cos yaw)', () => {
  const m = computeFaceMetrics(faceLandmarks(10, 80 * Math.cos(Math.PI / 6)), makeMatrix({ yaw: 30 }), null, FRAME, { hfovDeg: 62, irisMm: 11.7 });
  near(m.faceWidthCorrected, 160, 1e-6);
});

test('เหลือบตามองลง: blendshape สูงแต่มุมศีรษะไม่เปลี่ยน', () => {
  const bs = [{ categoryName: 'eyeLookDownLeft', score: 0.7 }, { categoryName: 'eyeLookDownRight', score: 0.6 }];
  near(gazeDownScore(bs), 0.65);
  assert.equal(gazeDownScore(null), null);
  const m = computeFaceMetrics(faceLandmarks(10), makeMatrix({ pitch: 0 }), bs, FRAME, { hfovDeg: 62, irisMm: 11.7 });
  near(m.pitch, 0);
  assert.ok(m.gazeDown > 0.6);
});
