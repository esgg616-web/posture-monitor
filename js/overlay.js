// overlay.js — วาดโครงกระดูก เส้นวัดมุม และป้ายตัวเลขบน canvas
import { LM, vis, mid } from './metrics.js';

const COLORS = {
  good: '#22c58b',
  warn: '#f5b53d',
  bad: '#ff5a5f',
  na: 'rgba(200,210,220,0.75)',
  bone: 'rgba(255,255,255,0.75)',
  joint: '#ffffff',
  ref: 'rgba(255,255,255,0.55)',
};

const CONNECTIONS = [
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW], [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW], [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_WRIST, LM.LEFT_INDEX], [LM.RIGHT_WRIST, LM.RIGHT_INDEX],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP], [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
];

const JOINTS = [LM.NOSE, LM.LEFT_EAR, LM.RIGHT_EAR, LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER,
  LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST, LM.LEFT_HIP, LM.RIGHT_HIP];

export class Overlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  resize(w, h) {
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * @param {Array} lm normalized landmarks (กรองแล้ว)
   * @param {object} m ผลจาก computeMetrics
   * @param {object|null} ev ผลจาก evaluate (null = มองไม่ชัด → วาดสีเทา)
   * @param {{mirror:boolean}} opt
   */
  draw(lm, m, ev, opts) {
    const { mirror } = opts;
    const { ctx } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const s = Math.max(W, H) / 900; // สเกลเส้น/ตัวอักษรตามขนาดภาพ
    const P = (p) => ({ x: (mirror ? 1 - p.x : p.x) * W, y: p.y * H });
    const ok = (i) => vis(lm[i]) > 0.5;
    const col = (key) => COLORS[ev?.items?.[key]?.status ?? 'na'];

    this.clear();
    ctx.lineCap = 'round';

    // โครงกระดูกพื้นฐาน
    ctx.strokeStyle = COLORS.bone;
    ctx.lineWidth = 3 * s;
    for (const [a, b] of CONNECTIONS) {
      if (!ok(a) || !ok(b)) continue;
      line(ctx, P(lm[a]), P(lm[b]));
    }

    // กลุ่มควบคุม: โครงกระดูกสีกลาง ไม่มีตัวเลข/สีสถานะ
    if (opts.blind) {
      for (const i of JOINTS) if (ok(i)) dot(ctx, P(lm[i]), 4.5 * s, COLORS.joint);
      return;
    }

    if (m?.valid && m.view === 'side') {
      drawSide(ctx, m, P, lm, col('neck'), s, mirror, W);
      for (const i of JOINTS) if (ok(i)) dot(ctx, P(lm[i]), 4.5 * s, COLORS.joint);
      return;
    }

    if (m?.valid) {
      const shL = P(lm[LM.LEFT_SHOULDER]);
      const shR = P(lm[LM.RIGHT_SHOULDER]);
      const shM = mid(shL, shR);

      // เส้นไหล่ (สีตามความเอียง)
      ctx.strokeStyle = col('tilt');
      ctx.lineWidth = 6 * s;
      line(ctx, shL, shR);

      // เส้นคอ: ไหล่ → หู (สีตามมุมคอ) + เส้นอ้างอิงแนวดิ่ง
      if (m.earSide) {
        const ear = m.earSide === 'both'
          ? mid(P(lm[LM.LEFT_EAR]), P(lm[LM.RIGHT_EAR]))
          : P(lm[m.earSide === 'left' ? LM.LEFT_EAR : LM.RIGHT_EAR]);
        const len = Math.hypot(ear.x - shM.x, ear.y - shM.y);
        ctx.setLineDash([8 * s, 8 * s]);
        ctx.strokeStyle = COLORS.ref;
        ctx.lineWidth = 2 * s;
        line(ctx, shM, { x: shM.x, y: shM.y - len * 1.1 });
        ctx.setLineDash([]);
        ctx.strokeStyle = col('neck');
        ctx.lineWidth = 6 * s;
        line(ctx, shM, ear);
        dot(ctx, ear, 7 * s, col('neck'));
        if (Number.isFinite(m.neckAngle)) {
          label(ctx, `คอ ${m.neckAngle.toFixed(0)}°`, ear.x + 14 * s, ear.y - 10 * s, col('neck'), s);
        }
      }

      // เส้นลำตัว: สะโพก → ไหล่
      if (m.hipsVisible) {
        const hM = mid(P(lm[LM.LEFT_HIP]), P(lm[LM.RIGHT_HIP]));
        ctx.strokeStyle = col('trunk');
        ctx.lineWidth = 6 * s;
        line(ctx, hM, shM);
        if (Number.isFinite(m.trunkAngle)) {
          label(ctx, `ลำตัว ${m.trunkAngle.toFixed(0)}°`, hM.x + 14 * s, hM.y - 10 * s, col('trunk'), s);
        }
      }

      label(ctx, `ไหล่ ${Math.abs(m.shoulderTilt).toFixed(1)}°`, shM.x + 14 * s, shM.y + 34 * s, col('tilt'), s);

      // มุมก้มศีรษะจาก Face Landmarker (เทียบท่าปกติ)
      const pitch = ev?.items?.pitch;
      if (pitch?.available && ok(LM.NOSE)) {
        const n = P(lm[LM.NOSE]);
        const glancing = pitch.status === 'good' && pitch.gazeDown >= (opts.gazeDownThreshold ?? 0.45);
        const text = glancing ? 'เหลือบตาลง' : pitch.dev >= 0 ? `ก้ม ${pitch.dev.toFixed(0)}°` : `เงย ${(-pitch.dev).toFixed(0)}°`;
        label(ctx, text, n.x - 150 * s, n.y, col('pitch'), s);
      }

      // ท่าเท้าคาง
      if (m.chin && ev?.items?.chin?.status === 'bad') {
        const c = P(m.chin);
        ctx.strokeStyle = COLORS.bad;
        ctx.lineWidth = 4 * s;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 34 * s, 0, Math.PI * 2);
        ctx.stroke();
        label(ctx, 'เท้าคาง', c.x + 40 * s, c.y, COLORS.bad, s);
      }
    }

