// เทสต์เครื่องมือวัดสำหรับงานวิจัย
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeParticipantId, sanitizeResearch, researchFromURL, participantLink, isControl, alertsAllowed,
  liveFeedbackAllowed, applyResearchItems, ResearchSessionLog, histPercentile, loadStore, saveStore, saveCurrent,
  recoverInterrupted, nextSessionNo, makeValidationRecord, icc, agreement, sessionsCSV, minutesCSV, validationCSV, exportName,
} from '../js/research.js';
import { computeMetrics, computeSideMetrics, LM } from '../js/metrics.js';
import { assessQuality } from '../js/quality.js';
import { landmarkPitch, PitchSignVerifier, eulerFromRotation, rotationFromMatrix, pearson } from '../js/head-pose.js';
import { FRAME, makePose, makeMatrix, memoryStorage } from './helpers.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

// ── รหัสผู้เข้าร่วม / ค่าตั้งโครงการ ──

test('รหัสผู้เข้าร่วม: รับเฉพาะรูปแบบไม่ระบุตัวตน (P001) ปฏิเสธชื่อจริง', () => {
  assert.equal(normalizeParticipantId(' p001 '), 'P001');
  assert.equal(normalizeParticipantId('SCH12'), 'SCH12');
  for (const bad of ['สมชาย', 'Somchai', 'P1', 'P00001', 'P 001', '', null]) assert.equal(normalizeParticipantId(bad), null, String(bad));
});

test('ลิงก์ผู้เข้าร่วม ↔ อ่านค่าจาก URL', () => {
  const c = sanitizeResearch({ enabled: true, participantId: 'P007', group: 'control', view: 'side' });
  const link = participantLink('https://x.github.io/posture-monitor/?model=full#a', c);
  assert.equal(link, 'https://x.github.io/posture-monitor/?pid=P007&group=control&view=side&lock=1');
  assert.deepEqual(researchFromURL(new URL(link).search), { participantId: 'P007', group: 'control', view: 'side', locked: true, enabled: true });
  assert.equal(researchFromURL('?group=ctrl').group, 'control');
  assert.equal(researchFromURL('?group=exp').group, 'intervention');
  assert.equal(researchFromURL('?model=full'), null);
  assert.equal(researchFromURL('?pid=ชื่อจริง&research=1').participantId, undefined);
});

test('กลุ่มควบคุม: ปิดการแจ้งเตือนและ feedback แบบเรียลไทม์ · กลุ่มทดลอง: เปิด', () => {
  const ctl = sanitizeResearch({ enabled: true, group: 'control' });
  const exp = sanitizeResearch({ enabled: true, group: 'intervention' });
  assert.equal(isControl(ctl), true);
  assert.equal(alertsAllowed(ctl), false);
  assert.equal(liveFeedbackAllowed(ctl), false);
  assert.equal(alertsAllowed(exp), true);
  assert.equal(alertsAllowed(sanitizeResearch({ enabled: false, group: 'control' })), true, 'ปิดโหมดวิจัย = แอปปกติ');
});

test('ตัวชี้วัดหลักเท่านั้น: เหลือคอยื่น/ศีรษะยื่น/ไหล่เอียง · มุมข้างเหลือแค่คอ', () => {
  const mk = () => Object.fromEntries(['neck', 'forward', 'pitch', 'trunk', 'tilt', 'chin'].map((k) => [k, { key: k, available: true }]));
  const c = sanitizeResearch({ enabled: true });
  const front = applyResearchItems(mk(), c, 'front');
  assert.deepEqual(Object.keys(front).filter((k) => front[k].available), ['neck', 'forward', 'tilt']);
  const side = applyResearchItems(mk(), c, 'side');
  assert.deepEqual(Object.keys(side).filter((k) => side[k].available), ['neck']);
  const all = applyResearchItems(mk(), sanitizeResearch({ enabled: true, primaryOnly: false }), 'front');
  assert.equal(Object.values(all).filter((i) => i.available).length, 6);
});

// ── มุมหู–ไหล่ (ตัวแทน CVA) ──

