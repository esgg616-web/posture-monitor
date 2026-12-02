// research-ui.js — หน้าจอโหมดวิจัย: ตั้งค่าโครงการ, ข้อมูลที่บันทึก, ตรวจสอบความแม่นยำด้วยภาพนิ่ง
import { GROUPS, VIEWS, agreement } from './research.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');

export const PITCH_TEXT = {
  pending: 'ทิศมุมก้ม-เงย: รอข้อมูล (ก้มและเงยหน้าช้า ๆ สัก 2–3 ครั้งเพื่อให้ระบบตรวจ)',
  ok: 'ทิศมุมก้ม-เงย: ตรวจแล้วถูกต้อง ✓ (ก้ม = ค่าบวก)',
  flipped: 'ทิศมุมก้ม-เงย: เมทริกซ์ให้ทิศกลับด้าน — ระบบกลับเครื่องหมายให้อัตโนมัติแล้ว',
  noface: 'ทิศมุมก้ม-เงย: ยังไม่พบใบหน้า (ใช้ได้กับกล้องด้านหน้าเท่านั้น)',
};

export class ResearchUI {
  constructor() {
    this.el = {
      badge: $('badge-research'),
      dialog: $('research-dialog'),
      enabled: $('rs-enabled'), pid: $('rs-pid'), group: $('rs-group'), view: $('rs-view'), primary: $('rs-primary'),
      fields: $('rs-fields'), lockNote: $('rs-lock-note'), unlock: $('rs-unlock'), lockBtn: $('rs-lock'),
      link: $('rs-link'), copyLink: $('rs-copy-link'), pitch: $('rs-pitch'),
      data: $('rs-data'), dlSessions: $('rs-dl-sessions'), dlMinutes: $('rs-dl-minutes'), dlValidation: $('rs-dl-validation'),
      clear: $('rs-clear'), openValidation: $('rs-open-validation'), close: $('rs-close'),
      val: {
        card: $('val-card'), capture: $('val-capture'), countdown: $('val-countdown'), close: $('val-close'),
        pending: $('val-pending'), canvas: $('val-canvas'), values: $('val-values'),
        save: $('val-save'), discard: $('val-discard'), consent: $('val-consent'), dlRaw: $('val-dl-raw'), dlAnnot: $('val-dl-annot'),
        list: $('val-list'), stats: $('val-stats'), hint: $('val-hint'),
      },
    };
    this.el.group.innerHTML = Object.entries(GROUPS).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
    this.el.view.innerHTML = Object.entries(VIEWS).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join('');
  }

  setBadge(c) {
    const show = c.enabled;
    this.el.badge.classList.toggle('hidden', !show);
    if (show) {
      this.el.badge.textContent = `${c.participantId || 'ยังไม่ใส่รหัส'} · ${c.group === 'control' ? 'ควบคุม' : 'ทดลอง'} · ${c.view === 'side' ? 'ด้านข้าง' : 'ด้านหน้า'}`;
      this.el.badge.dataset.group = c.group;
    }
  }

  renderConfig(c, link) {
    const e = this.el;
    e.enabled.checked = c.enabled;
    e.pid.value = c.participantId;
    e.group.value = c.group;
    e.view.value = c.view;
    e.primary.checked = c.primaryOnly;
    const lock = c.locked;
    for (const x of [e.enabled, e.pid, e.group, e.view, e.primary]) x.disabled = lock;
    e.fields.classList.toggle('dim', !c.enabled);
    e.lockNote.classList.toggle('hidden', !lock);
    e.unlock.classList.toggle('hidden', !lock);
    e.lockBtn.classList.toggle('hidden', lock || !c.enabled);
    e.link.value = link ?? '';
    e.copyLink.disabled = !link;
  }

  readConfig() {
    const e = this.el;
    return { enabled: e.enabled.checked, participantId: e.pid.value, group: e.group.value, view: e.view.value, primaryOnly: e.primary.checked };
  }

  setPitch(status) { this.el.pitch.textContent = PITCH_TEXT[status] ?? ''; }

  renderData(store, pid) {
    const mine = pid ? store.sessions.filter((s) => s.participant_id === pid) : store.sessions;
    const hours = mine.reduce((a, s) => a + (s.measured_min ?? 0), 0) / 60;
    const people = new Set(store.sessions.map((s) => s.participant_id)).size;
    const rows = mine.slice(-6).reverse().map((s) => `<tr>
        <td>${esc(s.session_no)}</td><td>${esc(new Date(s.started_at).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }))}</td>
        <td class="num">${f1(s.duration_min, 0)}</td><td class="num">${f1(s.cva_mean)}</td><td class="num">${f1(s.good_pct, 0)}%</td>
        <td>${s.end_reason === 'interrupted' ? 'ปิดกลางคัน' : 'ครบ'}</td></tr>`).join('');
    this.el.data.innerHTML = `
      <p class="hint">${pid ? `ผู้เข้าร่วม <b>${esc(pid)}</b>: ` : ''}${mine.length} เซสชัน · วัดได้รวม ${hours.toFixed(1)} ชม.
        ${people > 1 ? ` · ในเครื่องนี้มีข้อมูล ${people} คน` : ''} · ตรวจสอบความแม่นยำ ${store.validation.length} ภาพ</p>
      ${rows ? `<div class="scroll"><table class="data-table wide"><thead><tr><th>#</th><th>เริ่ม</th><th>นาที</th><th>มุมเฉลี่ย</th><th>ท่าดี</th><th>สถานะ</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}`;
  }

