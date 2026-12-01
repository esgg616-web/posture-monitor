// evaluation.js — โหมดทดสอบความแม่นยำ: สคริปต์ทดสอบ, บันทึก "เฉลย vs สิ่งที่แอปตัดสิน", คำนวณตัวชี้วัด, CSV
// (ฟังก์ชัน/คลาสล้วน ทดสอบได้ด้วย Node)
//
// หลักการ
//  • เฉลย (ground truth) = ท่าที่ผู้ทดสอบกำลังทำ ตามสคริปต์หรือกดบอกเอง
//  • สิ่งที่แอปตัดสิน = ตัวชี้วัดที่สถานะ "ระวัง/ไม่ดี" (หลัง Hysteresis) ในเฟรมนั้น
//  • ไม่นับ: ช่วงเปลี่ยนท่า, ขยับตัว, มองไม่ชัด, ไม่พบคน, ไม่ใช่คนจริง (รายงานแยกเป็น "เวลาที่ไม่ได้ประเมิน")
//  • นับเป็นวินาที (ถ่วงตามเวลาจริง) ไม่ใช่จำนวนเฟรม → FPS ที่ต่างกันไม่ทำให้ผลเอียง

export const EVAL_LABELS = [
  { id: 'good', label: 'ท่าดี', how: 'นั่งหลังตรง ศีรษะอยู่เหนือไหล่ มองจอตามปกติ' },
  { id: 'neck', label: 'คอยื่น / ก้มคอ', how: 'ยื่นคอเข้าหาจอ หรือก้มศีรษะลงเหมือนอ่านโทรศัพท์' },
  { id: 'trunk', label: 'หลังค่อม', how: 'ทรุดตัว ห่อไหล่ โน้มลำตัวไปข้างหน้า' },
  { id: 'tilt', label: 'ไหล่เอียง', how: 'เอียงตัวให้ไหล่ข้างหนึ่งต่ำกว่าอีกข้างชัดเจน' },
  { id: 'chin', label: 'เท้าคาง', how: 'เอามือเท้าคางข้างใดข้างหนึ่ง' },
];
export const ISSUE_GROUPS = ['neck', 'trunk', 'tilt', 'chin'];
export const LABEL_TEXT = Object.fromEntries(EVAL_LABELS.map((l) => [l.id, l.label]));

/** ตัวชี้วัดของแอป → กลุ่มอาการที่ใช้ทดสอบ */
export const GROUP_OF = { neck: 'neck', forward: 'neck', pitch: 'neck', trunk: 'trunk', tilt: 'tilt', chin: 'chin' };

export const CONDITIONS = {
  light: { label: 'แสง', options: { normal: 'ปกติ', dim: 'สลัว', backlit: 'ย้อนแสง' } },
  angle: { label: 'มุมกล้อง', options: { front: 'ตรงหน้า', oblique: 'เฉียง 30–45°', side: 'ด้านข้าง' } },
  device: { label: 'อุปกรณ์', options: { laptop: 'โน้ตบุ๊ก/คอม', phone: 'มือถือ', tablet: 'แท็บเล็ต' } },
};

/** กลุ่มอาการที่แอปตัดสินว่า "มี" ในเฟรมนี้ */
export function predictedGroups(items) {
  const out = new Set();
  for (const it of Object.values(items ?? {})) {
    if ((it.status === 'warn' || it.status === 'bad') && GROUP_OF[it.key]) out.add(GROUP_OF[it.key]);
  }
  return out;
}

/** คำตอบหลักของแอปสำหรับ confusion matrix: ถ้าตรงกับเฉลยนับว่าตรง, ไม่งั้นเลือกอาการแรกตามลำดับ */
export function primaryPrediction(pred, truth) {
  if (!pred.size) return 'good';
  if (pred.has(truth)) return truth;
  return ISSUE_GROUPS.find((g) => pred.has(g));
}

// ── สคริปต์ทดสอบ ──