function sidePose({ cva = 60, facing = 1, scale = 0.2 } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.05 }));
  const sh = { x: 0.5, y: 0.6 };
  const r = (cva * Math.PI) / 180;
  const dxPx = Math.cos(r) * scale * FRAME.width * facing;
  const dyPx = Math.sin(r) * scale * FRAME.width;
  const ear = { x: sh.x + dxPx / FRAME.width, y: sh.y - dyPx / FRAME.height };
  lm[LM.LEFT_SHOULDER] = { ...sh, z: 0, visibility: 0.95 };
  lm[LM.LEFT_EAR] = { ...ear, z: 0, visibility: 0.95 };
  lm[LM.NOSE] = { x: ear.x + 0.05 * facing, y: ear.y + 0.01, z: 0, visibility: 0.9 };
  lm[LM.RIGHT_SHOULDER] = { ...sh, visibility: 0.2 };   // ไหล่ไกลถูกบัง
  return lm;
}

test('มุมกล้องด้านข้าง: วัดมุมหู–ไหล่ได้ตรง ทั้งหันซ้ายและหันขวา และขยับเข้าใกล้/ไกลไม่เปลี่ยนค่า', () => {
  for (const cva of [45, 60, 75, 90, 100]) {
    for (const facing of [1, -1]) {
      for (const scale of [0.12, 0.25]) {
        const m = computeSideMetrics(sidePose({ cva, facing, scale }), FRAME);
        assert.equal(m.valid, true);
        near(m.cvaDeg, cva, 1e-6);
        near(m.neckAngle, 90 - cva, 1e-6);
      }
    }
  }
  const m = computeMetrics(sidePose({ cva: 55 }), null, FRAME, null, { view: 'side' });
  assert.equal(m.view, 'side');
  assert.equal(m.shoulderTilt, null, 'มุมข้างวัดไหล่เอียงไม่ได้');
});

test('มุมกล้องด้านข้าง: คุณภาพผ่านเมื่อเห็นหู+ไหล่ข้างเดียว · ไม่เห็นหู → มองไม่ชัด', () => {
  const lm = sidePose({ cva: 60 });
  const m = computeSideMetrics(lm, FRAME);
  assert.notEqual(assessQuality(lm, null, m).level, 'poor');
  lm[LM.LEFT_EAR].visibility = 0.2;
  const m2 = computeSideMetrics(lm, FRAME);
  assert.equal(m2.valid, false);
  assert.equal(assessQuality(lm, null, m2).level, 'poor');
});

test('กล้องด้านหน้า: cvaDeg = 90 − มุมคอ (ค่าประมาณจาก 3D)', () => {
  const { lm, world } = makePose({ headForwardM: 0.1 });
  const m = computeMetrics(lm, world, FRAME);
  near(m.cvaDeg, 90 - m.neckAngle);
  assert.equal(m.cvaSource, 'front3d');
});

// ── ทิศมุมก้ม-เงย ──

/** จุดหน้าผาก/คางหลังหมุนศีรษะ (แปลงจากพิกัด metric ของ MediaPipe → พิกัดภาพ normalized) */
function faceAtPitch(deg) {
  const t = (deg * Math.PI) / 180;
  const h = 0.12;
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // metric: y ขึ้น, z เข้าหากล้อง · หมุนรอบแกน x ด้วย Rx(θ) (ก้มเมื่อ θ > 0)
  const rot = ([x, y, z]) => [x, y * Math.cos(t) - z * Math.sin(t), y * Math.sin(t) + z * Math.cos(t)];
  const toImg = ([x, y, z]) => ({ x: 0.5 + x, y: 0.4 - y * (FRAME.width / FRAME.height), z: -z }); // y ภาพชี้ลง, z น้อย=ใกล้
  lm[10] = toImg(rot([0, h, 0]));
  lm[152] = toImg(rot([0, -h, 0]));
  return lm;
}

