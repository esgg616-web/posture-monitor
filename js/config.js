// ─────────────────────────────────────────────────────────────
// config.js — ค่าคงที่ทั้งหมดของแอป (ปรับจูนได้ที่ไฟล์นี้ไฟล์เดียว)
// ─────────────────────────────────────────────────────────────

export const MP_VERSION = '0.10.14';
export const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
export const VISION_BUNDLE_URL = `${MP_BASE}/vision_bundle.mjs`;
export const WASM_PATH = `${MP_BASE}/wasm`;

export const POSE_MODEL_URLS = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
};
export const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// ความละเอียดกล้อง (สูงสุด 720p)
export const CAMERA = {
  ideal: { width: 1280, height: 720 },
  fallback: { width: 640, height: 480 },
  frameRate: 30,
};

// ── One Euro Filter ──
// 2D = normalized (0–1), world = เมตร, angle = องศา
export const FILTER_2D = { minCutoff: 1.0, beta: 0.4, dCutoff: 1.0 };
export const FILTER_WORLD = { minCutoff: 0.8, beta: 0.4, dCutoff: 1.0 };
export const FILTER_FACE = { minCutoff: 1.2, beta: 0.3, dCutoff: 1.0 };
export const FILTER_ANGLE = { minCutoff: 0.8, beta: 0.02, dCutoff: 1.0 };

// ── Face Landmarker ──
export const FACE = {
  irisMm: 11.7,              // เส้นผ่านศูนย์กลางม่านตามนุษย์ (ค่อนข้างคงที่ทุกคน)
  hfovDesktop: 62,           // มุมมองแนวนอนของเว็บแคมทั่วไป (องศา) ใช้ประมาณ focal length
  hfovMobile: 70,            // กล้องหน้ามือถือ
  everyNFramesDesktop: 1,    // รัน Face Landmarker ทุกกี่เฟรม
  everyNFramesMobile: 2,
  maxAgeMs: 300,             // ผลใบหน้าเก่ากว่านี้ถือว่าใช้ไม่ได้
  gazeDownThreshold: 0.45,   // blendshape eyeLookDown เฉลี่ย ≥ ค่านี้ = เหลือบตาลง
  minDistanceCm: 35,
  maxDistanceCm: 160,
};

// ชีวกลศาสตร์ — ภาระคอเป็น "ค่าประมาณจากแบบจำลอง" (กฎคร่าว ๆ: ศีรษะยื่น 1 นิ้ว ≈ ภาระเพิ่ม ~10 ปอนด์)
// ไม่ได้วัดแรงจริง ใช้เพื่อสื่อสาร/เปรียบเทียบภายในบุคคลเท่านั้น ห้ามใช้เป็นตัวแปรผลลัพธ์ในงานวิจัย
export const BIOMECH = {
  headWeightKg: 5,        // น้ำหนักศีรษะในท่าตรง (ค่าประมาณ)
  loadPerInchKg: 4.5,     // ภาระเพิ่ม ~4.5 กก. ต่อศีรษะยื่น 1 นิ้ว (ค่าประมาณจากแบบจำลอง)
};

// ── สเปกตัวชี้วัด (ค่าเริ่มต้นก่อนปรับเทียบ) ──
// mode: 'up'      → dev = value − base        (ยิ่งมากยิ่งแย่)
//       'abs'     → dev = |value − base|      (เบี่ยงข้างไหนก็แย่)
//       'downPct' → dev = (base − value)/base × 100  (ลดลงกี่ % จากฐาน)
// warn/bad = ระยะเบี่ยงจากฐาน · base = null แปลว่าต้องเรียนรู้จากผู้ใช้ก่อนจึงใช้ได้
export const METRIC_SPECS = {
  neck:    { valueKey: 'neckAngle',         mode: 'up',      base: 5,    warn: 15, bad: 25, minWarn: 5, label: 'มุมคอ (คอยื่น)', unit: '°' },
  forward: { valueKey: 'headForwardCm',     mode: 'up',      base: 0,    warn: 5,  bad: 8,  minWarn: 2, label: 'ศีรษะยื่นไปหน้า', unit: ' ซม.' },
  pitch:   { valueKey: 'headPitch',         mode: 'up',      base: null, warn: 15, bad: 25, minWarn: 6, label: 'ก้มศีรษะ', unit: '°' },
  trunk:   { valueKey: 'trunkAngle',        mode: 'up',      base: 3,    warn: 9,  bad: 19, minWarn: 4, label: 'ลำตัวเอนไปหน้า', unit: '°' },
  slump:   { valueKey: 'shoulderFaceRatio', mode: 'downPct', base: null, warn: 8,  bad: 14, minWarn: 4, label: 'ไหล่ห่อ/ทรุดตัว', unit: '%' },
  tilt:    { valueKey: 'shoulderTilt',      mode: 'abs',     base: 0,    warn: 4,  bad: 7,  minWarn: 2, label: 'ไหล่เอียง', unit: '°' },
};
export const CHIN = { restMax: 0.4 };   // ระยะมือ–คาง (หน่วย = ความกว้างไหล่)