/** สุ่มแบบกำหนด seed ได้ (ผลซ้ำได้ระหว่างผู้ทดสอบที่ใช้รหัสเดียวกัน) */
function seeded(seedStr) {
  let h = 2166136261;
  for (const ch of String(seedStr)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * ท่าดีสลับกับท่าเสียทีละท่า, สลับลำดับท่าเสียในแต่ละรอบ (กันผลจากลำดับ/ความล้า)
 * @returns {Array<{label:string, sec:number}>}
 */
export function buildProtocol({ holdSec = 20, rounds = 2, seed = 'P01', issues = ISSUE_GROUPS } = {}) {
  const rand = seeded(seed);
  const steps = [];
  for (let r = 0; r < rounds; r++) {
    const order = [...issues];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const g of order) {
      steps.push({ label: 'good', sec: holdSec });
      steps.push({ label: g, sec: holdSec });
    }
  }
  steps.push({ label: 'good', sec: holdSec });
  return steps;
}

export const protocolDuration = (steps, transitionSec) => steps.reduce((a, s) => a + s.sec + transitionSec, 0);

// ── ตัวบันทึกผล ──

const emptyBinary = () => ({ tp: 0, fp: 0, tn: 0, fn: 0 });
const emptyMatrix = () => Object.fromEntries(EVAL_LABELS.map((r) => [r.id, Object.fromEntries(EVAL_LABELS.map((c) => [c.id, 0]))]));

export class EvalRecorder {
  constructor({ transitionSec = 3, logEverySec = 0.5, maxLogRows = 6000 } = {}) {
    Object.assign(this, { transitionSec, logEverySec, maxLogRows });
    this.trial = null;
  }

  /** @param {{participant:string, light:string, angle:string, device:string, calib:string, mode:string, protocol:string}} meta */
  start(meta, t, startedAt = Date.now()) {
    this.trial = {
      id: `${meta.participant}-${startedAt}`,
      meta: { ...meta },
      startedAt,
      endedAt: null,
      truth: null,
      truthSince: t,
      matrix: emptyMatrix(),
      binary: emptyBinary(),
      perIssue: Object.fromEntries(ISSUE_GROUPS.map((g) => [g, emptyBinary()])),
      excluded: { transition: 0, moving: 0, unclear: 0, absent: 0, notLive: 0 },
      evaluatedSec: 0,
      distances: [],
      log: [],
      lastLog: -Infinity,
      t0: t,
    };
    return this.trial;
  }

  get active() { return !!this.trial && !this.trial.endedAt; }

  setTruth(label, t) {
    if (!this.active || this.trial.truth === label) return;
    this.trial.truth = label;
    this.trial.truthSince = t;
  }

  /** เวลาที่เหลือของช่วงเปลี่ยนท่า (ไม่นับผล) */
  transitionLeft(t) {
    return this.active ? Math.max(0, this.transitionSec - (t - this.trial.truthSince)) : 0;
  }

  /**
   * @param {number} t วินาที @param {number} dt วินาที
   * @param {{reason?:'moving'|'unclear'|'absent'|'notLive', items?:object, values?:object, distanceCm?:number}} f
   * @returns {{counted:boolean, pred?:Set<string>}}
   */
  add(t, dt, { reason = null, items = null, values = null, distanceCm = null } = {}) {
    const tr = this.trial;
    if (!this.active || !tr.truth || !(dt > 0)) return { counted: false };
    const truth = tr.truth;
    let why = reason;
    if (!why && t - tr.truthSince < this.transitionSec) why = 'transition';

    let pred = null;
    if (!why) {
      pred = predictedGroups(items);
      const truthBad = truth !== 'good';
      const predBad = pred.size > 0;
      const b = tr.binary;
      if (truthBad && predBad) b.tp += dt; else if (truthBad) b.fn += dt; else if (predBad) b.fp += dt; else b.tn += dt;
      for (const g of ISSUE_GROUPS) {
        const s = tr.perIssue[g];
        const isT = truth === g;
        const isP = pred.has(g);
        if (isT && isP) s.tp += dt; else if (isT) s.fn += dt; else if (isP) s.fp += dt; else s.tn += dt;
      }
      tr.matrix[truth][primaryPrediction(pred, truth)] += dt;
      tr.evaluatedSec += dt;
      if (Number.isFinite(distanceCm)) tr.distances.push(distanceCm);
    } else {
      tr.excluded[why] += dt;
    }

    if (t - tr.lastLog >= this.logEverySec && tr.log.length < this.maxLogRows) {
      tr.lastLog = t;
      tr.log.push([
        Math.round((t - tr.t0) * 10) / 10, truth, pred ? [...pred].join('|') || 'good' : '', why ?? '',
        r1(values?.neckAngle), r1(values?.headPitch), r1(values?.headForwardCm), r1(values?.trunkAngle), r1(values?.shoulderTilt),
        r1(distanceCm),
      ]);
    }
    return { counted: !why, pred };
  }

  /** จบการทดสอบ → คืนผล (ไม่รวม log ดิบในตัวสรุป) */
  finish(endedAt = Date.now()) {
    if (!this.trial) return null;
    const tr = this.trial;
    tr.endedAt = endedAt;
    const sorted = tr.distances.slice().sort((a, b) => a - b);
    const out = {
      id: tr.id, meta: tr.meta, startedAt: tr.startedAt, endedAt,
      matrix: tr.matrix, binary: tr.binary, perIssue: tr.perIssue, excluded: tr.excluded,
      evaluatedSec: tr.evaluatedSec,
      distanceCm: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
      log: tr.log,
    };
    this.trial = null;
    return out;
  }
}

const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : '');

