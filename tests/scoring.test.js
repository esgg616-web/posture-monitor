import test from 'node:test';
import assert from 'node:assert/strict';
import { HysteresisGrader, penaltyFor, severityOf, isWritingPose, FatigueAccumulator } from '../js/scoring.js';
import { FATIGUE, SCORE_WEIGHTS } from '../js/config.js';

test('Hysteresis: นั่งคาบเส้นไม่ทำให้สถานะกระพริบ', () => {
  const g = new HysteresisGrader(0.2); // warn 10 → margin 2
  const seq = [9, 10.2, 9.5, 10.1, 9.2, 8.5, 7.9];
  const out = seq.map((d) => g.grade('neck', d, 10, 20));
  assert.deepEqual(out, ['good', 'warn', 'warn', 'warn', 'warn', 'warn', 'good']);
});

test('Hysteresis: bad → warn → good ตามเกณฑ์ขาลง', () => {
  const g = new HysteresisGrader(0.2);
  assert.equal(g.grade('k', 21, 10, 20), 'bad');
  assert.equal(g.grade('k', 18.5, 10, 20), 'bad');   // > 20 − 2
  assert.equal(g.grade('k', 17.5, 10, 20), 'warn');
  assert.equal(g.grade('k', 8.5, 10, 20), 'warn');
  assert.equal(g.grade('k', 7, 10, 20), 'good');
  assert.equal(g.grade('k', null, 10, 20), 'na');
});

test('penaltyFor: ยิ่งรุนแรงโทษยิ่งมาก', () => {
  assert.equal(penaltyFor('good', 5, 10, 20), 0);
  assert.ok(penaltyFor('warn', 11, 10, 20) < penaltyFor('warn', 19, 10, 20));
  assert.ok(penaltyFor('bad', 21, 10, 20) >= 0.8);
  assert.equal(penaltyFor('bad', 1.2, 1, 1), 1); // warn = bad (เท้าคาง)
});

test('severityOf เฉลี่ยถ่วงน้ำหนักเฉพาะตัวที่วัดได้', () => {
  const items = {
    neck: { key: 'neck', status: 'bad', penalty: 1 },
    tilt: { key: 'tilt', status: 'good', penalty: 0 },
    trunk: { key: 'trunk', status: 'na', penalty: 0 },
  };
  const s = severityOf(items, SCORE_WEIGHTS);
  assert.ok(Math.abs(s - SCORE_WEIGHTS.neck / (SCORE_WEIGHTS.neck + SCORE_WEIGHTS.tilt)) < 1e-9);
});

test('isWritingPose: ก้มหัว (± คอ) = ก้มจด, มีไหล่เอียงด้วย = ไม่ใช่', () => {
  const it = (k, s) => ({ key: k, status: s });
  assert.equal(isWritingPose({ a: it('pitch', 'warn'), b: it('neck', 'warn'), c: it('tilt', 'good') }), true);
  assert.equal(isWritingPose({ a: it('pitch', 'warn'), b: it('tilt', 'warn') }), false);
  assert.equal(isWritingPose({ a: it('neck', 'bad') }), false);
});

function run(acc, seconds, args, t0 = 0, fps = 10) {
  let r;
  for (let i = 1; i <= seconds * fps; i++) r = acc.update({ ...args, dt: 1 / fps, now: t0 + i / fps });
  return r;
}

test('Fatigue: อนุโลมช่วงแรก แล้วค่อยสะสม · เสียท่ามากสะสมเร็วกว่า', () => {
  const a = new FatigueAccumulator(FATIGUE);
  const g = run(a, FATIGUE.graceSec - 0.5, { severity: 1, paused: false });
  assert.equal(g.phase, 'grace');
  assert.equal(g.load, 0);

  const mild = new FatigueAccumulator(FATIGUE);
  const severe = new FatigueAccumulator(FATIGUE);
  const rm = run(mild, 15, { severity: 0.35, paused: false });
  const rs = run(severe, 15, { severity: 1, paused: false });
  assert.ok(rs.load > rm.load * 2.5, `severe ${rs.load} vs mild ${rm.load}`);
});

test('Fatigue: ก้มจดได้อนุโลมนานกว่า (writing grace)', () => {
  const a = new FatigueAccumulator(FATIGUE);
  const r = run(a, 6, { severity: 0.6, paused: false, writing: true });
  assert.equal(r.phase, 'grace-writing');
  assert.equal(r.load, 0);
  const r2 = run(a, 4, { severity: 0.6, paused: false, writing: true }, 6);
  assert.ok(r2.load > 0);
});

test('Fatigue: ขยับตัว = หยุดนับ และรีเซ็ตช่วงอนุโลม', () => {
  const a = new FatigueAccumulator(FATIGUE);
  run(a, 10, { severity: 1, paused: false });
  const before = a.load;
  const r = run(a, 5, { severity: 1, paused: true }, 10);
  assert.equal(r.load, before);
  assert.equal(r.phase, 'paused');
  const r2 = run(a, 1, { severity: 1, paused: false }, 15);
  assert.equal(r2.phase, 'grace');
});

test('Fatigue: กลับมานั่งดี ภาระค่อย ๆ ลดลง', () => {
  const a = new FatigueAccumulator(FATIGUE);
  run(a, 20, { severity: 1, paused: false });
  const peak = a.load;
  const r = run(a, 10, { severity: 0, paused: false }, 20);
  assert.equal(r.phase, 'recovering');
  assert.ok(Math.abs(r.load - Math.max(0, peak - (100 / FATIGUE.recoverFullSec) * 10)) < 1e-6);
});

test('Fatigue: เต็ม 100% → เตือนครั้งเดียว แล้วรอ cooldown ก่อนเตือนซ้ำ', () => {
  const a = new FatigueAccumulator(FATIGUE);
  let alerts = 0;
  for (let i = 1; i <= 120 * 10; i++) {
    const r = a.update({ severity: 1, paused: false, dt: 0.1, now: i / 10 });
    if (r.alert) alerts++;
  }
  // ~43 วิ เต็มครั้งแรก, หลังจากนั้นทุก cooldown 45 วิ (ภาระ 70 → 100 ใช้แค่ 12 วิ)
  assert.equal(alerts, 2);
  assert.equal(a.alarmed, true);
  run(a, 60, { severity: 0, paused: false }, 120);
  assert.equal(a.alarmed, false, 'ภาระลดต่ำกว่า rearmBelow → เลิกสถานะเตือน');
});