  // ── ตรวจสอบความแม่นยำ ──
  showValidation(show) { this.el.val.card.classList.toggle('hidden', !show); }

  showPending(rec, annotCanvas) {
    const v = this.el.val;
    v.pending.classList.toggle('hidden', !rec);
    if (!rec) return;
    const ctx = v.canvas.getContext('2d');
    v.canvas.width = annotCanvas.width;
    v.canvas.height = annotCanvas.height;
    ctx.drawImage(annotCanvas, 0, 0);
    v.values.innerHTML = `<b>${esc(rec.id)}</b> · มุมหู–ไหล่ ขณะกด <b>${f1(rec.app_cva_instant)}°</b> · เฉลี่ย 1 วินาที <b>${f1(rec.app_cva_1s)}°</b>`
      + (rec.app_tilt != null ? ` · ไหล่เอียง ${f1(rec.app_tilt)}°` : '')
      + ` · มุมกล้อง${rec.view === 'side' ? 'ด้านข้าง' : 'ด้านหน้า'}`;
    v.consent.checked = false;
    this.syncConsent();
  }

  syncConsent() {
    const ok = this.el.val.consent.checked;
    this.el.val.dlRaw.disabled = !ok;
    this.el.val.dlAnnot.disabled = !ok;
  }

  renderValidation(records) {
    const v = this.el.val;
    v.list.innerHTML = records.length ? `<div class="scroll"><table class="data-table wide val-table">
      <thead><tr><th>รหัสภาพ</th><th>แอป (1 วิ)</th><th>วัดเอง หู–ไหล่</th><th>วัดเอง CVA (C7)</th><th></th></tr></thead><tbody>
      ${records.map((r, i) => `<tr>
        <td>${esc(r.id)}</td><td class="num">${f1(r.app_cva_1s)}°</td>
        <td><input class="num-in" type="number" step="0.1" inputmode="decimal" data-i="${i}" data-f="manual_ear_shoulder" value="${r.manual_ear_shoulder ?? ''}" aria-label="มุมหู–ไหล่ที่วัดเองของ ${esc(r.id)}"></td>
        <td><input class="num-in" type="number" step="0.1" inputmode="decimal" data-i="${i}" data-f="manual_cva" value="${r.manual_cva ?? ''}" aria-label="CVA ที่วัดเองของ ${esc(r.id)}"></td>
        <td><button class="btn btn-ghost btn-sm" type="button" data-del="${i}" aria-label="ลบ ${esc(r.id)}">ลบ</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="hint">ยังไม่มีภาพที่บันทึก</p>';
    this.renderStats(records);
  }

  renderStats(records) {
    const block = (title, key, note) => {
      const a = agreement(records.map((r) => [r.app_cva_1s, r[key]]));
      if (a.n < 2) return `<div class="agree"><h4>${title}</h4><p class="hint">กรอกค่าที่วัดเองอย่างน้อย 2 ภาพ (แนะนำ ≥ 10 คน × 2–3 ภาพ)</p></div>`;
      return `<div class="agree"><h4>${title}</h4>
        <dl>
          <dt>จำนวนคู่</dt><dd>${a.n}</dd>
          <dt>ค่าเฉลี่ย แอป / วัดเอง</dt><dd>${f1(a.meanApp)}° / ${f1(a.meanRef)}°</dd>
          <dt>Bias (แอป − วัดเอง)</dt><dd>${f1(a.bias, 2)}°</dd>
          <dt>Limits of agreement 95%</dt><dd>${f1(a.loaLow)}° ถึง ${f1(a.loaHigh)}°</dd>
          <dt>MAE / RMSE</dt><dd>${f1(a.mae, 2)}° / ${f1(a.rmse, 2)}°</dd>
          <dt>Pearson r</dt><dd>${f1(a.r, 3)}</dd>
          <dt>ICC(2,1) สัมบูรณ์</dt><dd>${f1(a.icc21, 3)}</dd>
          <dt>ICC(3,1) consistency</dt><dd>${f1(a.icc31, 3)}</dd>
        </dl><p class="hint">${note}</p></div>`;
    };
    this.el.val.stats.innerHTML =
      block('แอป vs วัดเอง (หู–ไหล่) · ความถูกต้องทางเทคนิค', 'manual_ear_shoulder', 'นิยามเดียวกัน → bias ควรใกล้ 0 · ใช้ ICC(2,1) และ Bland–Altman เป็นผลหลัก')
      + block('แอป vs CVA ทางคลินิก (tragus–C7) · ความสัมพันธ์', 'manual_cva', 'นิยามต่างกัน → คาดว่ามี bias คงที่ ดู r / ICC(3,1) ว่าค่าเปลี่ยนไปด้วยกันหรือไม่');
  }
}