// ── ตัวชี้วัด ──

const ratio = (a, b) => (b > 0 ? a / b : null);

export function binaryMetrics({ tp, fp, tn, fn }) {
  const sens = ratio(tp, tp + fn);
  const spec = ratio(tn, tn + fp);
  const prec = ratio(tp, tp + fp);
  return {
    total: tp + fp + tn + fn,
    accuracy: ratio(tp + tn, tp + fp + tn + fn),
    sensitivity: sens,
    specificity: spec,
    precision: prec,
    f1: sens != null && prec != null && sens + prec > 0 ? (2 * sens * prec) / (sens + prec) : null,
    balancedAccuracy: sens != null && spec != null ? (sens + spec) / 2 : null,
    tp, fp, tn, fn,
  };
}

const addBinary = (a, b) => ({ tp: a.tp + b.tp, fp: a.fp + b.fp, tn: a.tn + b.tn, fn: a.fn + b.fn });

export function distanceBucket(cm) {
  if (!Number.isFinite(cm)) return 'unknown';
  return cm < 60 ? 'near' : cm <= 100 ? 'mid' : 'far';
}
export const DISTANCE_TEXT = { near: 'ใกล้ (< 60 ซม.)', mid: 'ปกติ (60–100 ซม.)', far: 'ไกล (> 100 ซม.)', unknown: 'ไม่ทราบ' };
export const CALIB_TEXT = { manual: 'ปรับเทียบ 2 ท่า', auto: 'เรียนรู้อัตโนมัติ', default: 'ค่ามาตรฐาน' };

/** รวมผลหลายการทดสอบ */
export function aggregate(trials) {
  let binary = emptyBinary();
  const perIssue = Object.fromEntries(ISSUE_GROUPS.map((g) => [g, emptyBinary()]));
  const matrix = emptyMatrix();
  const excluded = { transition: 0, moving: 0, unclear: 0, absent: 0, notLive: 0 };
  let evaluatedSec = 0;
  const byCondition = {};
  const participants = new Set();

  for (const tr of trials) {
    participants.add(tr.meta.participant);
    binary = addBinary(binary, tr.binary);
    for (const g of ISSUE_GROUPS) perIssue[g] = addBinary(perIssue[g], tr.perIssue[g]);
    for (const r of EVAL_LABELS) for (const c of EVAL_LABELS) matrix[r.id][c.id] += tr.matrix[r.id]?.[c.id] ?? 0;
    for (const k of Object.keys(excluded)) excluded[k] += tr.excluded[k] ?? 0;
    evaluatedSec += tr.evaluatedSec;

    const conds = {
      light: tr.meta.light, angle: tr.meta.angle, device: tr.meta.device,
      calib: tr.meta.calib, distance: distanceBucket(tr.distanceCm),
    };
    for (const [dim, val] of Object.entries(conds)) {
      byCondition[dim] ??= {};
      byCondition[dim][val] = addBinary(byCondition[dim][val] ?? emptyBinary(), tr.binary);
    }
  }

  const totalSec = evaluatedSec + Object.values(excluded).reduce((a, b) => a + b, 0);
  return {
    trials: trials.length,
    participants: participants.size,
    evaluatedSec,
    totalSec,
    coverage: ratio(evaluatedSec, totalSec - excluded.transition),
    excluded,
    overall: binaryMetrics(binary),
    perIssue: Object.fromEntries(ISSUE_GROUPS.map((g) => [g, binaryMetrics(perIssue[g])])),
    matrix,
    classAccuracy: ratio(EVAL_LABELS.reduce((a, l) => a + matrix[l.id][l.id], 0), evaluatedSec),
    byCondition: Object.fromEntries(Object.entries(byCondition).map(([dim, vals]) =>
      [dim, Object.fromEntries(Object.entries(vals).map(([v, b]) => [v, binaryMetrics(b)]))])),
  };
}

