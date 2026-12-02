// research.js — เครื่องมือวัดสำหรับงานวิจัย (ฟังก์ชัน/คลาสล้วน ทดสอบได้ด้วย Node)
//
// • การตั้งค่าโครงการ: รหัสผู้เข้าร่วม (ไม่ระบุตัวตน), กลุ่มทดลอง/ควบคุม, มุมกล้อง, ตัวชี้วัดหลัก
// • บันทึกรายเซสชัน + รายนาที (ตัวเลขเท่านั้น ไม่เก็บภาพ) และกู้เซสชันที่ถูกปิดกลางคัน
// • ส่งออก CSV ในเครื่อง (ไม่ส่งขึ้นเซิร์ฟเวอร์)
// • บันทึกการตรวจสอบความแม่นยำ + สถิติความสอดคล้อง (Bland–Altman, MAE, RMSE, Pearson r, ICC)

export const APP_VERSION = '1.3.0';
export const RESEARCH_KEY = 'posture-monitor.research.v1';
export const CURRENT_KEY = 'posture-monitor.research-current.v1';

export const GROUPS = { intervention: 'กลุ่มทดลอง (เปิดแจ้งเตือน)', control: 'กลุ่มควบคุม (วัดอย่างเดียว)' };
export const VIEWS = { front: 'กล้องด้านหน้า', side: 'กล้องด้านข้าง (แนะนำสำหรับ CVA)' };
/** ตัวชี้วัดหลักของงานวิจัย: คอยื่น (มุมหู–ไหล่ / ระยะศีรษะยื่น) และไหล่เอียง */
export const PRIMARY_KEYS = ['neck', 'forward', 'tilt'];

const PID_RE = /^[A-Z]{1,3}\d{2,4}$/;

/** รหัสผู้เข้าร่วมต้องเป็นตัวอักษรอังกฤษ 1–3 ตัว + ตัวเลข 2–4 หลัก (เช่น P001) — กันการใส่ชื่อจริง */
export function normalizeParticipantId(v) {
  const s = String(v ?? '').trim().toUpperCase();
  return PID_RE.test(s) ? s : null;
}

export function defaultResearch() {
  return { enabled: false, participantId: '', group: 'intervention', view: 'front', primaryOnly: true, locked: false };
}

export function sanitizeResearch(input = {}) {
  const d = defaultResearch();
  const s = { ...d, ...(input && typeof input === 'object' ? input : {}) };
  return {
    enabled: !!s.enabled,
    participantId: normalizeParticipantId(s.participantId) ?? '',
    group: s.group in GROUPS ? s.group : d.group,
    view: s.view in VIEWS ? s.view : d.view,
    primaryOnly: s.primaryOnly !== false,
    locked: !!s.locked,
  };
}

/**
 * อ่านค่าจากลิงก์ที่ผู้วิจัยส่งให้ เช่น ?pid=P001&group=control&view=side&lock=1
 * @returns {object|null} ค่าที่จะเขียนทับ (null = ไม่มีพารามิเตอร์วิจัย)
 */
export function researchFromURL(search) {
  const q = new URLSearchParams(search);
  const out = {};
  const pid = normalizeParticipantId(q.get('pid'));
  if (pid) out.participantId = pid;
  const g = (q.get('group') ?? '').toLowerCase();
  if (['intervention', 'exp', 'experiment', 'treatment', 'tx'].includes(g)) out.group = 'intervention';
  if (['control', 'ctrl', 'ctl'].includes(g)) out.group = 'control';
  const v = (q.get('view') ?? '').toLowerCase();
  if (v in VIEWS) out.view = v;
  if (q.get('lock') === '1') out.locked = true;
  if (!Object.keys(out).length && q.get('research') !== '1') return null;
  out.enabled = true;
  return out;
}

/** ลิงก์สำหรับผู้เข้าร่วม */
export function participantLink(base, c) {
  const u = new URL(base);
  u.search = '';
  u.hash = '';
  u.searchParams.set('pid', c.participantId);
  u.searchParams.set('group', c.group);
  u.searchParams.set('view', c.view);
  u.searchParams.set('lock', '1');
  return u.toString();
}

