// metrics.js — คำนวณตัวชี้วัดทางชีวกลศาสตร์จากจุดข้อต่อ (ฟังก์ชันล้วน ทดสอบได้ด้วย Node)
//
// ระบบพิกัด
//  • lm (2D)   : x,y normalized 0–1 ตามความกว้าง/สูงภาพ, y ชี้ลง
//  • world (3D): หน่วยเมตร จุดกำเนิดอยู่กึ่งกลางสะโพก, y ชี้ลง, z ยิ่งน้อย = ยิ่งใกล้กล้อง
//
// computeMetrics() คืน "ค่าดิบ" · buildItems() แปลงเป็น "ระยะเบี่ยงจากท่าปกติของผู้ใช้" ตามโปรไฟล์

export const LM = {
  NOSE: 0, LEFT_EYE: 2, RIGHT_EYE: 5, LEFT_EAR: 7, RIGHT_EAR: 8,
  MOUTH_LEFT: 9, MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12, LEFT_ELBOW: 13, RIGHT_ELBOW: 14,
  LEFT_WRIST: 15, RIGHT_WRIST: 16, LEFT_INDEX: 19, RIGHT_INDEX: 20,
  LEFT_HIP: 23, RIGHT_HIP: 24,
};

const DEG = 180 / Math.PI;

export const vis = (p) => (p ? (p.visibility ?? 1) : 0);
export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 });
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** เลือกหูที่เห็นชัด: เห็นทั้งคู่ → จุดกึ่งกลาง, เห็นข้างเดียว → ข้างนั้น */
export function pickEar(lm) {
  const l = vis(lm[LM.LEFT_EAR]);
  const r = vis(lm[LM.RIGHT_EAR]);
  if (l > 0.5 && r > 0.5) return 'both';
  if (Math.max(l, r) < 0.3) return null;
  return l >= r ? 'left' : 'right';
}

function earOf(arr, which) {
  if (which === 'both') return mid(arr[LM.LEFT_EAR], arr[LM.RIGHT_EAR]);
  return which === 'left' ? arr[LM.LEFT_EAR] : arr[LM.RIGHT_EAR];
}

/**
 * มุมในระนาบ sagittal (ข้าง) ของเส้น lower→upper เทียบแนวดิ่ง จาก world landmarks
 * บวก = จุดบนอยู่หน้า (ใกล้กล้อง) มากกว่าจุดล่าง
 */
export function sagittalAngle(lower, upper) {
  const up = lower.y - upper.y;
  const fwd = lower.z - upper.z;
  return { angle: Math.atan2(fwd, up) * DEG, forwardM: fwd, upM: up };
}

/**
 * @param {Array} lm      33 จุด normalized
 * @param {Array|null} world 33 จุด world (เมตร)
 * @param {{width:number,height:number}} frame ขนาดภาพจริง (px)
 * @param {object|null} face ผลจาก computeFaceMetrics (head-pose.js)
 */