// น้ำหนักแต่ละตัวชี้วัดในความรุนแรงรวม
export const SCORE_WEIGHTS = { neck: 25, forward: 10, pitch: 20, trunk: 15, tilt: 12, chin: 18 };

// Hysteresis: ต้องกลับมาต่ำกว่าเกณฑ์ − (ratio × warn) จึงจะคืนสถานะ
export const HYSTERESIS = { ratio: 0.2 };

// ระบบสะสมภาระท่าเสีย (0–100%)
export const FATIGUE = {
  fullSec: 40,          // ท่าแย่สุด (severity 1) จะสะสมเต็มใน ~40 วิ · ท่าแย่เล็กน้อยจะช้ากว่าตามสัดส่วน
  recoverFullSec: 60,   // กลับมานั่งดี ภาระ 100% ลดจนหมดใน ~60 วิ
  graceSec: 3,          // หลุดท่าทั่วไป อนุโลมก่อนเริ่มสะสม
  writingGraceSec: 8,   // ก้มจด/ก้มอ่านสั้น ๆ อนุโลมนานกว่า
  alertResetTo: 70,     // หลังเตือนแล้วลดภาระเหลือเท่านี้ (ถ้ายังนั่งแย่จะเตือนซ้ำหลัง cooldown)
  rearmBelow: 50,       // สถานะ "เตือนอยู่" จะหายเมื่อภาระต่ำกว่าค่านี้ (hysteresis ของการเตือน)
  cooldownSec: 45,
  maxDt: 0.5,
};

// แยกบริบทการเคลื่อนไหว
export const CONTEXT = {
  movingSpeed: 0.8,     // ความกว้างไหล่/วินาที
  turnYawDeg: 25,       // หันศีรษะเกินเท่านี้จากท่าปกติ = หันหัว
  reachRatio: 1.3,      // ข้อมือห่างแนวกลางลำตัวเกิน 1.3 เท่าความกว้างไหล่ = เอื้อม
};

// ปรับเทียบ 2 ท่า
export const CALIBRATION = {
  prepSec: 2, captureSec: 3, minSamples: 10, sampleIntervalMs: 100,
  sepFactorMin: 1.5,    // สองท่าต้องต่างกัน ≥ minWarn × ค่านี้ จึงใช้เกณฑ์เฉพาะบุคคล
  warnFrac: 0.5,        // เกณฑ์เริ่มเตือน = จุดกึ่งกลางระหว่างสองท่า
  badFrac: 0.85,
};

// เรียนรู้ท่าปกติอัตโนมัติ
export const AUTO_CAL = { windowSec: 120, minSamples: 40, minSpanSec: 25, sampleIntervalMs: 500 };

