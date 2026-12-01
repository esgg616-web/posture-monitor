// eval-ui.js — หน้าจอโหมดทดสอบความแม่นยำ (ตั้งค่า → ระหว่างทดสอบ → ผลลัพธ์)
import { EVAL_LABELS, ISSUE_GROUPS, LABEL_TEXT, CONDITIONS, DISTANCE_TEXT, CALIB_TEXT } from './evaluation.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
const dur = (sec) => {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m} นาที ${s} วิ` : `${s} วินาที`;
};

export class EvalUI {
  constructor() {
    this.el = {
      card: $('eval-card'), setup: $('eval-setup'), run: $('eval-run'),
      participant: $('eval-participant'), device: $('eval-device'), light: $('eval-light'), angle: $('eval-angle'),
      hold: $('eval-hold'), rounds: $('eval-rounds'), est: $('eval-est'), calib: $('eval-calib'),
      start: $('eval-start'), results: $('eval-results'), close: $('eval-close'), count: $('eval-count'),
      step: $('eval-step'), pose: $('eval-pose'), how: $('eval-how'), countdown: $('eval-countdown'),
      fill: $('eval-fill'), live: $('eval-live'), labels: $('eval-labels'), stop: $('eval-stop'),
      dialog: $('eval-dialog'), report: $('eval-report'),
      dlSummary: $('eval-dl-summary'), dlConfusion: $('eval-dl-confusion'), dlLog: $('eval-dl-log'),
      clear: $('eval-clear'), dialogClose: $('eval-dialog-close'),
    };
    for (const [key, sel] of [['device', this.el.device], ['light', this.el.light], ['angle', this.el.angle]]) {
      sel.innerHTML = Object.entries(CONDITIONS[key].options).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    }
    this.el.labels.innerHTML = EVAL_LABELS.map((l) =>
      `<button type="button" class="btn eval-label" data-label="${l.id}">${esc(l.label)}</button>`).join('');
  }

  get mode() { return this.el.card.querySelector('input[name="eval-mode"]:checked')?.value ?? 'guided'; }

  showSetup({ defaults, calib, estSec, trialCount }) {
    const e = this.el;
    e.card.classList.remove('hidden');
    e.setup.classList.remove('hidden');
    e.run.classList.add('hidden');
    if (defaults) {
      e.participant.value = defaults.participant;
      e.device.value = defaults.device;
      e.light.value = defaults.light;
      e.angle.value = defaults.angle;
      e.hold.value = defaults.holdSec;
      e.rounds.value = defaults.rounds;
    }
    this.setCalib(calib);
    this.setEstimate(estSec);
    e.count.textContent = trialCount ? `บันทึกผลไว้แล้ว ${trialCount} รอบ` : 'ยังไม่มีผลทดสอบ';
    e.results.disabled = !trialCount;
  }

  setCalib(calib) {
    this.el.calib.textContent = `เกณฑ์ที่ใช้ตอนนี้: ${CALIB_TEXT[calib] ?? calib}`
      + (calib === 'manual' ? '' : ' — แนะนำให้กด "ปรับเทียบ 2 ท่า" กับผู้ทดสอบแต่ละคนก่อนเริ่ม');
  }

  setEstimate(sec) {
    this.el.est.textContent = this.mode === 'guided' ? `ใช้เวลาประมาณ ${dur(sec)}` : 'กดปุ่มบอกท่าเองระหว่างทดสอบ จบเมื่อกด "จบการทดสอบ"';
  }

  readSetup() {
    const e = this.el;
    return {
      participant: e.participant.value.trim().replace(/[^\w\-ก-๙]/g, '').slice(0, 20),
      device: e.device.value,
      light: e.light.value,
      angle: e.angle.value,
      holdSec: Math.min(60, Math.max(10, Math.round(Number(e.hold.value) || 20))),
      rounds: Math.min(3, Math.max(1, Math.round(Number(e.rounds.value) || 2))),
      mode: this.mode,
    };
  }

  showRun(mode) {
    const e = this.el;
    e.setup.classList.add('hidden');
    e.run.classList.remove('hidden');
    e.labels.classList.toggle('hidden', mode !== 'manual');
    e.countdown.classList.toggle('hidden', mode === 'manual');
  }

  hide() { this.el.card.classList.add('hidden'); }

  /** @param {{stepText:string, label:string, transitionLeft:number, secLeft:number|null, progress:number|null, live:string, liveOk:boolean|null}} v */
  updateRun(v) {
    const e = this.el;
    e.step.textContent = v.stepText;
    e.pose.textContent = LABEL_TEXT[v.label] ?? '–';
    e.pose.dataset.label = v.label;
    e.how.textContent = EVAL_LABELS.find((l) => l.id === v.label)?.how ?? '';
    e.countdown.textContent = v.transitionLeft > 0
      ? `เปลี่ยนท่า… เริ่มนับใน ${Math.ceil(v.transitionLeft)} วิ`
      : v.secLeft != null ? `ค้างท่าไว้อีก ${Math.ceil(v.secLeft)} วิ` : '';
    e.fill.style.width = `${Math.round((v.progress ?? 0) * 100)}%`;
    e.live.textContent = v.live;
    e.live.dataset.ok = v.liveOk == null ? '' : String(v.liveOk);
    for (const b of e.labels.querySelectorAll('.eval-label')) b.classList.toggle('on', b.dataset.label === v.label);
  }

  // ── ผลลัพธ์ ──
  renderResults(agg) {
    const o = agg.overall;
    const lowData = EVAL_LABELS.filter((l) => Object.values(agg.matrix[l.id]).reduce((a, b) => a + b, 0) < 30);

    const tiles = [
      ['ความแม่นยำรวม', o.accuracy, 'ตัดสินถูกว่า "ท่าดี" หรือ "ท่าเสีย"'],
      ['ความไว (Sensitivity)', o.sensitivity, 'ท่าเสียจริง แอปจับได้กี่ %'],
      ['ความจำเพาะ (Specificity)', o.specificity, 'ท่าดีจริง แอปไม่เตือนผิดกี่ %'],
      ['F1-score', o.f1, 'สมดุลระหว่างจับได้และเตือนถูก'],
    ].map(([t, v, s]) => `<div class="tile"><span>${t}</span><strong>${pct(v)}</strong><small>${s}</small></div>`).join('');

    const issueRows = ISSUE_GROUPS.map((g) => {
      const m = agg.perIssue[g];
      const truthSec = m.tp + m.fn;
      return `<tr><td>${esc(LABEL_TEXT[g])}</td><td class="num">${pct(m.sensitivity)}</td><td class="num">${pct(m.specificity)}</td><td class="num">${pct(m.precision)}</td><td class="num">${Math.round(truthSec)}</td></tr>`;
    }).join('');

    // confusion matrix: แต่ละแถวรวมเป็น 100% · สีน้ำเงินเข้มขึ้นตามสัดส่วน (สเกลสีเดียว)
    const cm = EVAL_LABELS.map((r) => {
      const row = agg.matrix[r.id];
      const tot = Object.values(row).reduce((a, b) => a + b, 0);
      const cells = EVAL_LABELS.map((c) => {
        const v = tot ? row[c.id] / tot : 0;
        const diag = r.id === c.id;
        return `<td class="num cm${diag ? ' diag' : ''}" style="--v:${v.toFixed(3)}" title="${Math.round(row[c.id])} วินาที">${tot ? `${Math.round(v * 100)}%` : '–'}</td>`;
      }).join('');
      return `<tr><th scope="row">${esc(r.label)}</th>${cells}<td class="num muted">${Math.round(tot)}</td></tr>`;
    }).join('');

    const condBlock = Object.entries({
      light: 'แสง', angle: 'มุมกล้อง', distance: 'ระยะห่าง', device: 'อุปกรณ์', calib: 'เกณฑ์ที่ใช้',
    }).map(([dim, title]) => {
      const vals = agg.byCondition[dim] ?? {};
      const names = { ...CONDITIONS[dim]?.options, ...(dim === 'distance' ? DISTANCE_TEXT : {}), ...(dim === 'calib' ? CALIB_TEXT : {}) };
      const rows = Object.entries(vals).map(([v, m]) =>
        `<tr><td>${esc(names[v] ?? v)}</td><td class="num">${pct(m.accuracy)}</td><td class="num">${pct(m.sensitivity)}</td><td class="num">${pct(m.specificity)}</td><td class="num">${Math.round(m.total)}</td></tr>`).join('');
      return rows ? `<div><h4>${title}</h4><table class="data-table stack"><thead><tr><th>เงื่อนไข</th><th>แม่นยำ</th><th>ความไว</th><th>จำเพาะ</th><th>วินาที</th></tr></thead><tbody>${rows}</tbody></table></div>` : '';
    }).join('');

    const ex = agg.excluded;
    this.el.report.innerHTML = `
      <p class="report-meta">ผู้ทดสอบ ${agg.participants} คน · ${agg.trials} รอบ · ประเมินได้ ${dur(agg.evaluatedSec)}
        · ครอบคลุม ${pct(agg.coverage)} ของเวลาที่ค้างท่า</p>
      ${lowData.length ? `<p class="report-warn">ข้อมูลยังน้อย (ต่ำกว่า 30 วินาที) สำหรับ: ${esc(lowData.map((l) => l.label).join(', '))} — ควรทดสอบเพิ่มก่อนสรุปผล</p>` : ''}
      <div class="tiles">${tiles}</div>

      <h3>แยกรายอาการ</h3>
      <table class="data-table stack wide"><thead><tr><th>อาการ</th><th>ความไว (จับได้)</th><th>ความจำเพาะ</th><th>ความแม่นของการเตือน</th><th>เวลาที่ทำท่านี้ (วิ)</th></tr></thead><tbody>${issueRows}</tbody></table>

      <h3>Confusion matrix <small>(แถว = ท่าที่ทำจริง, คอลัมน์ = สิ่งที่แอปตัดสิน · แต่ละแถวรวม 100%)</small></h3>
      <div class="scroll"><table class="data-table cm-table"><thead><tr><th></th>${EVAL_LABELS.map((l) => `<th>${esc(l.label)}</th>`).join('')}<th>วินาที</th></tr></thead><tbody>${cm}</tbody></table></div>
      <p class="hint">ความแม่นยำแบบแยก 5 ท่า: <b>${pct(agg.classAccuracy)}</b></p>

      <h3>แยกตามเงื่อนไขการทดสอบ</h3>
      <div class="cond-grid">${condBlock}</div>

      <h3>วิธีคำนวณ (สำหรับเขียนรายงาน)</h3>
      <ul class="facts">
        <li>เฉลยคือท่าที่ผู้ทดสอบทำตามสคริปต์ (หรือกดบอกเอง) · แอปถือว่า "ท่าเสีย" เมื่อมีตัวชี้วัดใดอยู่ในสถานะ "ระวัง" หรือ "ไม่ดี"</li>
        <li>นับเป็น <b>วินาที</b> ไม่ใช่จำนวนเฟรม · ไม่นับ 3 วินาทีแรกหลังเปลี่ยนท่า (${dur(ex.transition)}), ช่วงขยับตัว (${dur(ex.moving)}), มองไม่ชัด (${dur(ex.unclear)}), ไม่พบคน (${dur(ex.absent)}), ไม่ใช่คนจริง (${dur(ex.notLive)})</li>
        <li>ความแม่นยำ = (TP+TN)/ทั้งหมด · ความไว = TP/(TP+FN) · ความจำเพาะ = TN/(TN+FP) · ความแม่นของการเตือน = TP/(TP+FP) · F1 = 2·P·R/(P+R)</li>
        <li>แบบแยกรายอาการ: "บวก" = ทำท่านั้นจริง · ความจำเพาะคิดจากช่วงที่ไม่ได้ทำท่านั้น</li>
      </ul>`;
    // ป้ายหัวคอลัมน์สำหรับตารางแบบซ้อนบนมือถือ
    for (const t of this.el.report.querySelectorAll('table.stack')) {
      const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent);
      for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { td.dataset.l = heads[i] ?? ''; });
    }
  }
}