export function computeMetrics(lm, world, frame, face = null, { view = 'front' } = {}) {
  if (view === 'side') return computeSideMetrics(lm, frame);
  const { width, height } = frame;
  const px = (p) => ({ x: p.x * width, y: p.y * height });

  const ls0 = lm[LM.LEFT_SHOULDER];
  const rs0 = lm[LM.RIGHT_SHOULDER];
  if (vis(ls0) < 0.5 || vis(rs0) < 0.5) return { valid: false, reason: 'shoulders' };

  const ls = px(ls0);
  const rs = px(rs0);
  const shoulderWidthPx = dist2(ls, rs);
  if (shoulderWidthPx < 1) return { valid: false, reason: 'shoulders' };
  const shMid = mid(ls, rs);

  const m = {
    valid: true,
    view: 'front',
    shoulderWidthPx,
    shoulderWidthNorm: shoulderWidthPx / width,
    shoulderMidPx: shMid,
  };

  // ── 1) ไหล่เอียง: มุมเส้นไหล่เทียบแนวราบ (+ = ไหล่ซ้ายของผู้ใช้ต่ำกว่า)
  m.shoulderTilt = Math.atan2(ls.y - rs.y, Math.abs(ls.x - rs.x)) * DEG;

  // ── 2) คอยื่น (จาก Pose)
  const earSide = pickEar(lm);
  m.earSide = earSide;
  if (earSide) {
    const ear2 = px(earOf(lm, earSide));
    m.earPx = ear2;          // พิกัดในภาพ (ใช้ในระเบียนตรวจสอบความแม่นยำ)
    m.shoulderPx = shMid;
    m.neckHeightRatio = (shMid.y - ear2.y) / shoulderWidthPx;
    if (vis(lm[LM.NOSE]) > 0.5) m.headPitchProxy = (px(lm[LM.NOSE]).y - ear2.y) / shoulderWidthPx;
    if (world) {
      const s = sagittalAngle(mid(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]), earOf(world, earSide));
      m.neckAngle = s.angle;
      m.headForwardCm = s.forwardM * 100;
      // มุมหู–ไหล่เทียบแนวราบ (ตัวแทน CVA) จากความลึกที่โมเดลประมาณ — กล้องหน้าคลาดเคลื่อนได้มาก
      m.cvaDeg = 90 - s.angle;
      m.cvaSource = 'front3d';
    }
  }

  // ── 3) ลำตัว/หลังค่อม (ต้องเห็นสะโพก)
  const lh0 = lm[LM.LEFT_HIP];
  const rh0 = lm[LM.RIGHT_HIP];
  m.hipsVisible = vis(lh0) > 0.5 && vis(rh0) > 0.5 && lh0.y < 1 && rh0.y < 1;
  if (m.hipsVisible) {
    const hMid = mid(px(lh0), px(rh0));
    m.torsoHeightRatio = (hMid.y - shMid.y) / shoulderWidthPx;
    m.trunkLateral = Math.atan2(shMid.x - hMid.x, hMid.y - shMid.y) * DEG;
    if (world) {
      m.trunkAngle = sagittalAngle(
        mid(world[LM.LEFT_HIP], world[LM.RIGHT_HIP]),
        mid(world[LM.LEFT_SHOULDER], world[LM.RIGHT_SHOULDER]),
      ).angle;
    }
  }

  // ── 4) เท้าคาง: ระยะมือ→คาง ÷ ความกว้างไหล่
  const mouthOk = vis(lm[LM.MOUTH_LEFT]) > 0.5 && vis(lm[LM.MOUTH_RIGHT]) > 0.5 && vis(lm[LM.NOSE]) > 0.5;
  if (mouthOk) {
    const mouth = px(mid(lm[LM.MOUTH_LEFT], lm[LM.MOUTH_RIGHT]));
    const nose = px(lm[LM.NOSE]);
    const chin = { x: mouth.x + (mouth.x - nose.x), y: mouth.y + (mouth.y - nose.y) };
    m.chin = { x: chin.x / width, y: chin.y / height };
    let best = Infinity;
    for (const idx of [LM.LEFT_WRIST, LM.LEFT_INDEX, LM.RIGHT_WRIST, LM.RIGHT_INDEX]) {
      const p = lm[idx];
      if (vis(p) > 0.5) best = Math.min(best, dist2(px(p), chin));
    }
    m.handToChin = Number.isFinite(best) ? best / shoulderWidthPx : null;
  }

  // ── 5) ข้อมูลจากใบหน้า (Face Landmarker)
  m.face = !!face;
  if (face) {
    m.headPitch = face.pitch;
    m.headYaw = face.yaw;
    m.headRoll = face.roll;
    m.gazeDown = face.gazeDown;
    m.distanceCm = face.distanceCm;
    // สัดส่วนร่างกายตัวเอง: ความกว้างไหล่ ÷ ความกว้างหน้า (ไม่ขึ้นกับระยะห่างกล้อง)
    // ลดลงเมื่อห่อไหล่/ทรุดตัว เพราะไหล่ม้วนเข้าหาแนวกลาง
    if (face.faceWidthCorrected > 0) m.shoulderFaceRatio = shoulderWidthPx / face.faceWidthCorrected;
    if (face.distanceCm && face.focalPx) m.shoulderWidthCm = (shoulderWidthPx * face.distanceCm) / face.focalPx;
  }

  return m;
}

/**
 * มุมกล้องด้านข้าง (แนว sagittal ตั้งฉากกับผู้ใช้): วัดมุมหู–ไหล่จากภาพ 2 มิติโดยตรง ไม่ต้องอาศัยความลึก
 *
 *   cvaDeg = มุมระหว่างแนวราบ (ทิศที่หน้าหันไป) กับเส้นจากไหล่ไปหู
 *            ~90° = หูอยู่เหนือไหล่พอดี · ยิ่งน้อย = ศีรษะยื่นไปหน้ามาก · >90° = หูอยู่หลังไหล่
 *
 * หมายเหตุสำคัญ: CVA ตามนิยามทางคลินิกใช้ "ติ่งหู (tragus) – C7" แต่ Pose ไม่มีจุด C7
 * จึงใช้ "หู – ไหล่ (ใกล้ acromion)" แทน ค่าจะสูงกว่า CVA จริงอย่างเป็นระบบ (C7 อยู่หลังไหล่)
 * → ต้องตรวจสอบกับภาพถ่ายด้านข้างก่อนใช้เป็นผลลัพธ์ (ดู docs/RESEARCH.md)
 */
