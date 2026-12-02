// ui.js — อัปเดต DOM (แยกจากตรรกะ)
import { METRIC_SPECS, FACE } from './config.js';
import { MODES, DISABLEABLE_METRICS } from './modes.js';
import { ISSUE_LABELS } from './report.js';

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = { good: 'ดี', warn: 'ระวัง', bad: 'ไม่ดี', na: '–' };

const METRICS = [
  { key: 'neck', title: 'มุมคอ (คอยื่น)', hint: 'เส้นหู→ไหล่ เทียบแนวดิ่ง' },
  { key: 'pitch', title: 'ก้มศีรษะ', hint: 'มุมศีรษะจริงจากใบหน้า' },
  { key: 'forward', title: 'ศีรษะยื่นไปหน้า', hint: 'ภาระน้ำหนักบนคอโดยประมาณ' },
  { key: 'trunk', title: 'หลังค่อม', hint: 'ลำตัวเอนไปหน้า / ไหล่ห่อ' },
  { key: 'tilt', title: 'ไหล่เอียง', hint: 'ความต่างระดับไหล่ซ้าย–ขวา' },
  { key: 'chin', title: 'ท่าเท้าคาง', hint: 'มืออยู่ใกล้คางเกินเกณฑ์' },
];

const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');

/** ข้อความเกณฑ์แบบค่าจริง เช่น "20°" */
export function thresholdText(spec, which) {
  const unit = METRIC_SPECS[Object.keys(METRIC_SPECS).find((k) => METRIC_SPECS[k].valueKey === spec.valueKey)]?.unit ?? '';
  if (!Number.isFinite(spec.base)) return '–';
  const d = spec[which];
  if (spec.mode === 'up') return `${fmt(spec.base + d, spec.valueKey === 'headForwardCm' ? 1 : 0)}${unit}`;
  if (spec.mode === 'abs') return `±${fmt(d, 1)}${unit}`;
  if (spec.mode === 'downPct') return `−${fmt(d, 0)}%`;
  return '–';
}

function baseText(spec) {
  if (!Number.isFinite(spec.base)) return '–';
  if (spec.valueKey === 'shoulderFaceRatio') return `${fmt(spec.base, 2)}×`;
  if (spec.valueKey === 'headForwardCm') return `${fmt(spec.base, 1)} ซม.`;
  return `${fmt(spec.base, spec.valueKey === 'shoulderTilt' ? 1 : 0)}°`;
}

export class UI {
  constructor() {
    this.el = {
      stage: $('stage'),
      startScreen: $('start-screen'),
      startStatus: $('start-status'),
      btnStart: $('btn-start'),
      btnEnd: $('btn-end'),
      btnSettings: $('btn-settings'),
      selMode: $('sel-mode'),
      chkPrivacy: $('chk-privacy'),
      btnPrivacyMore: $('btn-privacy-more'),
      btnPrivacyFooter: $('btn-privacy-footer'),
      pillPeople: $('pill-people'),
      pillSeated: $('pill-seated'),
      badgeOffline: $('badge-offline'),
      settingsDialog: $('settings-dialog'),
      reportDialog: $('report-dialog'),
      privacyDialog: $('privacy-dialog'),
      reportBody: $('report-body'),
      btnReportPrint: $('btn-report-print'),
      btnReportNew: $('btn-report-new'),
      btnReportClose: $('btn-report-close'),
      btnReportX: $('btn-report-x'),
      btnClearData: $('btn-clear-data'),
      btnClearCache: $('btn-clear-cache'),
      offlineStatus: $('offline-status'),
      set: {
        modeOptions: $('mode-options'),
        a11y: $('a11y-options'),
        a11yMetrics: $('a11y-metrics'),
        sound: $('set-sound'),
        maxAlerts: $('set-max-alerts'),
        quiet: $('set-quiet'),
        quietStart: $('set-quiet-start'),
        quietEnd: $('set-quiet-end'),
        brk: $('set-break'),
        breakMin: $('set-break-min'),
        adaptive: $('set-adaptive'),
        wakeLock: $('set-wakelock'),
      },
      btnCalibrate: $('btn-calibrate'),
      btnCameraMoved: $('btn-camera-moved'),
      btnFalseAlarm: $('btn-false-alarm'),
      selCamera: $('sel-camera'),
      chkMirror: $('chk-mirror'),
      chkSound: $('chk-sound'),
      pillConf: $('pill-confidence'),
      pillMotion: $('pill-motion'),
      pillDistance: $('pill-distance'),
      pillLearning: $('pill-learning'),
      scoreValue: $('score-value'),
      scoreFill: $('score-fill'),
      fatigueText: $('fatigue-text'),
      scoreNow: $('score-now'),
      badgeModel: $('badge-model'),
      badgeFace: $('badge-face'),
      badgeFps: $('badge-fps'),
      summaryState: $('summary-state'),
      summaryText: $('summary-text'),
      summary: $('summary'),
      cards: $('metric-cards'),
      profileStatus: $('profile-status'),
      toast: $('toast'),
      calib: {
        card: $('calib-card'),
        steps: $('calib-steps'),
        title: $('calib-title'),
        desc: $('calib-desc'),
        progress: $('calib-progress'),
        fill: $('calib-fill'),
        progressText: $('calib-progress-text'),
        table: $('calib-table'),
        primary: $('calib-primary'),
        secondary: $('calib-secondary'),
        cancel: $('calib-cancel'),
      },
    };
    this.cards = {};
    this.buildCards();
  }