    for (const i of JOINTS) if (ok(i)) dot(ctx, P(lm[i]), 4.5 * s, COLORS.joint);
  }
}

/** มุมกล้องด้านข้าง: เส้นไหล่→หู, เส้นแนวราบไปทางที่หน้าหัน, ส่วนโค้งแสดงมุม */
function drawSide(ctx, m, P, lm, color, s, mirror, W) {
  const sh = P(lm[m.side === 'left' ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER]);
  const ear = P(lm[m.side === 'left' ? LM.LEFT_EAR : LM.RIGHT_EAR]);
  const len = Math.hypot(ear.x - sh.x, ear.y - sh.y);
  const faceDir = Math.sign((mirror ? -1 : 1) * m.facing) || dir;
  ctx.setLineDash([8 * s, 8 * s]);
  ctx.strokeStyle = COLORS.ref;
  ctx.lineWidth = 2 * s;
  line(ctx, sh, { x: sh.x + faceDir * len * 1.1, y: sh.y });
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6 * s;
  line(ctx, sh, ear);
  // ส่วนโค้งระหว่างแนวราบกับเส้นไหล่→หู
  // มุมใน canvas วัดตามเข็มนาฬิกา (y ชี้ลง): หูอยู่สูงกว่าไหล่ → a1 อยู่ช่วง (−π, 0)
  const a1 = Math.atan2(ear.y - sh.y, ear.x - sh.x);
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  if (faceDir > 0) ctx.arc(sh.x, sh.y, len * 0.35, a1, 0);                   // จากเส้นหู ตามเข็มฯ ลงมาแนวราบขวา
  else ctx.arc(sh.x, sh.y, len * 0.35, Math.PI, a1 + 2 * Math.PI);           // จากแนวราบซ้าย ตามเข็มฯ ขึ้นไปเส้นหู
  ctx.stroke();
  dot(ctx, ear, 7 * s, color);
  dot(ctx, sh, 7 * s, color);
  if (Number.isFinite(m.cvaDeg)) {
    const lx = faceDir > 0 ? sh.x + len * 0.45 : sh.x - len * 0.45 - 190 * s;
    label(ctx, `มุมหู–ไหล่ ${m.cvaDeg.toFixed(1)}°`, Math.max(4, Math.min(W - 200 * s, lx)), sh.y - 14 * s, color, s);
  }
}

function line(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function dot(ctx, p, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
}

function label(ctx, text, x, y, color, s) {
  const fs = Math.round(17 * s);
  ctx.font = `600 ${fs}px "IBM Plex Sans Thai", "Noto Sans Thai", system-ui, sans-serif`;
  const w = ctx.measureText(text).width;
  const pad = 6 * s;
  const bx = Math.max(4, Math.min(x, ctx.canvas.width - w - pad * 2 - 4));
  ctx.fillStyle = 'rgba(12,18,26,0.78)';
  roundRect(ctx, bx, y - fs, w + pad * 2, fs + pad * 1.4, 6 * s);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, bx + pad, y);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