export function computeSideMetrics(lm, frame) {
  const { width, height } = frame;
  const px = (p) => ({ x: p.x * width, y: p.y * height });
  const sideScore = (ear, sh) => vis(lm[ear]) + vis(lm[sh]);
  const left = sideScore(LM.LEFT_EAR, LM.LEFT_SHOULDER);
  const right = sideScore(LM.RIGHT_EAR, LM.RIGHT_SHOULDER);
  const useLeft = left >= right;
  const earI = useLeft ? LM.LEFT_EAR : LM.RIGHT_EAR;
  const shI = useLeft ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER;
  if (vis(lm[earI]) < 0.5 || vis(lm[shI]) < 0.5) return { valid: false, view: 'side', reason: 'side-landmarks' };

  const ear = px(lm[earI]);
  const sh = px(lm[shI]);
  const nose = vis(lm[LM.NOSE]) > 0.3 ? px(lm[LM.NOSE]) : null;
  // ทิศที่หน้าหันไปในภาพ: จมูกอยู่ทางไหนของหู (ไม่ขึ้นกับการกลับภาพ)
  const facing = nose ? Math.sign(nose.x - ear.x) || 1 : 1;
  const up = sh.y - ear.y;                      // หูสูงกว่าไหล่ = บวก
  const forward = (ear.x - sh.x) * facing;      // หูอยู่หน้าไหล่ = บวก
  const earShoulderPx = Math.hypot(ear.x - sh.x, ear.y - sh.y);
  if (earShoulderPx < 1 || up <= 0) return { valid: false, view: 'side', reason: 'side-geometry' };

  const cvaDeg = Math.atan2(up, forward) * DEG;
  return {
    valid: true,
    view: 'side',
    side: useLeft ? 'left' : 'right',
    facing,
    cvaDeg,
    cvaSource: 'side2d',
    neckAngle: 90 - cvaDeg,          // ให้ตรรกะเดิม (มุมจากแนวดิ่ง) ใช้ต่อได้
    headForwardRatio: forward / earShoulderPx,
    shoulderTilt: null,              // มุมข้างมองไหล่เอียงไม่ได้ — ต้องใช้กล้องหน้า
    earSide: useLeft ? 'left' : 'right',
    earPx: ear,
    shoulderPx: sh,
    // ใช้ระยะหู–ไหล่เป็น "ขนาดตัว" แทนความกว้างไหล่ (ใช้ normalize การเคลื่อนไหว/การล็อกคน)
    shoulderWidthPx: earShoulderPx,
    shoulderWidthNorm: earShoulderPx / width,
    shoulderMidPx: sh,
    face: false,
    hipsVisible: false,
  };
}

/** ค่าที่ใช้บันทึกเป็นตัวอย่างสำหรับปรับเทียบ/ประวัติ */
export const VALUE_KEYS = ['neckAngle', 'headForwardCm', 'headPitch', 'trunkAngle', 'shoulderFaceRatio', 'shoulderTilt', 'headYaw', 'cvaDeg'];

export function metricValues(m) {
  const out = {};
  for (const k of VALUE_KEYS) out[k] = Number.isFinite(m[k]) ? m[k] : null;
  return out;
}

// ─────────────────────────────────────────────────────────────
// ระยะเบี่ยงจากท่าปกติ
// ─────────────────────────────────────────────────────────────

export function deviation(value, spec) {
  if (!Number.isFinite(value) || !Number.isFinite(spec?.base)) return null;
  switch (spec.mode) {
    case 'up': return value - spec.base;
    case 'abs': return Math.abs(value - spec.base);
    case 'downPct': return spec.base > 0 ? ((spec.base - value) / spec.base) * 100 : null;
    default: return null;
  }
}

/**
 * แปลงค่าดิบเป็นรายการประเมิน (ยังไม่มีสถานะ — scoring.js จะใส่ด้วย hysteresis)
 * @param {object} m ผลจาก computeMetrics
 * @param {object} profile โปรไฟล์ (profile.js)
 * @param {{headWeightKg:number, loadPerInchKg:number}} biomech
 */
export function buildItems(m, profile, biomech) {
  const P = profile.metrics;
  const item = (key, specKey = key) => {
    const s = P[specKey];
    const value = m[s.valueKey];
    const dev = deviation(value, s);
    return { key, specKey, value, dev, base: s.base, warn: s.warn, bad: s.bad, mode: s.mode, available: dev != null };
  };

  const items = {
    neck: item('neck'),
    forward: item('forward'),
    pitch: item('pitch'),
    trunk: item('trunk'),
    tilt: item('tilt'),
  };

  // ศีรษะยื่นเทียบท่าปกติ → ภาระคอ (5 กก. + 4.5 กก./นิ้ว)
  if (items.forward.available) {
    const inches = Math.max(0, items.forward.dev) / 2.54;
    items.forward.load = biomech.headWeightKg + biomech.loadPerInchKg * inches;
  }

  // ไม่เห็นสะโพก → ใช้สัดส่วนไหล่/หน้า (ไหล่ห่อ/ทรุดตัว) แทน
  if (!items.trunk.available) {
    const slump = item('trunk', 'slump');
    if (slump.available) items.trunk = { ...slump, source: 'slump' };
  }

  // เท้าคาง: dev = เกณฑ์ ÷ ระยะ (≥ 1 แปลว่าใกล้เกินเกณฑ์)
  items.chin = m.handToChin != null
    ? { key: 'chin', specKey: 'chin', value: m.handToChin, dev: profile.chinRestMax / Math.max(m.handToChin, 1e-3), warn: 1, bad: 1, available: true }
    : { key: 'chin', specKey: 'chin', value: null, dev: null, available: false };

  // แค่เหลือบตามองลง (มุมศีรษะไม่เปลี่ยน) → ระบุไว้ให้ UI แสดงว่าไม่นับ
  items.pitch.gazeDown = m.gazeDown;

  return items;
}