  buildCards() {
    const frag = document.createDocumentFragment();
    for (const def of METRICS) {
      const card = document.createElement('article');
      card.className = 'metric';
      card.dataset.status = 'na';
      card.innerHTML = `
        <div class="metric-head">
          <span class="metric-title">${def.title}</span>
          <span class="metric-badge">–</span>
        </div>
        <div class="metric-value">–</div>
        <div class="metric-sub">${def.hint}</div>`;
      frag.appendChild(card);
      this.cards[def.key] = {
        root: card,
        badge: card.querySelector('.metric-badge'),
        value: card.querySelector('.metric-value'),
        sub: card.querySelector('.metric-sub'),
        hint: def.hint,
      };
    }
    this.el.cards.appendChild(frag);
  }

  // ── เวที/กล้อง ──
  setStageAspect(w, h) {
    this.el.stage.style.setProperty('--ar', `${w} / ${h}`);
    this.el.stage.style.setProperty('--ar-num', String(w / h));
  }

  setMirror(on) { this.el.stage.classList.toggle('mirrored', on); }

  showStart(show, { status = '', isError = false, buttonText } = {}) {
    this.el.startScreen.classList.toggle('hidden', !show);
    this.el.startStatus.textContent = status;
    this.el.startStatus.classList.toggle('error', isError);
    if (buttonText) this.el.btnStart.textContent = buttonText;
  }

  setStartStatus(text) {
    this.el.startStatus.textContent = text;
    this.el.startStatus.classList.remove('error');
  }

  setBusy(busy) { this.el.btnStart.disabled = busy || !this.el.chkPrivacy.checked; }

  setRunning(running) {
    for (const b of [this.el.btnEnd, this.el.btnCalibrate, this.el.btnCameraMoved, this.el.btnFalseAlarm, this.el.selCamera]) {
      b.disabled = !running;
    }
  }

  setModelBadge(variant, delegate) { this.el.badgeModel.textContent = `โมเดล ${variant} · ${delegate}`; }

  setFaceBadge(text) { this.el.badgeFace.textContent = text; }

  setFps(fps, target) {
    this.el.badgeFps.textContent = target ? `${fps.toFixed(0)}/${target} FPS` : `${fps.toFixed(0)} FPS`;
    this.el.badgeFps.title = target ? `ประมวลผลจริง ${fps.toFixed(0)} เฟรม/วินาที · เป้าหมาย ${target}` : '';
  }

  populateCameras(cams, currentId) {
    const sel = this.el.selCamera;
    sel.innerHTML = '';
    cams.forEach((c, i) => {
      const o = document.createElement('option');
      o.value = c.deviceId;
      o.textContent = c.label || `กล้อง ${i + 1}`;
      if (c.deviceId === currentId) o.selected = true;
      sel.appendChild(o);
    });
    sel.parentElement.classList.toggle('hidden', cams.length < 2);
  }

  // ── HUD ──
  setConfidence(level, confidence) {
    const pill = this.el.pillConf;
    pill.className = `pill pill-${level}`;
    const pct = Math.round((confidence ?? 0) * 100);
    pill.textContent = {
      good: `ข้อมูลชัดเจน ${pct}%`,
      fair: `ข้อมูลพอใช้ ${pct}%`,
      poor: 'มองไม่ชัด',
      none: 'ไม่พบผู้ใช้ในภาพ',
      notlive: 'ตรวจไม่พบการเคลื่อนไหวจริง',
      idle: 'ยังไม่เริ่ม',
    }[level];
  }