export const isControl = (c) => !!c?.enabled && c.group === 'control';
/** กลุ่มควบคุม: ปิดการแจ้งเตือนทั้งหมด */
export const alertsAllowed = (c) => !isControl(c);
/** กลุ่มควบคุม: ไม่แสดงค่าท่าทางแบบเรียลไทม์ (การเห็นตัวเลขก็เป็น feedback ที่ทำให้กลุ่มควบคุมปนเปื้อน) */
export const liveFeedbackAllowed = (c) => !isControl(c);

/** โหมดวิจัย: ปิดตัวชี้วัดที่ไม่ใช่ตัวหลัก + มุมกล้องด้านข้างวัดไหล่เอียง/ระยะยื่นไม่ได้ */
export function applyResearchItems(items, c, view) {
  if (!c?.enabled) return items;
  for (const [k, it] of Object.entries(items)) {
    const off = (c.primaryOnly && !PRIMARY_KEYS.includes(k)) || (view === 'side' && (k === 'tilt' || k === 'forward'));
    if (off) items[k] = { ...it, available: false, disabled: true };
  }
  return items;
}

// ─────────────────────────────────────────────────────────────
// บันทึกรายเซสชัน
// ─────────────────────────────────────────────────────────────

const BIN = 0.5;          // ความละเอียดฮิสโตแกรมมุม (องศา)
const NBINS = 360;        // 0–180°

/** เปอร์เซ็นไทล์จากฮิสโตแกรมแบบถ่วงเวลา */
export function histPercentile(hist, total, p) {
  if (!(total > 0)) return null;
  const target = total * p;
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i];
    if (acc >= target) return (i + 0.5) * BIN;
  }
  return (hist.length - 0.5) * BIN;
}

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const mins = (s) => r2(s / 60);

export class ResearchSessionLog {
  /** @param {object} meta participantId, group, view, sessionNo, profileSource, mode, device, baselineCva */
  constructor(meta, startedAt = Date.now()) {
    this.meta = { ...meta };
    this.startedAt = startedAt;
    this.total = 0;
    this.time = { absent: 0, unclear: 0, paused: 0, notLive: 0, evaluated: 0 };
    this.cva = { w: 0, mean: 0, m2: 0, min: Infinity, max: -Infinity, hist: new Array(NBINS).fill(0) };
    this.tilt = { w: 0, sumAbs: 0, sumSigned: 0, maxAbs: 0 };
    this.good = 0;
    this.poor = 0;
    this.curPoor = 0;
    this.longestPoor = 0;
    this.alerts = { delivered: 0, control: 0, quiet: 0, rate: 0 };
    this.breaks = { delivered: 0, suppressed: 0 };
    this.minutes = [];
  }

  /**
   * @param {number} dt วินาที
   * @param {{kind:'absent'|'unclear'|'paused'|'notLive'|'evaluated', cva?:number, tilt?:number, primaryStatus?:'good'|'poor'|null}} f
   */
  add(dt, { kind, cva = null, tilt = null, primaryStatus = null }) {
    if (!(dt > 0)) return;
    const minute = Math.floor(this.total / 60);
    this.total += dt;
    this.time[kind] = (this.time[kind] ?? 0) + dt;
    const b = (this.minutes[minute] ??= { measured: 0, good: 0, poor: 0, cvaW: 0, cvaSum: 0, tiltW: 0, tiltAbs: 0 });
    if (kind !== 'evaluated') return;
    b.measured += dt;

    if (Number.isFinite(cva)) {
      // ค่าเฉลี่ยและความแปรปรวนแบบถ่วงน้ำหนักด้วยเวลา (West, 1979)
      const c = this.cva;
      c.w += dt;
      const delta = cva - c.mean;
      c.mean += (dt / c.w) * delta;
      c.m2 += dt * delta * (cva - c.mean);
      c.min = Math.min(c.min, cva);
      c.max = Math.max(c.max, cva);
      c.hist[Math.min(NBINS - 1, Math.max(0, Math.floor(cva / BIN)))] += dt;
      b.cvaW += dt;
      b.cvaSum += cva * dt;
    }
    if (Number.isFinite(tilt)) {
      const t = this.tilt;
      t.w += dt;
      t.sumAbs += Math.abs(tilt) * dt;
      t.sumSigned += tilt * dt;
      t.maxAbs = Math.max(t.maxAbs, Math.abs(tilt));
      b.tiltW += dt;
      b.tiltAbs += Math.abs(tilt) * dt;
    }
    if (primaryStatus === 'good') {
      this.good += dt;
      b.good += dt;
      this.curPoor = 0;
    } else if (primaryStatus === 'poor') {
      this.poor += dt;
      b.poor += dt;
      this.curPoor += dt;
      this.longestPoor = Math.max(this.longestPoor, this.curPoor);
    }
  }