// ตรวจกล้องขยับ + ปรับฐานใหม่
export const CAMERA_SHIFT = {
  windowSec: 0.25,      // เทียบตำแหน่งกับเมื่อ ~0.25 วิ ก่อน
  minMove: 0.3,         // เลื่อนรวมอย่างน้อย 0.3 เท่าความกว้างไหล่
  coherence: 0.9,       // |เวกเตอร์เฉลี่ย| / ค่าเฉลี่ย |เวกเตอร์| (1 = ไปทางเดียวกันหมด)
  minAligned: 0.6,      // ทุกจุดต้องเลื่อนตามทิศรวมอย่างน้อย 60%
  cooldownSec: 3,
  preWindowSec: 3, preGapSec: 0.35,
  settleDelaySec: 0.6, settleSec: 2, timeoutSec: 8,
};
export const CAMERA_BUTTON = { stillSec: 0.5, captureSec: 1, timeoutSec: 15 };

// ปุ่ม "เตือนผิด"
export const FALSE_ALARM = { factor: 1.15, chinFactor: 0.85, maxFactorFromDefault: 3 };

export const STORAGE_KEY = 'posture-monitor.profile.v2';
export const LIGHT_CHECK_MS = 1000;

// ─────────────────────────────────────────────────────────────
// เฟส 3–4
// ─────────────────────────────────────────────────────────────

// ล็อกเป้าหมายเมื่อมีหลายคนในภาพ
export const TRACKING = {
  numPoses: 3,          // ตรวจได้สูงสุด 3 คน แล้วเลือกคนเดิม
  numFaces: 2,
  maxJump: 0.35,        // ศูนย์กลางเลื่อนเกินนี้ (สัดส่วนภาพ) ในเฟรมเดียว = ไม่ใช่คนเดิม
  lostSec: 2,           // หาคนเดิมไม่เจอนานกว่านี้ → ล็อกคนใหม่ (คนที่ใหญ่/ใกล้กล้องที่สุด)
  faceMatchMax: 0.12,   // จมูกจาก Face กับ Pose ต้องห่างไม่เกินนี้
};

// ตรวจภาพนิ่งที่ไม่ใช่คนจริง (Anti-cheating)
export const LIVENESS = {
  windowSec: 12,        // ดูการเคลื่อนไหวย้อนหลัง
  binSec: 1,            // เฉลี่ยเป็นช่วงละ 1 วิ เพื่อตัด jitter ของโมเดลออก เหลือแต่การโยกตัวจริง
  evalEveryMs: 500,
  minStd: 0.004,        // ส่วนเบี่ยงเบนของตำแหน่ง ÷ ความกว้างไหล่ ต่ำกว่านี้ = นิ่งผิดปกติ
  recoverStd: 0.006,    // ต้องขยับมากกว่านี้จึงยกเลิกสถานะ (hysteresis)
  stillSec: 15,         // นิ่งผิดปกติต่อเนื่อง…
  blinkThreshold: 0.5,  // …และไม่กะพริบตาเลย…
  blinkTimeoutSec: 20,  // …นานเท่านี้ → สงสัยว่าเป็นภาพนิ่ง
  noFaceStillSec: 30,   // ถ้าไม่มีข้อมูลใบหน้า ใช้การนิ่งอย่างเดียวแต่รอนานกว่า
};

// การแจ้งเตือน
export const ALERTS = {
  escalateWithinSec: 600,  // เตือนซ้ำภายใน 10 นาที → เพิ่มระดับ
  resetAfterSec: 900,      // ไม่มีการเตือน 15 นาที → กลับระดับแรก
};
export const BREAK = { absentResetSec: 60, snoozeMinutes: 10 };
export const ADAPTIVE_FPS = { stableSec: 8, desktopLow: 10, mobileLow: 6 };

// ค่าตั้งต้นของการตั้งค่าผู้ใช้
export const DEFAULT_SETTINGS = {
  mode: 'chair',
  disabledMetrics: [],
  sound: false,
  quietEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  maxAlertsPerHour: 6,
  breakEnabled: true,
  breakMinutes: 40,
  adaptiveFps: true,
  wakeLock: true,
};

export const RISK = { mediumAt: 20, highAt: 40 };

export const SETTINGS_KEY = 'posture-monitor.settings.v1';
export const SESSIONS_KEY = 'posture-monitor.sessions.v1';
export const PRIVACY_KEY = 'posture-monitor.privacy-ack.v1';
export const THEME_KEY = 'posture-monitor.theme';
export const MAX_SAVED_SESSIONS = 20;