  setMoving(text) {
    this.el.pillMotion.classList.toggle('hidden', !text);
    if (text) this.el.pillMotion.textContent = text;
  }

  setDistance(cm, shoulderCm) {
    const show = Number.isFinite(cm);
    this.el.pillDistance.classList.toggle('hidden', !show);
    if (show) {
      this.el.pillDistance.textContent = `ระยะ ~${Math.round(cm)} ซม.${Number.isFinite(shoulderCm) ? ` · ไหล่ ~${Math.round(shoulderCm)} ซม.` : ''}`;
    }
  }

  setLearning(progress) {
    const show = progress != null;
    this.el.pillLearning.classList.toggle('hidden', !show);
    if (show) this.el.pillLearning.textContent = `กำลังเรียนรู้ท่าปกติ ${Math.round(progress * 100)}%`;
  }

  /** หลอดพลัง = 100 − ภาระสะสม */
  setFatigue(f) {
    if (!f) {
      this.el.scoreValue.textContent = '–';
      this.el.scoreFill.style.width = '0%';
      this.el.scoreFill.dataset.level = 'na';
      this.el.fatigueText.textContent = '';
      return;
    }
    const h = Math.round(f.health);
    this.el.scoreValue.textContent = String(h);
    this.el.scoreFill.style.width = `${h}%`;
    this.el.scoreFill.dataset.level = f.alarmed || h < 35 ? 'bad' : h < 70 ? 'warn' : 'good';
    this.el.fatigueText.textContent = `ภาระสะสม ${Math.round(f.load)}%`;
  }

  setScoreNow(score) {
    this.el.scoreNow.textContent = score == null ? '–' : String(Math.round(score));
  }

  setSummary(state, text) {
    const titles = {
      good: 'ท่านั่งดี',
      warn: 'เริ่มเสียท่า',
      bad: 'ท่านั่งไม่เหมาะสม',
      grace: 'อนุโลมชั่วคราว',
      poor: 'มองไม่ชัด',
      none: 'ไม่พบผู้ใช้',
      paused: 'หยุดนับชั่วคราว',
      camera: 'ปรับฐานอ้างอิงใหม่',
      calibrating: 'กำลังปรับเทียบ',
      notlive: 'ตรวจไม่พบการเคลื่อนไหวจริง',
      break: 'ถึงเวลาพัก',
      recording: 'กำลังบันทึกข้อมูล',
      idle: 'พร้อมเริ่ม',
    };
    this.el.summary.dataset.state = state;
    this.el.summaryState.textContent = titles[state] ?? state;
    this.el.summaryText.textContent = text;
  }

  flashAlert() {
    this.el.summary.classList.remove('flash');
    void this.el.summary.offsetWidth;
    this.el.summary.classList.add('flash');
  }