// ── CSV ──

const csvCell = (v) => {
  const s = v == null ? '' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCSV = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\n'); // BOM → Excel อ่านภาษาไทยได้

const pct = (v) => (v == null ? '' : Math.round(v * 1000) / 10);

export function summaryCSV(trials) {
  const head = ['trial_id', 'participant', 'started_at', 'device', 'light', 'camera_angle', 'calibration', 'mode', 'protocol',
    'median_distance_cm', 'evaluated_sec', 'excluded_sec', 'accuracy_pct', 'sensitivity_pct', 'specificity_pct', 'precision_pct', 'f1_pct',
    ...ISSUE_GROUPS.flatMap((g) => [`${g}_sensitivity_pct`, `${g}_specificity_pct`])];
  const rows = trials.map((tr) => {
    const m = binaryMetrics(tr.binary);
    const ex = Object.values(tr.excluded).reduce((a, b) => a + b, 0);
    return [tr.id, tr.meta.participant, new Date(tr.startedAt).toISOString(), tr.meta.device, tr.meta.light, tr.meta.angle,
      tr.meta.calib, tr.meta.mode, tr.meta.protocol, tr.distanceCm, tr.evaluatedSec, ex,
      pct(m.accuracy), pct(m.sensitivity), pct(m.specificity), pct(m.precision), pct(m.f1),
      ...ISSUE_GROUPS.flatMap((g) => { const x = binaryMetrics(tr.perIssue[g]); return [pct(x.sensitivity), pct(x.specificity)]; })];
  });
  return toCSV([head, ...rows]);
}

export function confusionCSV(agg) {
  const head = ['truth \\ predicted (seconds)', ...EVAL_LABELS.map((l) => l.id)];
  return toCSV([head, ...EVAL_LABELS.map((r) => [r.id, ...EVAL_LABELS.map((c) => agg.matrix[r.id][c.id])])]);
}

export function logCSV(trials) {
  const head = ['trial_id', 'participant', 'light', 'camera_angle', 'calibration', 't_sec', 'truth', 'predicted', 'excluded_reason',
    'neck_angle_deg', 'head_pitch_deg', 'head_forward_cm', 'trunk_angle_deg', 'shoulder_tilt_deg', 'distance_cm'];
  const rows = [];
  for (const tr of trials) {
    for (const r of tr.log ?? []) rows.push([tr.id, tr.meta.participant, tr.meta.light, tr.meta.angle, tr.meta.calib, ...r]);
  }
  return toCSV([head, ...rows]);
}

// ── เก็บผลในเครื่อง ──

export const EVAL_KEY = 'posture-monitor.eval.v1';

export function loadTrials(storage = globalThis.localStorage) {
  try {
    const arr = JSON.parse(storage?.getItem(EVAL_KEY) ?? '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/** @returns {{ok:boolean, trials:Array}} ok=false เมื่อพื้นที่เต็ม (ผลยังอยู่ในหน่วยความจำ ให้ดาวน์โหลด CSV ไว้) */
export function saveTrial(trial, storage = globalThis.localStorage) {
  const trials = [...loadTrials(storage), trial];
  try {
    storage?.setItem(EVAL_KEY, JSON.stringify(trials));
    return { ok: true, trials };
  } catch {
    // พื้นที่เต็ม → เก็บสรุปไว้ แต่ตัด log ดิบของรอบเก่าออก
    const slim = trials.map((t, i) => (i === trials.length - 1 ? t : { ...t, log: [] }));
    try { storage?.setItem(EVAL_KEY, JSON.stringify(slim)); return { ok: false, trials: slim }; } catch { return { ok: false, trials }; }
  }
}

export function clearTrials(storage = globalThis.localStorage) {
  try { storage?.removeItem(EVAL_KEY); } catch { /* ignore */ }
}