  /** @param {'delivered'|'control'|'quiet'|'rate'} kind */
  noteAlert(kind) { this.alerts[kind] = (this.alerts[kind] ?? 0) + 1; }
  noteBreak(delivered) { this.breaks[delivered ? 'delivered' : 'suppressed']++; }

  /** ระเบียนสำหรับ CSV (ชื่อคอลัมน์แบบ snake_case ตรงกับพจนานุกรมข้อมูลใน docs/RESEARCH.md) */
  record({ endedAt = Date.now(), endReason = 'ended' } = {}) {
    const c = this.cva;
    const t = this.tilt;
    const judged = this.good + this.poor;
    return {
      participant_id: this.meta.participantId,
      group: this.meta.group,
      view: this.meta.view,
      session_no: this.meta.sessionNo,
      app_version: APP_VERSION,
      profile_source: this.meta.profileSource,
      mode: this.meta.mode,
      device: this.meta.device,
      started_at: new Date(this.startedAt).toISOString(),
      ended_at: new Date(endedAt).toISOString(),
      end_reason: endReason,
      duration_min: mins(this.total),
      measured_min: mins(this.time.evaluated),
      absent_min: mins(this.time.absent),
      unclear_min: mins(this.time.unclear),
      paused_min: mins(this.time.paused),
      notlive_min: mins(this.time.notLive),
      cva_source: this.meta.view === 'side' ? 'side2d' : 'front3d',
      cva_mean: c.w ? r2(c.mean) : null,
      cva_sd: c.w ? r2(Math.sqrt(c.m2 / c.w)) : null,
      cva_min: c.w ? r2(c.min) : null,
      cva_p10: r2(histPercentile(c.hist, c.w, 0.1)),
      cva_median: r2(histPercentile(c.hist, c.w, 0.5)),
      cva_p90: r2(histPercentile(c.hist, c.w, 0.9)),
      cva_baseline: r2(this.meta.baselineCva),
      tilt_mean_abs: t.w ? r2(t.sumAbs / t.w) : null,
      tilt_mean_signed: t.w ? r2(t.sumSigned / t.w) : null,
      tilt_max_abs: t.w ? r2(t.maxAbs) : null,
      good_pct: judged ? r2((this.good / judged) * 100) : null,
      poor_pct: judged ? r2((this.poor / judged) * 100) : null,
      longest_poor_min: mins(this.longestPoor),
      alerts_delivered: this.alerts.delivered,
      alerts_suppressed_control: this.alerts.control,
      alerts_suppressed_quiet: this.alerts.quiet,
      alerts_suppressed_rate: this.alerts.rate,
      breaks_delivered: this.breaks.delivered,
      breaks_suppressed: this.breaks.suppressed,
      minutes: this.minutes.map((m, i) => ({
        minute: i + 1,
        measured_s: r2(m?.measured ?? 0),
        good_s: r2(m?.good ?? 0),
        poor_s: r2(m?.poor ?? 0),
        cva_mean: m?.cvaW ? r2(m.cvaSum / m.cvaW) : null,
        tilt_mean_abs: m?.tiltW ? r2(m.tiltAbs / m.tiltW) : null,
      })),
    };
  }
}

// ─────────────────────────────────────────────────────────────
// เก็บข้อมูลในเครื่อง
// ─────────────────────────────────────────────────────────────