  toast(text, ms = 3500) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
  }

  setProfileStatus(profile) {
    const when = profile.updatedAt ? new Date(profile.updatedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const relaxed = Object.values(profile.relaxCount ?? {}).reduce((a, b) => a + b, 0);
    const text = {
      default: 'เกณฑ์: ค่ามาตรฐาน (ยังไม่ได้ปรับเทียบ)',
      auto: `เกณฑ์: เรียนรู้ท่าปกติอัตโนมัติ · ${when}`,
      manual: `เกณฑ์: ปรับเทียบ 2 ท่าเฉพาะตัวคุณ · ${when}`,
    }[profile.source] ?? '';
    this.el.profileStatus.textContent = relaxed ? `${text} · ผ่อนเกณฑ์แล้ว ${relaxed} ครั้ง` : text;
  }

  // ── การ์ดตัวชี้วัด ──
  updateMetrics(items, m, { paused = false } = {}) {
    const set = (key, status, value, sub) => {
      const c = this.cards[key];
      c.root.dataset.status = status;
      c.root.dataset.paused = String(paused);
      c.badge.textContent = STATUS_TEXT[status];
      c.value.textContent = value;
      c.sub.textContent = sub ?? c.hint;
    };

    if (!items) {
      for (const k of Object.keys(this.cards)) set(k, 'na', '–');
      return;
    }
    const off = (k) => items[k]?.disabled;

    // คอ
    const n = items.neck;
    if (off('neck')) set('neck', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else set('neck', n.status, Number.isFinite(n.value) ? `${fmt(n.value)}°` : '–',
      n.available ? `ท่าปกติของคุณ ≈ ${fmt(n.base)}° · เตือนที่ ${fmt(n.base + n.warn)}°` : undefined);

    // ก้มศีรษะ (Face)
    const p = items.pitch;
    if (off('pitch')) set('pitch', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else if (!m.face) set('pitch', 'na', '–', 'ไม่พบใบหน้า — ใช้มุมคอแทน');
    else if (!p.available) set('pitch', 'na', '–', 'กำลังเรียนรู้มุมศีรษะปกติ…');
    else {
      const glancing = p.status === 'good' && p.gazeDown >= FACE.gazeDownThreshold;
      set('pitch', p.status, p.dev >= 0 ? `${fmt(p.dev)}°` : `เงย ${fmt(-p.dev)}°`,
        glancing ? 'แค่เหลือบตามองลง — ไม่นับเป็นคอก้ม' : `เทียบท่าปกติ · เตือนเมื่อก้มเกิน ${fmt(p.warn)}°`);
    }

    // ศีรษะยื่น
    const f = items.forward;
    if (off('forward')) set('forward', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else set('forward', f.status, f.available ? `${fmt(Math.max(0, f.dev), 1)} ซม.` : '–',
      Number.isFinite(f.load) ? `ภาระคอ ≈ ${fmt(f.load, 1)} กก. (ค่าประมาณจากแบบจำลอง ไม่ใช่ค่าที่วัดจริง)` : undefined);

    // หลังค่อม
    const t = items.trunk;
    if (off('trunk')) set('trunk', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else if (t.available && t.source === 'slump') {
      set('trunk', t.status, `${fmt(Math.max(0, t.dev))}%`, 'ไหล่ห่อ/ทรุดตัวจากท่าปกติ (ไม่เห็นสะโพก)');
    } else if (t.available) {
      set('trunk', t.status, `${fmt(t.value)}°`, `ลำตัวเอนไปหน้า · ปกติ ≈ ${fmt(t.base)}°`);
    } else {
      set('trunk', 'na', '–', m.face ? 'ไม่เห็นสะโพก — รอเรียนรู้สัดส่วนไหล่/หน้า' : 'ไม่เห็นสะโพกในภาพ');
    }

    // ไหล่เอียง
    const tl = items.tilt;
    const side = Number.isFinite(tl.value) && Number.isFinite(tl.base) ? tl.value - tl.base : null;
    if (off('tilt')) set('tilt', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else set('tilt', tl.status, tl.available ? `${fmt(tl.dev, 1)}°` : '–',
      side == null ? undefined
        : Math.abs(side) < 1.5 ? 'ระดับไหล่สมดุล'
          : side > 0 ? 'ไหล่ซ้ายต่ำกว่าปกติ' : 'ไหล่ขวาต่ำกว่าปกติ');

    // เท้าคาง
    const c = items.chin;
    if (off('chin')) set('chin', 'na', 'ปิด', 'ปิดการตรวจในโหมด Accessibility');
    else set('chin', c.status, c.status === 'na' ? '–' : c.status === 'bad' ? 'ตรวจพบ' : 'ไม่พบ',
      c.status === 'na' ? 'มองไม่เห็นปาก/มือชัดเจน' : undefined);
  }

  // ── การ์ดปรับเทียบ ──
  /**
   * @param {null | {step:1|2|3, title:string, desc:string, progress?:{value:number,text:string},
   *   rows?:Array, primary?:string, secondary?:string, cancel?:string}} view
   */
  renderCalib(view) {
    const c = this.el.calib;
    c.card.classList.toggle('hidden', !view);
    this.el.cards.classList.toggle('hidden', !!view && view.step === 3);
    if (!view) return;

    c.steps.querySelectorAll('span').forEach((s) => {
      const n = Number(s.dataset.step);
      s.classList.toggle('active', n === view.step);
      s.classList.toggle('done', n < view.step);
    });
    c.title.textContent = view.title;
    c.desc.textContent = view.desc ?? '';

    c.progress.classList.toggle('hidden', !view.progress);
    if (view.progress) {
      c.fill.style.width = `${Math.round(view.progress.value * 100)}%`;
      c.progressText.textContent = view.progress.text;
    }

    c.table.classList.toggle('hidden', !view.rows);
    if (view.rows) {
      const tb = c.table.querySelector('tbody');
      tb.innerHTML = '';
      for (const r of view.rows) {
        const tr = document.createElement('tr');
        if (r.personal) tr.className = 'personal';
        const cells = [r.label, baseText(r.spec), thresholdText(r.spec, 'warn'), thresholdText(r.spec, 'bad')];
        cells.forEach((txt, i) => {
          const td = document.createElement('td');
          td.textContent = txt;
          if (i > 0 && !r.personal) td.classList.add('muted');
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      }
    }

    const btn = (b, text) => { b.classList.toggle('hidden', !text); if (text) b.textContent = text; };
    btn(c.primary, view.primary);
    btn(c.secondary, view.secondary);
    btn(c.cancel, view.cancel ?? 'ยกเลิก');
  }

  // ── โหมด / คน / เวลานั่ง / ออฟไลน์ ──
  populateModes(current) {
    const sel = this.el.selMode;
    sel.innerHTML = '';
    for (const m of Object.values(MODES)) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.id === 'accessibility' ? 'Accessibility' : m.label;
      o.selected = m.id === current;
      sel.appendChild(o);
    }
  }

  setPeople(count, locked) {
    const show = count > 1;
    this.el.pillPeople.classList.toggle('hidden', !show);
    if (show) this.el.pillPeople.textContent = locked ? `พบ ${count} คน · ล็อกคนเดิม` : `พบ ${count} คน · รอคนเดิมกลับมา`;
  }

  setSeated(sec, enabled) {
    const show = enabled && sec >= 60;
    this.el.pillSeated.classList.toggle('hidden', !show);
    if (show) this.el.pillSeated.textContent = `นั่งต่อเนื่อง ${Math.floor(sec / 60)} นาที`;
  }

  setOffline({ ready, files, supported }) {
    this.el.badgeOffline.classList.toggle('hidden', !ready);
    this.el.offlineStatus.textContent = !supported
      ? 'สถานะออฟไลน์: เบราว์เซอร์นี้ไม่รองรับ Service Worker (ต้องเปิดผ่าน https หรือ localhost)'
      : ready
        ? `สถานะออฟไลน์: พร้อม — แคชไลบรารี/โมเดลไว้ ${files} ไฟล์ เปิดครั้งถัดไปได้ทันทีแม้ไม่มีเน็ต`
        : 'สถานะออฟไลน์: ยังไม่ได้แคชโมเดล (จะแคชอัตโนมัติหลังเริ่มตรวจครั้งแรก)';
  }

  // ── ตั้งค่า ──
  renderSettings(s) {
    const f = this.el.set;
    f.modeOptions.innerHTML = '';
    for (const m of Object.values(MODES)) {
      const label = document.createElement('label');
      label.className = 'mode-option';
      label.innerHTML = `<input type="radio" name="mode" value="${m.id}"><span><b></b><small></small></span>`;
      label.querySelector('input').checked = m.id === s.mode;
      label.querySelector('b').textContent = m.label;
      label.querySelector('small').textContent = m.desc;
      f.modeOptions.appendChild(label);
    }
    f.a11yMetrics.innerHTML = '';
    for (const d of DISABLEABLE_METRICS) {
      const label = document.createElement('label');
      label.innerHTML = `<input type="checkbox" data-metric="${d.key}"> <span></span>`;
      label.querySelector('input').checked = s.disabledMetrics.includes(d.key);
      label.querySelector('span').textContent = `ปิดตรวจ: ${d.label}`;
      f.a11yMetrics.appendChild(label);
    }
    f.a11y.classList.toggle('hidden', s.mode !== 'accessibility');
    f.sound.checked = s.sound;
    f.maxAlerts.value = s.maxAlertsPerHour;
    f.quiet.checked = s.quietEnabled;
    f.quietStart.value = s.quietStart;
    f.quietEnd.value = s.quietEnd;
    f.quietStart.disabled = f.quietEnd.disabled = !s.quietEnabled;
    f.brk.checked = s.breakEnabled;
    f.breakMin.value = s.breakMinutes;
    f.breakMin.disabled = !s.breakEnabled;
    f.adaptive.checked = s.adaptiveFps;
    f.wakeLock.checked = s.wakeLock;
  }

  readSettings() {
    const f = this.el.set;
    return {
      mode: f.modeOptions.querySelector('input:checked')?.value ?? 'chair',
      disabledMetrics: [...f.a11yMetrics.querySelectorAll('input:checked')].map((i) => i.dataset.metric),
      sound: f.sound.checked,
      maxAlertsPerHour: Number(f.maxAlerts.value),
      quietEnabled: f.quiet.checked,
      quietStart: f.quietStart.value,
      quietEnd: f.quietEnd.value,
      breakEnabled: f.brk.checked,
      breakMinutes: Number(f.breakMin.value),
      adaptiveFps: f.adaptive.checked,
      wakeLock: f.wakeLock.checked,
    };
  }

  // ── รายงานสรุปผล ──
  renderReport(r) {
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const dur = (sec) => {
      const m = Math.round(sec / 60);
      return m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : m >= 1 ? `${m} นาที` : `${Math.round(sec)} วินาที`;
    };
    const dt = (ms) => new Date(ms).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
    const mode = MODES[r.mode] ?? MODES.chair;
    const progressMode = mode.scoring === 'progress';
    const RISK = {
      low: { cls: 'good', icon: '✓', text: 'Low Risk · ความเสี่ยงต่ำ' },
      medium: { cls: 'warn', icon: '!', text: 'Medium Risk · ความเสี่ยงปานกลาง' },
      high: { cls: 'bad', icon: '✕', text: 'High Risk · ความเสี่ยงสูง' },
    }[r.risk.level];

    const share = [
      { k: 'good', label: progressMode ? 'อยู่ในช่วงปกติของตัวเอง' : 'ท่าดี', v: r.goodPct },
      { k: 'warn', label: 'เริ่มเสียท่า', v: r.warnPct },
      { k: 'bad', label: 'ท่าไม่ดี', v: r.badPct },
    ];

    // ไทม์ไลน์รายนาที (SVG) — แต่ละแท่ง = สัดส่วนท่าดี/เริ่มเสีย/ไม่ดีในนาทีนั้น
    const mins = r.minutes;
    const W = 640, H = 120, gap = 2;
    const n = Math.max(mins.length, 1);
    const bw = Math.max(2, (W - gap * (n - 1)) / n);
    let cols = '';
    mins.forEach((m, i) => {
      const ev = m.good + m.warn + m.bad;
      const x = i * (bw + gap);
      const tip = ev > 0
        ? `นาทีที่ ${i + 1}: ท่าดี ${Math.round((m.good / ev) * 100)}% · เริ่มเสีย ${Math.round((m.warn / ev) * 100)}% · ไม่ดี ${Math.round((m.bad / ev) * 100)}%`
        : `นาทีที่ ${i + 1}: ไม่ได้ประเมิน (ไม่อยู่/มองไม่ชัด/ขยับตัว)`;
      cols += `<g class="tl-col" tabindex="0" data-tip="${esc(tip)}"><rect x="${x}" y="0" width="${bw}" height="${H}" class="tl-hit"/>`;
      if (ev > 0) {
        let y = H;
        for (const k of ['good', 'warn', 'bad']) {
          const h = (m[k] / ev) * H;
          if (h < 0.5) continue;
          const segH = Math.max(h - gap, 1);
          y -= h;
          cols += `<rect x="${x}" y="${y + gap}" width="${bw}" height="${segH}" rx="${Math.min(2, bw / 2)}" class="seg-${k}"/>`;
        }
      } else {
        cols += `<rect x="${x}" y="${H - 3}" width="${bw}" height="3" class="seg-none"/>`;
      }
      cols += '</g>';
    });

    const trend = r.trend
      ? `${progressMode ? 'พัฒนาการในรอบนี้' : 'แนวโน้มในรอบนี้'}: ครึ่งแรก ${Math.round(r.trend.first)}% → ครึ่งหลัง ${Math.round(r.trend.second)}% (${
        { better: 'ดีขึ้น', worse: 'แย่ลง — อาจเริ่มล้า ควรพักบ่อยขึ้น', steady: 'คงที่' }[r.trend.direction]})`
      : '';
    const compare = r.compare
      ? `เทียบรอบก่อน (${dt(r.compare.endedAt)}): ${progressMode ? 'เวลาอยู่ในช่วงปกติของตัวเอง' : 'ท่าดี'} ${Math.round(r.compare.goodPct)}% → ${Math.round(r.goodPct)}% (${r.compare.delta >= 0 ? '+' : ''}${Math.round(r.compare.delta)} จุด)`
      : '';

    const issueRows = r.issues.map((i) => `
      <div class="issue-row">
        <span class="issue-label">${esc(i.label)}</span>
        <span class="issue-track"><span class="issue-fill" style="width:${Math.min(100, i.pct).toFixed(1)}%"></span></span>
        <span class="issue-val">${Math.round(i.pct)}%</span>
      </div>`).join('');

    const stretches = r.stretches.map((st) => `
      <article class="stretch">
        <h4>${esc(st.name)}</h4>
        <p class="stretch-target">${esc(st.target)}${st.forIssue ? ` · สำหรับ <b>${esc(ISSUE_LABELS[st.forIssue])}</b>` : ''}</p>
        <ol>${st.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        <p class="stretch-dose">${esc(st.dose)}</p>
      </article>`).join('');

    const tableRows = mins.map((m, i) => {
      const ev = m.good + m.warn + m.bad;
      const p = (v) => (ev ? `${Math.round((v / ev) * 100)}%` : '–');
      return `<tr><td>${i + 1}</td><td>${p(m.good)}</td><td>${p(m.warn)}</td><td>${p(m.bad)}</td></tr>`;
    }).join('');

    this.el.reportBody.innerHTML = `
      <p class="report-meta">${dt(r.startedAt)} – ${dt(r.endedAt)} · โหมด ${esc(mode.label)}${progressMode ? ' · <b>วัดเทียบค่าเริ่มต้นของตัวเอง</b>' : ''}</p>
      ${r.insufficient ? '<p class="report-warn">ข้อมูลที่ประเมินได้น้อยกว่า 1 นาที ผลสรุปอาจยังไม่แม่นยำ และจะไม่ถูกบันทึกเป็นประวัติ</p>' : ''}

      <section class="risk risk-${RISK.cls}">
        <span class="risk-icon" aria-hidden="true">${RISK.icon}</span>
        <div>
          <div class="risk-level">${RISK.text}</div>
          <div class="risk-reasons">${r.risk.reasons.length ? esc(r.risk.reasons.join(' · ')) : 'ไม่พบปัจจัยเสี่ยงเด่นชัดในรอบนี้'}</div>
        </div>
        <span class="risk-score">คะแนนเสี่ยง ${r.risk.score}</span>
      </section>

      <div class="tiles">
        <div class="tile"><span>${progressMode ? 'อยู่ในช่วงปกติของตัวเอง' : 'เวลานั่งท่าดี'}</span><strong>${Math.round(r.goodPct)}%</strong><small>ของเวลาที่ประเมินได้</small></div>
        <div class="tile"><span>ระยะเวลารวม</span><strong>${dur(r.durationSec)}</strong><small>ประเมินได้ ${dur(r.evaluatedSec)} (${Math.round(r.coveragePct)}%)</small></div>
        <div class="tile"><span>ภาระคอเฉลี่ย (ค่าประมาณ)</span><strong>${r.neckLoadAvg != null ? `${r.neckLoadAvg.toFixed(1)} กก.` : '–'}</strong><small>${r.neckLoadMax != null ? `สูงสุด ${r.neckLoadMax.toFixed(1)} กก. · จากแบบจำลอง ไม่ใช่ค่าที่วัดจริง` : 'ไม่มีข้อมูล'}</small></div>
        <div class="tile"><span>แรงกดหมอนรองกระดูกเอว</span><strong>${r.spinePctAvg != null ? `~${Math.round(r.spinePctAvg)}%` : '–'}</strong><small>${r.spinePctAvg != null ? 'เทียบท่ายืนตรง = 100% (ประมาณการ)' : 'ต้องเห็นสะโพกหรือมีค่าปรับเทียบไหล่/หน้า'}</small></div>
      </div>

      <h3>สัดส่วนท่านั่ง</h3>
      <div class="share-bar" role="img" aria-label="${esc(share.map((x) => `${x.label} ${Math.round(x.v)}%`).join(', '))}">
        ${share.filter((x) => x.v > 0.5).map((x) => `<span class="seg seg-${x.k}" style="flex:${x.v}"></span>`).join('')}
      </div>
      <ul class="legend">${share.map((x) => `<li><i class="sw sw-${x.k}"></i>${esc(x.label)} <b>${Math.round(x.v)}%</b></li>`).join('')}</ul>

      <h3>ไทม์ไลน์รายนาที</h3>
      <div class="timeline-wrap">
        <svg class="timeline" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="สัดส่วนท่าดีและท่าเสียในแต่ละนาที">${cols}</svg>
        <div class="tl-tip hidden" role="status"></div>
      </div>
      <div class="tl-axis"><span>นาทีที่ 1</span><span>นาทีที่ ${mins.length || 1}</span></div>
      <details class="no-print"><summary>ดูเป็นตาราง</summary>
        <table class="data-table"><thead><tr><th>นาที</th><th>ท่าดี</th><th>เริ่มเสีย</th><th>ไม่ดี</th></tr></thead><tbody>${tableRows}</tbody></table>
      </details>
      ${trend || compare ? `<p class="report-note">${esc(trend)}${trend && compare ? '<br>' : ''}${esc(compare)}</p>` : ''}

      <h3>แยกรายอาการ <small>(% ของเวลาที่ตรวจข้อนั้นได้)</small></h3>
      ${issueRows || '<p class="hint">ไม่มีข้อมูลรายอาการ</p>'}

      <h3>การแจ้งเตือนและการพัก</h3>
      <ul class="facts">
        <li>เตือนท่านั่ง ${r.alerts} ครั้ง${r.alertsSuppressed ? ` (งดเตือน ${r.alertsSuppressed} ครั้งเพราะ Quiet Hours/จำกัดจำนวน)` : ''}${r.falseAlarms ? ` · กด "เตือนผิด" ${r.falseAlarms} ครั้ง` : ''}</li>
        <li>ค้างท่าเสียต่อเนื่องนานสุด ${dur(r.longestBadSec)}</li>
        <li>เตือนให้พัก ${r.breakReminders} ครั้ง · ลุกพักจริง ${r.breaksTaken} ครั้ง</li>
        <li>เวลาที่ไม่ได้ประเมิน: ไม่อยู่หน้ากล้อง ${dur(r.otherSec.absent)} · มองไม่ชัด ${dur(r.otherSec.unclear)} · ขยับ/หยุดนับ ${dur(r.otherSec.paused)}${r.otherSec.notLive > 0 ? ` · ไม่พบการเคลื่อนไหวจริง ${dur(r.otherSec.notLive)}` : ''}</li>
      </ul>

      <h3>ท่ายืดเหยียดที่แนะนำสำหรับรอบนี้</h3>
      <div class="stretches">${stretches}</div>
      <p class="hint">ยืดช้า ๆ ให้รู้สึกตึงพอดี ไม่ควรเจ็บ หยุดทันทีหากปวดร้าว ชา หรือเวียนศีรษะ${progressMode ? ' · ปรับท่าให้เหมาะกับสภาพร่างกาย และปรึกษานักกายภาพบำบัดก่อนเริ่มท่าใหม่' : ''}</p>
      <p class="disclaimer">ผลประเมินเป็นการประมาณจากกล้องตัวเดียว ใช้เพื่อปรับพฤติกรรม ไม่ใช่การวินิจฉัยทางการแพทย์</p>`;

    // tooltip ของไทม์ไลน์ (เมาส์ + คีย์บอร์ด)
    const wrap = this.el.reportBody.querySelector('.timeline-wrap');
    const tip = wrap.querySelector('.tl-tip');
    const show = (el, x) => {
      tip.textContent = el.dataset.tip;
      tip.classList.remove('hidden');
      const box = wrap.getBoundingClientRect();
      const left = Math.min(Math.max(8, x - box.left - tip.offsetWidth / 2), box.width - tip.offsetWidth - 8);
      tip.style.left = `${left}px`;
      wrap.querySelectorAll('.tl-col.active').forEach((c) => c.classList.remove('active'));
      el.classList.add('active');
    };
    const hide = () => { tip.classList.add('hidden'); wrap.querySelectorAll('.tl-col.active').forEach((c) => c.classList.remove('active')); };
    wrap.querySelectorAll('.tl-col').forEach((el) => {
      el.addEventListener('pointerenter', (e) => show(el, e.clientX));
      el.addEventListener('pointermove', (e) => show(el, e.clientX));
      el.addEventListener('focus', () => { const b = el.getBoundingClientRect(); show(el, b.left + b.width / 2); });
      el.addEventListener('blur', hide);
    });
    wrap.addEventListener('pointerleave', hide);
  }
}