test('ทิศมุมก้ม: เมทริกซ์และจุดบนใบหน้าให้ "ก้ม = บวก" ตรงกันภายใต้นิยามพิกัดของ MediaPipe', () => {
  for (const deg of [-20, -5, 10, 25]) {
    const fromMatrix = eulerFromRotation(rotationFromMatrix(makeMatrix({ pitch: deg }))).pitch;
    const fromLm = landmarkPitch(faceAtPitch(deg), FRAME);
    near(fromMatrix, deg, 1e-6);
    near(fromLm, deg, 1e-6);
  }
});

test('PitchSignVerifier: ทิศตรงกัน → ok · สวนทาง → กลับเครื่องหมาย · ไม่ก้ม-เงยพอ → รอ', () => {
  const run = (flip, amp) => {
    const v = new PitchSignVerifier();
    for (let i = 0; i < 120; i++) {
      const p = amp * Math.sin(i / 8);
      v.add(flip ? -p : p, p + 4 + 0.5 * Math.sin(i));
    }
    return v;
  };
  assert.equal(run(false, 15).status, 'ok');
  const f = run(true, 15);
  assert.equal(f.status, 'flipped');
  assert.equal(f.sign, -1);
  assert.equal(run(true, 1).status, 'pending');
  near(pearson([1, 2, 3], [2, 4, 6]), 1);
});

// ── บันทึกรายเซสชัน ──

test('ResearchSessionLog: ค่าเฉลี่ย/SD/ต่ำสุด/เปอร์เซ็นไทล์ CVA ถ่วงเวลา, % ท่าดี, การเตือน', () => {
  const log = new ResearchSessionLog({ participantId: 'P001', group: 'control', view: 'side', sessionNo: 1, baselineCva: 62 }, Date.UTC(2026, 0, 1));
  for (let i = 0; i < 60; i++) log.add(1, { kind: 'evaluated', cva: 60, tilt: 2, primaryStatus: 'good' });
  for (let i = 0; i < 30; i++) log.add(1, { kind: 'evaluated', cva: 45, tilt: -4, primaryStatus: 'poor' });
  for (let i = 0; i < 30; i++) log.add(1, { kind: 'absent' });
  log.noteAlert('control');
  log.noteAlert('control');
  log.noteBreak(false);
  const r = log.record({ endedAt: Date.UTC(2026, 0, 1, 0, 2) });
  near(r.cva_mean, 55);
  near(r.cva_sd, Math.sqrt((60 * 25 + 30 * 100) / 90), 0.01);
  assert.equal(r.cva_min, 45);
  near(r.cva_median, 60.25, 0.3);
  near(r.cva_p10, 45.25, 0.3);
  near(r.tilt_mean_abs, (60 * 2 + 30 * 4) / 90, 0.01);
  near(r.tilt_mean_signed, 0);
  near(r.good_pct, 66.67, 0.01);
  near(r.longest_poor_min, 0.5);
  assert.equal(r.duration_min, 2);
  assert.equal(r.measured_min, 1.5);
  assert.equal(r.alerts_suppressed_control, 2);
  assert.equal(r.alerts_delivered, 0);
  assert.equal(r.breaks_suppressed, 1);
  assert.equal(r.minutes.length, 2);
  assert.equal(r.minutes[0].cva_mean, 60);
  assert.equal(r.minutes[1].measured_s, 30);
  assert.equal(r.cva_baseline, 62);
  assert.equal(r.cva_source, 'side2d');
  assert.equal(histPercentile([0, 0], 0, 0.5), null);
});

test('เก็บข้อมูล: บันทึก/โหลด, ลำดับเซสชันต่อผู้เข้าร่วม, กู้เซสชันที่ถูกปิดกลางคัน (ไม่ซ้ำ)', () => {
  const st = memoryStorage();
  const store = loadStore(st);
  assert.equal(store.sessions.length, 0);
  const log = new ResearchSessionLog({ participantId: 'P002', group: 'intervention', view: 'front', sessionNo: 1 });
  log.add(5, { kind: 'evaluated', cva: 55, primaryStatus: 'good' });
  saveCurrent(log.record(), st);
  const { store: s2, recovered } = recoverInterrupted(store, st);
  assert.equal(recovered.end_reason, 'interrupted');
  assert.equal(s2.sessions.length, 1);
  assert.equal(nextSessionNo(s2, 'P002'), 2);
  assert.equal(nextSessionNo(s2, 'P003'), 1);
  saveCurrent(log.record(), st);
  assert.equal(recoverInterrupted(s2, st).recovered, null, 'ไม่เพิ่มซ้ำ');
  saveStore(s2, st);
  assert.equal(loadStore(st).sessions.length, 1);
});