export function loadStore(storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(RESEARCH_KEY) ?? 'null');
    return {
      config: sanitizeResearch(s?.config),
      sessions: Array.isArray(s?.sessions) ? s.sessions : [],
      validation: Array.isArray(s?.validation) ? s.validation : [],
    };
  } catch {
    return { config: defaultResearch(), sessions: [], validation: [] };
  }
}

export function saveStore(store, storage = globalThis.localStorage) {
  try { storage?.setItem(RESEARCH_KEY, JSON.stringify(store)); return true; } catch { return false; }
}

/** บันทึกเซสชันที่กำลังดำเนินอยู่ (ทุก ~1 นาที) — กันข้อมูลหายถ้าผู้ใช้ปิดแท็บโดยไม่กด "จบเซสชัน" */
export function saveCurrent(record, storage = globalThis.localStorage) {
  try { storage?.setItem(CURRENT_KEY, JSON.stringify(record)); return true; } catch { return false; }
}

export function clearCurrent(storage = globalThis.localStorage) {
  try { storage?.removeItem(CURRENT_KEY); } catch { /* ignore */ }
}

/** เปิดแอปครั้งใหม่: ย้ายเซสชันที่ค้าง (ถูกปิดกลางคัน) เข้าไปในรายการ */
export function recoverInterrupted(store, storage = globalThis.localStorage) {
  let rec = null;
  try { rec = JSON.parse(storage?.getItem(CURRENT_KEY) ?? 'null'); } catch { rec = null; }
  clearCurrent(storage);
  if (!rec?.participant_id) return { store, recovered: null };
  const exists = store.sessions.some((s) => s.participant_id === rec.participant_id && s.started_at === rec.started_at);
  if (exists) return { store, recovered: null };
  const fixed = { ...rec, end_reason: 'interrupted' };
  return { store: { ...store, sessions: [...store.sessions, fixed] }, recovered: fixed };
}

export function nextSessionNo(store, participantId) {
  return store.sessions.filter((s) => s.participant_id === participantId).reduce((a, s) => Math.max(a, s.session_no ?? 0), 0) + 1;
}

// ─────────────────────────────────────────────────────────────
// ตรวจสอบความแม่นยำ
// ─────────────────────────────────────────────────────────────

/**
 * @param {{config:object, m:object, cva1s:number|null, frame:{width:number,height:number}, n:number, takenAt?:number}} p
 */
export function makeValidationRecord({ config, m, cva1s, frame, n, takenAt = Date.now() }) {
  const pt = (p) => (p ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } : null);
  return {
    id: `${config.participantId || 'NA'}-V${String(n).padStart(2, '0')}`,
    participant_id: config.participantId || '',
    capture_no: n,
    taken_at: new Date(takenAt).toISOString(),
    view: m.view,
    side: m.side ?? '',
    app_cva_instant: r2(m.cvaDeg),
    app_cva_1s: r2(cva1s),
    app_tilt: r2(m.shoulderTilt),
    ear_px: pt(m.earPx),
    shoulder_px: pt(m.shoulderPx),
    frame_w: frame.width,
    frame_h: frame.height,
    manual_ear_shoulder: null,   // วัดเองจากภาพ: มุม tragus–acromion (นิยามเดียวกับแอป)
    manual_cva: null,            // วัดเองจากภาพ: CVA ตามนิยามคลินิก (tragus–C7)
    note: '',
  };
}

