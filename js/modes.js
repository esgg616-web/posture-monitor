// modes.js — โหมดการใช้งาน: เก้าอี้ทำงาน / อ่านบนเตียง-นั่งพื้น / Accessibility

export const MODES = {
  chair: {
    id: 'chair',
    label: 'นั่งเก้าอี้ทำงาน',
    desc: 'ใช้เกณฑ์มาตรฐานและค่าจากการปรับเทียบ 2 ท่า',
    scale: {},
    chinScale: 1,
    writingGraceSec: null,     // ใช้ค่าใน config
    standardFilter: true,      // Auto-calibrate เก็บเฉพาะท่าที่ผ่านเกณฑ์มาตรฐาน
    scoring: 'standard',
    allowDisable: false,
  },
  bed: {
    id: 'bed',
    label: 'อ่านบนเตียง / นั่งพื้น',
    desc: 'ผ่อนเกณฑ์หลังค่อมและการก้มอ่าน รองรับการเอนหลังและมองไม่เห็นสะโพก',
    // คูณเกณฑ์ warn/bad — ยิ่งมากยิ่งผ่อน
    scale: { trunk: 1.8, slump: 1.6, pitch: 1.3, neck: 1.2, forward: 1.2, tilt: 1.3 },
    chinScale: 0.85,           // วางมือใกล้หน้าตอนอ่านหนังสือบ่อยกว่า
    writingGraceSec: 15,       // ก้มอ่าน/ก้มจดบนตัก อนุโลมนานขึ้น
    standardFilter: true,
    scoring: 'standard',
    allowDisable: false,
  },
  accessibility: {
    id: 'accessibility',
    label: 'Accessibility (กระดูกสันหลังคด / วีลแชร์)',
    desc: 'เลือกปิดการตรวจบางข้อได้ และวัดผลเทียบกับค่าเริ่มต้นของตัวเองแทนเกณฑ์มาตรฐาน',
    scale: { neck: 1.3, pitch: 1.3, forward: 1.3, trunk: 1.3, slump: 1.3, tilt: 1.5 },
    chinScale: 1,
    writingGraceSec: null,
    standardFilter: false,     // ท่าปกติของแต่ละคนไม่จำเป็นต้องผ่านเกณฑ์มาตรฐาน
    scoring: 'progress',
    allowDisable: true,
  },
};

export const DISABLEABLE_METRICS = [
  { key: 'neck', label: 'มุมคอ (คอยื่น)' },
  { key: 'pitch', label: 'ก้มศีรษะ' },
  { key: 'forward', label: 'ศีรษะยื่นไปหน้า' },
  { key: 'trunk', label: 'หลังค่อม / ไหล่ห่อ' },
  { key: 'tilt', label: 'ไหล่เอียง' },
  { key: 'chin', label: 'ท่าเท้าคาง' },
];

export const getMode = (id) => MODES[id] ?? MODES.chair;

/** โปรไฟล์ที่ใช้จริงตามโหมด (ฐานคงเดิม เกณฑ์ขยายตามโหมด) — ไม่แก้โปรไฟล์ที่บันทึกไว้ */
export function effectiveProfile(profile, settings) {
  const mode = getMode(settings.mode);
  const p = JSON.parse(JSON.stringify(profile));
  for (const [k, s] of Object.entries(p.metrics)) {
    const f = mode.scale[k] ?? 1;
    s.warn *= f;
    s.bad *= f;
  }
  p.chinRestMax *= mode.chinScale;
  return p;
}

/** ตัวชี้วัดที่ถูกปิด (เฉพาะโหมดที่อนุญาต) */
export function disabledSet(settings) {
  return getMode(settings.mode).allowDisable ? new Set(settings.disabledMetrics) : new Set();
}

/** ปิดรายการที่ผู้ใช้เลือกปิด — ต้องทำก่อน HysteresisGrader.apply */
export function applyDisabled(items, settings) {
  const off = disabledSet(settings);
  for (const k of off) {
    if (items[k]) items[k] = { ...items[k], available: false, disabled: true };
  }
  return items;
}