test('CSV: ไม่มีภาพ, มี BOM, คอลัมน์ตรงพจนานุกรมข้อมูล, ชื่อไฟล์ไม่มีข้อมูลระบุตัวตน', () => {
  const log = new ResearchSessionLog({ participantId: 'P003', group: 'control', view: 'front', sessionNo: 2 });
  for (let i = 0; i < 70; i++) log.add(1, { kind: 'evaluated', cva: 58, tilt: 1, primaryStatus: 'good' });
  const rec = log.record();
  const s = sessionsCSV([rec]);
  assert.ok(s.startsWith('﻿'));
  const [head, row] = s.slice(1).split('\n');
  for (const col of ['participant_id', 'group', 'view', 'session_no', 'duration_min', 'cva_mean', 'cva_min', 'tilt_mean_abs', 'good_pct', 'poor_pct', 'alerts_delivered', 'alerts_suppressed_control']) {
    assert.ok(head.split(',').includes(col), col);
  }
  assert.ok(!head.includes('minutes'));
  assert.ok(row.startsWith('P003,control,front,2'));
  assert.equal(minutesCSV([rec]).trim().split('\n').length, 1 + 2);
  assert.equal(exportName('sessions', 'P003', new Date(Date.UTC(2026, 11, 2))), 'posture_sessions_P003_20261202.csv');
  assert.ok(!/image|png|jpg|base64/i.test(s));
});

// ── ตรวจสอบความแม่นยำ ──

test('ระเบียนตรวจสอบความแม่นยำเก็บค่ามุม+พิกัดจุด (ไม่มีภาพ) และมีช่องกรอกค่าวัดเอง', () => {
  const m = computeSideMetrics(sidePose({ cva: 58 }), FRAME);
  const r = makeValidationRecord({ config: { participantId: 'P001' }, m, cva1s: 58.2, frame: FRAME, n: 3 });
  assert.equal(r.id, 'P001-V03');
  near(r.app_cva_instant, 58, 0.01);
  assert.equal(r.manual_cva, null);
  assert.ok(Number.isFinite(r.ear_px.x));
  assert.ok(!JSON.stringify(r).includes('data:image'));
  assert.equal(validationCSV([r]).trim().split('\n').length, 2);
});

test('ICC ตรงกับตัวอย่างของ Shrout & Fleiss (1979): ICC(2,1)=0.29, ICC(3,1)=0.71', () => {
  const data = [[9, 2, 5, 8], [6, 1, 3, 2], [8, 4, 6, 8], [7, 1, 2, 6], [10, 5, 6, 9], [6, 2, 4, 7]];
  const r = icc(data);
  near(r.icc21, 0.29, 0.005);
  near(r.icc31, 0.71, 0.005);
});

test('agreement: Bland–Altman, MAE, RMSE, r, ICC', () => {
  const ref = [48, 52, 55, 58, 61, 63, 66, 50, 57, 60];
  const app = ref.map((v, i) => v + 2 + (i % 2 ? 1 : -1)); // ค่าแอปสูงกว่า 2° เฉลี่ย ±1
  const a = agreement(app.map((v, i) => [v, ref[i]]));
  assert.equal(a.n, 10);
  near(a.bias, 2);
  near(a.mae, 2);
  near(a.sdDiff, Math.sqrt(10 / 9), 1e-9);
  near(a.loaLow, 2 - 1.96 * Math.sqrt(10 / 9));
  assert.ok(a.r > 0.97);
  assert.ok(a.icc31 > a.icc21, 'มี bias คงที่ → ความสอดคล้องแบบสัมบูรณ์ต่ำกว่าแบบ consistency');
  assert.equal(agreement([[1, null]]).n, 0);
});