/** ICC แบบ Shrout & Fleiss (1979) จากตาราง n วัตถุ × k ผู้วัด */
export function icc(table) {
  const n = table.length;
  const k = table[0]?.length ?? 0;
  if (n < 3 || k < 2) return { icc21: null, icc31: null };
  const all = table.flat();
  const G = all.reduce((a, b) => a + b, 0) / all.length;
  const rowM = table.map((r) => r.reduce((a, b) => a + b, 0) / k);
  const colM = Array.from({ length: k }, (_, j) => table.reduce((a, r) => a + r[j], 0) / n);
  const SST = all.reduce((a, x) => a + (x - G) ** 2, 0);
  const SSR = k * rowM.reduce((a, m) => a + (m - G) ** 2, 0);
  const SSC = n * colM.reduce((a, m) => a + (m - G) ** 2, 0);
  const SSE = SST - SSR - SSC;
  const MSR = SSR / (n - 1);
  const MSC = SSC / (k - 1);
  const MSE = SSE / ((n - 1) * (k - 1));
  return {
    icc21: (MSR - MSE) / (MSR + (k - 1) * MSE + (k * (MSC - MSE)) / n),   // two-way random, absolute agreement
    icc31: (MSR - MSE) / (MSR + (k - 1) * MSE),                           // two-way mixed, consistency
  };
}

/**
 * สถิติความสอดคล้องระหว่างแอปกับการวัดอ้างอิง
 * @param {Array<[number, number]>} pairs [ค่าจากแอป, ค่าอ้างอิง]
 */
export function agreement(pairs) {
  const ok = pairs.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const n = ok.length;
  if (n < 2) return { n };
  const d = ok.map(([a, b]) => a - b);
  const mean = (arr) => arr.reduce((x, y) => x + y, 0) / arr.length;
  const bias = mean(d);
  const sdDiff = Math.sqrt(d.reduce((a, x) => a + (x - bias) ** 2, 0) / (n - 1));
  const xs = ok.map((p) => p[0]);
  const ys = ok.map((p) => p[1]);
  const mx = mean(xs);
  const my = mean(ys);
  const sxy = ok.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0);
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const syy = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  const { icc21, icc31 } = icc(ok.map(([a, b]) => [a, b]));
  return {
    n,
    meanApp: mx,
    meanRef: my,
    bias,
    sdDiff,
    loaLow: bias - 1.96 * sdDiff,
    loaHigh: bias + 1.96 * sdDiff,
    mae: mean(d.map(Math.abs)),
    rmse: Math.sqrt(mean(d.map((x) => x * x))),
    r: sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null,
    icc21,
    icc31,
  };
}

// ─────────────────────────────────────────────────────────────
// CSV
// ─────────────────────────────────────────────────────────────

const cell = (v) => {
  const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\n');

export function sessionsCSV(sessions) {
  if (!sessions.length) return csv([['participant_id']]);
  const cols = Object.keys(sessions[0]).filter((k) => k !== 'minutes');
  return csv([cols, ...sessions.map((s) => cols.map((c) => s[c]))]);
}

export function minutesCSV(sessions) {
  const head = ['participant_id', 'group', 'view', 'session_no', 'started_at', 'minute', 'measured_s', 'good_s', 'poor_s', 'cva_mean', 'tilt_mean_abs'];
  const rows = [];
  for (const s of sessions) {
    for (const m of s.minutes ?? []) {
      rows.push([s.participant_id, s.group, s.view, s.session_no, s.started_at, m.minute, m.measured_s, m.good_s, m.poor_s, m.cva_mean, m.tilt_mean_abs]);
    }
  }
  return csv([head, ...rows]);
}

export function validationCSV(records) {
  const head = ['id', 'participant_id', 'capture_no', 'taken_at', 'view', 'side', 'app_cva_instant', 'app_cva_1s', 'app_tilt',
    'ear_x_px', 'ear_y_px', 'shoulder_x_px', 'shoulder_y_px', 'frame_w', 'frame_h', 'manual_ear_shoulder', 'manual_cva', 'note'];
  return csv([head, ...records.map((r) => [
    r.id, r.participant_id, r.capture_no, r.taken_at, r.view, r.side, r.app_cva_instant, r.app_cva_1s, r.app_tilt,
    r.ear_px?.x, r.ear_px?.y, r.shoulder_px?.x, r.shoulder_px?.y, r.frame_w, r.frame_h, r.manual_ear_shoulder, r.manual_cva, r.note,
  ])]);
}

/** ชื่อไฟล์ที่ไม่มีข้อมูลระบุตัวตน */
export function exportName(kind, participantId, date = new Date()) {
  const d = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `posture_${kind}_${participantId || 'ALL'}_${d}.csv`;
}
