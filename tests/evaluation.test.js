// เทสต์โหมดทดสอบความแม่นยำ
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  predictedGroups, primaryPrediction, buildProtocol, protocolDuration, EvalRecorder, binaryMetrics, aggregate,
  distanceBucket, summaryCSV, confusionCSV, logCSV, saveTrial, loadTrials, clearTrials, ISSUE_GROUPS,
} from '../js/evaluation.js';
import { memoryStorage } from './helpers.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const items = (flags = {}) => Object.fromEntries(['neck', 'forward', 'pitch', 'trunk', 'tilt', 'chin']
  .map((k) => [k, { key: k, status: flags[k] ?? 'good', available: true }]));
const META = { participant: 'P01', device: 'laptop', light: 'normal', angle: 'front', calib: 'manual', mode: 'chair', protocol: 'test' };

test('predictedGroups: รวมคอ/ศีรษะยื่น/ก้มศีรษะเป็นกลุ่ม "คอยื่น", ไม่นับสถานะดี/วัดไม่ได้', () => {
  assert.deepEqual([...predictedGroups(items({ pitch: 'warn', forward: 'bad' }))], ['neck']);
  assert.deepEqual([...predictedGroups(items({ trunk: 'bad', tilt: 'warn' }))].sort(), ['tilt', 'trunk']);
  assert.equal(predictedGroups(items({ tilt: 'na' })).size, 0);
});

test('primaryPrediction: ตรงกับเฉลยถ้าแอปจับได้ แม้มีอาการอื่นร่วม', () => {
  assert.equal(primaryPrediction(new Set(), 'neck'), 'good');
  assert.equal(primaryPrediction(new Set(['neck', 'trunk']), 'trunk'), 'trunk');
  assert.equal(primaryPrediction(new Set(['tilt']), 'neck'), 'tilt');
});

test('buildProtocol: สลับท่าดีกับท่าเสีย, ทุกอาการครบทุกรอบ, ลำดับสุ่มแต่ซ้ำได้ด้วย seed เดิม', () => {
  const p = buildProtocol({ holdSec: 20, rounds: 2, seed: 'P01' });
  assert.equal(p.length, ISSUE_GROUPS.length * 2 * 2 + 1);
  p.forEach((s, i) => assert.equal(s.label === 'good', i % 2 === 0));
  const round1 = p.slice(0, 8).filter((s) => s.label !== 'good').map((s) => s.label).sort();
  assert.deepEqual(round1, [...ISSUE_GROUPS].sort());
  assert.deepEqual(buildProtocol({ seed: 'P01' }), buildProtocol({ seed: 'P01' }));
  const orders = new Set(['P01', 'P02', 'P03', 'P04', 'P05'].map((sd) => buildProtocol({ seed: sd, rounds: 1 }).map((s) => s.label).join()));
  assert.ok(orders.size > 1, 'ผู้ทดสอบต่างคนได้ลำดับต่างกัน');
  assert.equal(protocolDuration(p, 3), p.length * 23);
});

function runTrial(rec, plan, { fps = 10, t0 = 0 } = {}) {
  let t = t0;
  for (const [truth, sec, frame] of plan) {
    rec.setTruth(truth, t);
    for (let i = 0; i < sec * fps; i++) { t += 1 / fps; rec.add(t, 1 / fps, frame(t)); }
  }
  return t;
}

test('EvalRecorder: นับเป็นวินาที, ไม่นับช่วงเปลี่ยนท่า/ขยับ/มองไม่ชัด', () => {
  const rec = new EvalRecorder({ transitionSec: 3 });
  rec.start(META, 0);
  runTrial(rec, [
    ['good', 13, () => ({ items: items() })],                                       // 10 วิ TN
    ['neck', 13, () => ({ items: items({ neck: 'bad' }) })],                       // 10 วิ TP
    ['trunk', 13, (t) => (t < 31 ? { reason: 'moving' } : { items: items() })],     // ขยับ 5 วิ (ทับช่วงเปลี่ยนท่า) + 8 FN
    ['good', 13, () => ({ items: items({ tilt: 'warn' }) })],                      // 10 วิ FP
  ]);
  const tr = rec.finish();
  near(tr.binary.tn, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  near(tr.binary.tp, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  near(tr.binary.fp, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  near(tr.excluded.transition, 9, 0.25); // 3 ท่า × 3 วิ (ท่าหลังค่อมถูกนับเป็น 'ขยับ' แทน)
  assert.ok(Math.abs(tr.excluded.moving - 5) < 0.15);
  assert.ok(Math.abs(tr.binary.fn - 8) < 0.15);
  near(tr.matrix.neck.neck, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  near(tr.matrix.good.tilt, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  near(tr.perIssue.tilt.fp, 10, 0.15); // ±1 เฟรมที่ 10 FPS
  assert.ok(tr.log.length > 50 && tr.log[0].length === 10);
  assert.equal(rec.active, false);
});

test('binaryMetrics: สูตรมาตรฐาน', () => {
  const m = binaryMetrics({ tp: 40, fn: 10, tn: 45, fp: 5 });
  near(m.accuracy, 0.85);
  near(m.sensitivity, 0.8);
  near(m.specificity, 0.9);
  near(m.precision, 40 / 45);
  near(m.f1, (2 * 0.8 * (40 / 45)) / (0.8 + 40 / 45));
  near(m.balancedAccuracy, 0.85);
  assert.equal(binaryMetrics({ tp: 0, fn: 0, tn: 0, fp: 0 }).accuracy, null);
});

test('aggregate: รวมหลายผู้ทดสอบ และแยกตามเงื่อนไข', () => {
  const mk = (participant, light, distanceCm, correct) => {
    const rec = new EvalRecorder({ transitionSec: 0 });
    rec.start({ ...META, participant, light }, 0);
    runTrial(rec, [
      ['good', 10, () => ({ items: items(), distanceCm })],
      ['neck', 10, () => ({ items: items(correct ? { neck: 'bad' } : {}), distanceCm })],
    ]);
    return rec.finish();
  };
  const trials = [mk('P01', 'normal', 70, true), mk('P02', 'backlit', 130, false)];
  const a = aggregate(trials);
  assert.equal(a.participants, 2);
  near(a.overall.accuracy, 0.75, 1e-6);
  near(a.overall.sensitivity, 0.5, 1e-6);
  near(a.byCondition.light.normal.accuracy, 1, 1e-6);
  near(a.byCondition.light.backlit.accuracy, 0.5, 1e-6);
  assert.ok(a.byCondition.distance.mid && a.byCondition.distance.far);
  near(a.perIssue.neck.sensitivity, 0.5, 1e-6);
  near(a.classAccuracy, 0.75, 1e-6);
  assert.equal(distanceBucket(50), 'near');
  assert.equal(distanceBucket(null), 'unknown');
});

test('CSV: มี BOM สำหรับ Excel ภาษาไทย, escape ถูกต้อง, จำนวนแถวครบ', () => {
  const rec = new EvalRecorder({ transitionSec: 0 });
  rec.start({ ...META, participant: 'P,"9"' }, 0);
  runTrial(rec, [['good', 5, () => ({ items: items(), values: { neckAngle: 7.26 } })]]);
  const tr = rec.finish();
  const s = summaryCSV([tr]);
  assert.ok(s.startsWith('﻿'));
  assert.ok(s.includes('"P,""9"""'));
  assert.equal(s.trim().split('\n').length, 2);
  assert.equal(confusionCSV(aggregate([tr])).trim().split('\n').length, 6);
  const log = logCSV([tr]);
  assert.equal(log.trim().split('\n').length, 1 + tr.log.length);
  assert.ok(log.includes(',7.3,'));
});

test('บันทึก/โหลด/ล้างผลทดสอบ', () => {
  const st = memoryStorage();
  const rec = new EvalRecorder();
  rec.start(META, 0);
  runTrial(rec, [['good', 20, () => ({ items: items() })]]);
  const r = saveTrial(rec.finish(), st);
  assert.equal(r.ok, true);
  assert.equal(loadTrials(st).length, 1);
  clearTrials(st);
  assert.equal(loadTrials(st).length, 0);
  // พื้นที่เต็ม → ไม่ throw
  const full = { getItem: () => '[]', setItem: () => { throw new Error('QuotaExceeded'); }, removeItem() {} };
  rec.start(META, 0);
  runTrial(rec, [['good', 5, () => ({ items: items() })]]);
  assert.equal(saveTrial(rec.finish(), full).ok, false);
});
