// main.js — จุดเริ่มต้นแอป
// กล้อง → Pose(หลายคน) + Face → ล็อกเป้าหมาย → กรองสัญญาณ → ตัวชี้วัด → ตรวจคนจริง → โหมด/โปรไฟล์
//   → Hysteresis → ภาระสะสม → แจ้งเตือน (ไล่ระดับ/จำกัด/Quiet Hours) + เตือนพัก → สถิติเซสชัน → รายงาน
import {
  FILTER_2D, FILTER_WORLD, FILTER_FACE, FILTER_ANGLE, BIOMECH, FACE, METRIC_SPECS, SCORE_WEIGHTS,
  HYSTERESIS, FATIGUE, CONTEXT, CALIBRATION, AUTO_CAL, CAMERA_SHIFT, CAMERA_BUTTON, LIGHT_CHECK_MS,
  TRACKING, LIVENESS, ALERTS, BREAK, ADAPTIVE_FPS,
} from './config.js';
import { detectDevice } from './device.js';
import { startCamera, listCameras, cameraErrorMessage } from './camera.js';
import { createPoseEngine } from './pose-engine.js';
import { createFaceEngine } from './face-engine.js';
import { LandmarkSmoother, SubsetSmoother, ScalarSmoother } from './one-euro.js';
import { computeMetrics, metricValues, buildItems } from './metrics.js';
import { computeFaceMetrics, FACE_KEY_INDICES } from './head-pose.js';
import { LightMeter, assessQuality, MotionTracker } from './quality.js';
import { HysteresisGrader, severityOf, isWritingPose, FatigueAccumulator } from './scoring.js';
import { classifyContext, CONTEXT_TEXT } from './context.js';
import {
  defaultProfile, loadProfile, saveProfile, clearProfile, summarize,
  profileFromTwoPoints, applyBaseline, rebaseByOffset, relaxProfile,
} from './profile.js';
import { Capture, AutoCalibrator, CameraShiftDetector, MetricHistory } from './calibration.js';
import { getMode, effectiveProfile, applyDisabled } from './modes.js';
import { TargetLocker, matchFace } from './tracking.js';
import { LivenessDetector } from './anti-cheat.js';
import { AlertManager, BreakTimer, inQuietHours, ALERT_LEVELS } from './notify.js';
import { AdaptiveFps, WakeLockManager } from './power.js';
import { SessionStats } from './session.js';
import { buildReport, loadSessions, saveSession, previousSession, ISSUE_LABELS } from './report.js';
import {
  loadSettings, saveSettings, sanitizeSettings, hasPrivacyAck, setPrivacyAck, clearAllStoredData,
} from './settings.js';
import {
  EvalRecorder, buildProtocol, protocolDuration, aggregate, saveTrial, loadTrials, clearTrials,
  summaryCSV, confusionCSV, logCSV, LABEL_TEXT,
} from './evaluation.js';
import { EvalUI } from './eval-ui.js';
import { ThemeController } from './theme.js';
import { Overlay } from './overlay.js';
import { UI } from './ui.js';

const video = document.getElementById('video');
const ui = new UI();
const evalUi = new EvalUI();
const theme = new ThemeController();
const overlay = new Overlay(document.getElementById('overlay'));
const device = detectDevice();
const lowFps = device.isMobile ? ADAPTIVE_FPS.mobileLow : ADAPTIVE_FPS.desktopLow;

const state = {
  poseEngine: null,
  faceEngine: null,
  camera: null,
  running: false,
  mirror: true,
  frameIdx: 0,
  lastProcess: 0,
  lastT: null,
  lastLight: 0,
  light: null,
  lightMeter: null,
  targetFps: device.targetFps,

  smooth2d: new LandmarkSmoother(FILTER_2D),
  smoothWorld: new LandmarkSmoother(FILTER_WORLD),
  smoothFace: new SubsetSmoother(FILTER_FACE, FACE_KEY_INDICES),
  smoothAngles: new ScalarSmoother(FILTER_ANGLE, ['pitch', 'yaw', 'roll', 'gazeDown', 'distanceCm', 'faceWidthCorrected']),
  face: null,
  faceAt: -Infinity,
  yawEma: null,
  motion: new MotionTracker(),

  settings: loadSettings(),
  profile: loadProfile() ?? defaultProfile(),
  eff: null,           // โปรไฟล์ที่ใช้จริงตามโหมด
  grader: new HysteresisGrader(HYSTERESIS.ratio),
  fatigue: new FatigueAccumulator(FATIGUE),
  shift: new CameraShiftDetector(CAMERA_SHIFT),
  history: new MetricHistory(CAMERA_SHIFT.preWindowSec + 1),
  auto: new AutoCalibrator(AUTO_CAL),
  locker: new TargetLocker(TRACKING),
  liveness: new LivenessDetector(LIVENESS),
  alerts: new AlertManager(ALERTS),
  breakTimer: new BreakTimer(BREAK),
  adaptive: new AdaptiveFps({ high: device.targetFps, low: Math.min(lowFps, device.targetFps), stableSec: ADAPTIVE_FPS.stableSec }),
  wakeLock: new WakeLockManager(),
  stats: new SessionStats(),

  task: null,          // {type:'manual'|'camera'|'rebase', capture, ...}
  calib: { phase: null, good: null, bad: null, proposal: null, changed: [], error: '' },
  lastCalibRender: 0,

  currentFlagged: [],
  lastAlertKeys: [],
  scoreEma: null,
  fps: { frames: 0, since: performance.now() },
  audio: null,
  lastReport: null,
  latest: null,

  // โหมดทดสอบความแม่นยำ
  evalRec: new EvalRecorder({ transitionSec: 3 }),
  evalRun: null,       // {mode, steps, idx, stepStart, total, startT}
  evalTrials: loadTrials(),
  evalLastUi: 0,
};
state.eff = effectiveProfile(state.profile, state.settings);

const nowSec = () => performance.now() / 1000;

// ───────────────────────── เริ่ม / จบเซสชัน ─────────────────────────

async function start() {
  if (!ui.el.chkPrivacy.checked) return;
  setPrivacyAck(true);
  ui.setBusy(true);
  try {
    state.audio ??= new (window.AudioContext || window.webkitAudioContext)();

    ui.setStartStatus('กำลังขออนุญาตใช้กล้อง…');
    const posePromise = state.poseEngine
      ? Promise.resolve(state.poseEngine)
      : createPoseEngine({ variant: device.variant, onStatus: (s) => ui.setStartStatus(s) });
    posePromise.catch(() => {});

    await openCamera();
    state.poseEngine = await posePromise;
    ui.setModelBadge(state.poseEngine.variant, state.poseEngine.delegate);

    if (device.faceEnabled && !state.faceEngine) {
      try {
        state.faceEngine = await createFaceEngine({ onStatus: (s) => ui.setStartStatus(s) });
        ui.setFaceBadge(`ใบหน้า · ${state.faceEngine.delegate}`);
      } catch (err) {
        console.warn('[face] โหลดไม่สำเร็จ ใช้ Pose อย่างเดียว:', err);
        ui.setFaceBadge('ใบหน้า: ปิด');
      }
    } else if (!device.faceEnabled) {
      ui.setFaceBadge('ใบหน้า: ปิด');
    }

    state.lightMeter ??= new LightMeter();
    resetTracking();
    state.fatigue.reset();
    state.alerts.reset();
    state.breakTimer.reset();
    state.liveness.reset();
    state.locker.reset();
    state.adaptive.reset();
    state.stats.reset({ mode: state.settings.mode });
    state.scoreEma = null;
    state.running = true;
    ui.showStart(false);
    ui.setRunning(true);
    ui.setSummary('idle', 'กำลังวิเคราะห์ท่าทาง…');

    maybeStartAuto();
    ui.setProfileStatus(state.profile);
    if (state.settings.wakeLock) state.wakeLock.enable();

    scheduleNext();
    refreshOfflineStatus();
  } catch (err) {
    console.error(err);
    const msg = err?.isCamera
      ? cameraErrorMessage(err)
      : `โหลดโมเดลไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตในการเปิดครั้งแรก (${err?.message ?? err})`;
    state.camera?.stop();
    state.camera = null;
    ui.showStart(true, { status: msg, isError: true, buttonText: 'ลองอีกครั้ง' });
  } finally {
    ui.setBusy(false);
  }
}

/** เรียนรู้ท่าปกติอัตโนมัติ: เมื่อยังไม่ได้ปรับเทียบเอง */
function maybeStartAuto() {
  if (state.profile.source !== 'manual') state.auto.start(nowSec());
}

async function openCamera(deviceId = null) {
  state.camera?.stop();
  try {
    state.camera = await startCamera(video, { deviceId });
  } catch (err) {
    err.isCamera = true;
    throw err;
  }
  ui.setStageAspect(state.camera.width, state.camera.height);
  overlay.resize(state.camera.width, state.camera.height);

  const isRear = state.camera.facingMode === 'environment';
  state.mirror = !isRear;
  ui.el.chkMirror.checked = state.mirror;
  ui.setMirror(state.mirror);

  ui.populateCameras(await listCameras(), state.camera.deviceId);
}

function stopCamera() {
  if (state.evalRun) finishEval();
  state.running = false;
  state.camera?.stop();
  state.camera = null;
  state.task = null;
  state.auto.stop();
  state.wakeLock.disable();
  closeCalibration();
  overlay.clear();
  ui.setRunning(false);
  ui.setConfidence('idle', 0);
  ui.setMoving(null);
  ui.setDistance(null);
  ui.setLearning(null);
  ui.setPeople(0);
  ui.setSeated(0, false);
  ui.setFatigue(null);
  ui.setScoreNow(null);
  ui.updateMetrics(null);
}

/** จบเซสชัน → ปิดกล้อง → สร้างรายงาน → บันทึกสรุป (ตัวเลข) → แสดงผล */
function endSession() {
  if (!state.running) return;
  stopCamera();
  const summary = state.stats.summary();
  const sessions = loadSessions();
  const report = buildReport(summary, { previous: previousSession(sessions, summary.mode) });
  saveSession(report);
  state.lastReport = report;
  ui.renderReport(report);
  ui.setSummary('idle', 'จบเซสชันแล้ว — ดูสรุปผลหรือเริ่มเซสชันใหม่');
  ui.showStart(true, { buttonText: 'เริ่มเซสชันใหม่' });
  ui.el.reportDialog.showModal();
}

function resetTracking() {
  state.smooth2d.reset();
  state.smoothWorld.reset();
  state.smoothFace.reset();
  state.smoothAngles.reset();
  state.motion.reset();
  state.shift.reset();
  state.face = null;
  state.yawEma = null;
  state.lastT = null;
}

// ───────────────────────── ลูปประมวลผล ─────────────────────────

function scheduleNext() {
  if (!state.running) return;
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) video.requestVideoFrameCallback(tick);
  else requestAnimationFrame(tick);
}

function tick() {
  if (!state.running) return;
  const now = performance.now();
  if (now - state.lastProcess >= 1000 / state.targetFps - 2) {
    state.lastProcess = now;
    try {
      processFrame(now);
    } catch (err) {
      console.error('[frame]', err);
    }
  }
  scheduleNext();
}

function processFrame(now) {
  if (video.readyState < 2 || !state.poseEngine) return;
  const frame = { width: video.videoWidth, height: video.videoHeight };
  const aspect = frame.width / frame.height;
  overlay.resize(frame.width, frame.height);
  const t = now / 1000;
  const dt = state.lastT == null ? 0 : Math.min(t - state.lastT, 2);
  state.lastT = t;
  const s = state.settings;
  const mode = getMode(s.mode);

  if (now - state.lastLight > LIGHT_CHECK_MS) {
    state.lastLight = now;
    state.light = state.lightMeter.measure(video);
  }

  // ── ตรวจทุกคน แล้วล็อกคนเดิม ──
  const people = state.poseEngine.detect(video, now);
  const idx = state.locker.select(people.map((p) => p.landmarks), t);
  const res = idx >= 0 ? people[idx] : null;
  ui.setPeople(people.length, idx >= 0);
  runFace(now, t, frame, res);
  countFps(now);

  // ── จับเวลานั่งต่อเนื่อง (Ergonomics Break) ──
  const br = state.breakTimer.update({ present: !!res, dt, breakMinutes: s.breakMinutes });
  ui.setSeated(br.seatedSec, s.breakEnabled);
  if (s.breakEnabled && br.remind) deliverBreak();
  if (br.tookBreak) {
    state.stats.noteBreakTaken();
    ui.toast('ยินดีต้อนรับกลับ — เริ่มนับเวลานั่งใหม่แล้ว');
  }

  if (!res) {
    state.smooth2d.reset();
    state.smoothWorld.reset();
    state.motion.reset();
    state.liveness.reset();
    overlay.clear();
    const fat = state.fatigue.update({ severity: 0, paused: true, dt, now: t });
    state.stats.add(dt, { kind: 'absent' });
    ui.setConfidence('none', 0);
    ui.setMoving(null);
    ui.setDistance(null);
    ui.updateMetrics(null);
    ui.setFatigue(fat);
    ui.setSummary('none', people.length ? 'คนในภาพไม่ใช่คนเดิม — รอผู้ใช้กลับมา' : 'ขยับให้เห็นศีรษะและไหล่ในกรอบภาพ');
    tickTask(t, {}, { ok: false, still: false });
    evalFrame(t, dt, { reason: 'absent' });
    setTargetFps(t, false);
    return;
  }

  const lm = state.smooth2d.apply(res.landmarks, t);
  const world = res.world ? state.smoothWorld.apply(res.world, t) : null;
  const face = now - state.faceAt < FACE.maxAgeMs ? state.face : null;

  const m = computeMetrics(lm, world, frame, face);
  const q = assessQuality(lm, state.light, m);
  const speed = m.valid ? state.motion.update(lm, t, m.shoulderWidthNorm) : 0;

  if (Number.isFinite(m.headYaw)) {
    state.yawEma = state.yawEma == null ? m.headYaw : state.yawEma + (m.headYaw - state.yawEma) * Math.min(1, dt / 10);
  }
  const yawBase = state.profile.source === 'default' ? (state.yawEma ?? 0) : state.profile.yawBase;
  const ctx = m.valid ? classifyContext({ speed, m, lm, frame, yawBase }, CONTEXT) : 'moving';
  const ok = m.valid && q.level !== 'poor';
  const still = ctx === 'still';
  const values = metricValues(m);

  // ── คนจริงหรือภาพนิ่ง? (ใช้พิกัดดิบ + การกะพริบตา) ──
  const live = m.valid
    ? state.liveness.update(t, res.landmarks, m.shoulderWidthNorm, aspect, face?.blink ?? null)
    : { live: true };

  // ── กล้องขยับ? ──
  if (m.valid && state.shift.update(res.landmarks, t, aspect) && !state.task) startRebase(t);

  // ── ประวัติ / งานปรับเทียบ / เรียนรู้อัตโนมัติ ──
  if (ok && still && live.live && !state.task) state.history.push(t, values);
  tickTask(t, values, { ok: ok && live.live, still });
  if (!state.task && state.auto.active) {
    state.auto.add(t, values, ok && still && live.live, { standard: mode.standardFilter });
    const r = state.auto.check(t);
    if (r) finishAuto(r);
  }
  ui.setLearning(state.auto.active ? state.auto.progress() : null);
  ui.setMoving(ctx === 'still' ? null : { moving: 'กำลังเคลื่อนไหว', turning: 'หันศีรษะ', reaching: 'เอื้อมหยิบของ' }[ctx]);
  ui.setDistance(m.distanceCm, m.shoulderWidthCm);

  // ── มองไม่ชัด → ไม่ประเมิน ──
  if (!ok) {
    ui.setConfidence(q.level, q.confidence);
    overlay.draw(lm, m, null, { mirror: state.mirror });
    ui.updateMetrics(null);
    ui.setFatigue(state.fatigue.update({ severity: 0, paused: true, dt, now: t }));
    state.stats.add(dt, { kind: 'unclear' });
    evalFrame(t, dt, { reason: 'unclear', values });
    if (!state.task) ui.setSummary('poor', q.reasons.join(' · ') || 'ข้อมูลไม่เพียงพอ');
    setTargetFps(t, false);
    return;
  }

  // ── ภาพนิ่งผิดธรรมชาติ → หยุดนับคะแนน ──
  if (!live.live) {
    ui.setConfidence('notlive', q.confidence);
    overlay.draw(lm, m, null, { mirror: state.mirror });
    ui.updateMetrics(null);
    ui.setFatigue(state.fatigue.update({ severity: 0, paused: true, dt, now: t }));
    state.stats.add(dt, { kind: 'notLive' });
    evalFrame(t, dt, { reason: 'notLive', values });
    if (!state.task) ui.setSummary('notlive', 'ตรวจไม่พบการเคลื่อนไหวจริง (ไม่กะพริบตา/ไม่ขยับเลย) — หยุดนับคะแนนจนกว่าจะพบการเคลื่อนไหว');
    setTargetFps(t, false);
    return;
  }
  ui.setConfidence(q.level, q.confidence);

  // ── ประเมินตามโหมด ──
  const items = state.grader.apply(applyDisabled(buildItems(m, state.eff, BIOMECH), s));
  const severity = severityOf(items, SCORE_WEIGHTS);
  const instant = 100 * (1 - severity);
  state.scoreEma = state.scoreEma == null ? instant : state.scoreEma * 0.9 + instant * 0.1;

  const flagged = Object.values(items).filter((i) => i.status === 'warn' || i.status === 'bad');
  state.currentFlagged = flagged.map((i) => i.specKey);
  const worst = flagged.some((i) => i.status === 'bad') ? 'bad' : flagged.length ? 'warn' : 'good';

  const paused = !still || !!state.task;
  const fat = state.fatigue.update({
    severity, paused, writing: isWritingPose(items), dt, now: t, writingGraceSec: mode.writingGraceSec,
  });
  if (fat.alert) deliverPostureAlert(flagged, t);

  state.stats.add(dt, paused ? { kind: 'paused' } : { kind: 'evaluated', items, worst });
  evalFrame(t, dt, paused ? { reason: 'moving', values } : { items, values, distanceCm: m.distanceCm });

  overlay.draw(lm, m, { items }, { mirror: state.mirror, gazeDownThreshold: FACE.gazeDownThreshold });
  ui.updateMetrics(items, m, { paused });
  ui.setFatigue(fat);
  ui.setScoreNow(state.scoreEma);
  if (!state.task) updateSummary(ctx, fat, flagged, q);

  setTargetFps(t, still && !state.task && worst === 'good' && q.level === 'good');
  state.latest = { t, metrics: m, items, quality: q, speed, ctx, fatigue: fat, live };
}

function runFace(now, t, frame, pose) {
  if (!state.faceEngine) return;
  state.frameIdx++;
  if (state.frameIdx % device.faceEveryN !== 0) return;
  const faces = state.faceEngine.detect(video, now);
  const i = pose ? matchFace(faces, pose.landmarks, TRACKING.faceMatchMax) : -1;
  if (i < 0) {
    state.face = null;
    state.smoothFace.reset();
    state.smoothAngles.reset();
    return;
  }
  const r = faces[i];
  const lmF = state.smoothFace.apply(r.landmarks, t);
  const raw = computeFaceMetrics(lmF, r.matrix, r.blendshapes, frame, { hfovDeg: device.hfovDeg, irisMm: FACE.irisMm });
  state.face = state.smoothAngles.apply(raw, t);
  state.faceAt = now;
}

/** Adaptive FPS: นิ่งในท่าดีต่อเนื่อง → ลด FPS, อย่างอื่น → FPS เต็ม */
function setTargetFps(t, calm) {
  state.targetFps = state.adaptive.update(t, { calm, enabled: state.settings.adaptiveFps });
}

// ───────────────────────── สรุป / เตือน ─────────────────────────

function issuesText(flagged) {
  return flagged.map((i) => (i.source === 'slump' ? 'ไหล่ห่อ' : ISSUE_LABELS[i.key])).join(' · ');
}

function updateSummary(ctx, fat, flagged, q) {
  if (ctx !== 'still') return ui.setSummary('paused', CONTEXT_TEXT[ctx]);
  if (fat.phase === 'grace-writing') {
    return ui.setSummary('grace', `ก้มจด/ก้มอ่านชั่วคราว — อนุโลมอีก ${Math.ceil(fat.graceLeft)} วิ`);
  }
  if (fat.phase === 'grace') {
    return ui.setSummary('grace', `${issuesText(flagged)} — อนุโลมอีก ${Math.ceil(fat.graceLeft)} วิ`);
  }
  if (fat.alarmed && flagged.length) return ui.setSummary('bad', `${issuesText(flagged)} — ถึงเวลาปรับท่าแล้ว`);

  const worst = flagged.some((i) => i.status === 'bad') ? 'bad' : flagged.length ? 'warn' : 'good';
  const progress = getMode(state.settings.mode).scoring === 'progress';
  let text;
  if (worst === 'good') {
    text = fat.phase === 'recovering'
      ? 'ท่าดี — ภาระสะสมกำลังลดลง'
      : progress ? 'อยู่ในช่วงปกติของคุณ — รักษาไว้' : 'ศีรษะตั้งตรงอยู่เหนือไหล่ — รักษาท่านี้ไว้';
  } else {
    text = `${issuesText(flagged)} — กำลังสะสมภาระ ${Math.round(fat.load)}%`;
  }
  if (q.level === 'fair' && q.reasons.length) text += ` (${q.reasons[0]})`;
  ui.setSummary(worst, text);
}

/** เตือนท่านั่ง: ไล่ระดับ ป๊อปอัป → เสียงนุ่ม → เสียงชัด · จำกัดครั้ง/ชม. · เคารพ Quiet Hours */
function deliverPostureAlert(flagged, t) {
  state.lastAlertKeys = flagged.map((i) => i.specKey);
  if (state.evalRun) return; // ระหว่างทดสอบความแม่นยำไม่รบกวนผู้ทดสอบ
  const d = state.alerts.decide(t, new Date(), state.settings);
  state.stats.noteAlert(d.allowed);
  if (!d.allowed) {
    ui.flashAlert(); // อย่างน้อยให้เห็นในแผงสรุป แต่ไม่ป๊อปอัป/ไม่มีเสียง
    return;
  }
  const level = ALERT_LEVELS[d.level].id;
  const advice = 'ลองนั่งตัวตรง ดึงคางเข้าเล็กน้อย ผ่อนไหล่ลง';
  ui.flashAlert();
  ui.toast(`${level === 'popup' ? '' : '⚠ '}ภาระท่าเสียสะสมเต็มแล้ว: ${issuesText(flagged) || 'ปรับท่านั่ง'} — ${advice}`, level === 'clear' ? 9000 : 6000);
  if (state.settings.sound && level === 'soft') chime('soft');
  if (state.settings.sound && level === 'clear') chime('clear');
  if (level === 'clear') navigator.vibrate?.([200, 100, 200]);
}

function deliverBreak() {
  const s = state.settings;
  if (state.evalRun) return;
  if (s.quietEnabled && inQuietHours(new Date(), s.quietStart, s.quietEnd)) return;
  state.stats.noteBreakReminder();
  ui.setSummary('break', `นั่งต่อเนื่องมา ${s.breakMinutes} นาทีแล้ว`);
  ui.toast(`เริ่มเมื่อยแล้ว ลุกเดินสักหน่อยไหม? นั่งต่อเนื่องมา ${s.breakMinutes} นาทีแล้ว — ลุกยืดเส้น 2–3 นาที (ระบบจะนับใหม่เมื่อคุณออกจากกล้อง)`, 10000);
  if (s.sound) chime('soft');
  navigator.vibrate?.(150);
}

function chime(kind) {
  const ctx = state.audio;
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  const t0 = ctx.currentTime;
  const notes = kind === 'clear'
    ? [[0, 988, 0.22, 'square'], [0.2, 784, 0.22, 'square'], [0.4, 988, 0.22, 'square']]
    : [[0, 660, 0.08, 'sine'], [0.22, 880, 0.08, 'sine']];
  for (const [offset, freq, vol, type] of notes) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0 + offset);
    g.gain.exponentialRampToValueAtTime(vol, t0 + offset + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.18);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0 + offset);
    osc.stop(t0 + offset + 0.2);
  }
}

function countFps(now) {
  const f = state.fps;
  f.frames++;
  if (now - f.since >= 1000) {
    ui.setFps((f.frames * 1000) / (now - f.since), state.targetFps);
    f.frames = 0;
    f.since = now;
  }
}

// ───────────────────────── โปรไฟล์ / การตั้งค่า ─────────────────────────

function setProfile(p, { persist = true } = {}) {
  state.profile = p;
  state.eff = effectiveProfile(p, state.settings);
  if (persist) saveProfile(p);
  state.grader.reset();
  ui.setProfileStatus(p);
}

function applySettings(next, { announce = false } = {}) {
  const prev = state.settings;
  state.settings = sanitizeSettings(next);
  saveSettings(state.settings);
  state.eff = effectiveProfile(state.profile, state.settings);
  state.grader.reset();
  ui.populateModes(state.settings.mode);
  ui.el.chkSound.checked = state.settings.sound;

  if (prev.mode !== state.settings.mode) {
    state.fatigue.reset();
    if (state.running) {
      state.stats.mode = state.settings.mode;
      // Accessibility: เรียนรู้ "ค่าเริ่มต้นของตัวเอง" ใหม่โดยไม่บังคับเกณฑ์มาตรฐาน
      if (state.profile.source !== 'manual') state.auto.start(nowSec());
    }
    if (announce) {
      const m = getMode(state.settings.mode);
      ui.toast(`โหมด: ${m.label} — ${m.desc}${m.allowDisable ? ' (เลือกปิดการตรวจบางข้อได้ที่ ⚙︎ ตั้งค่า)' : ''}`, 6000);
    }
  }
  if (state.running && prev.wakeLock !== state.settings.wakeLock) {
    if (state.settings.wakeLock) state.wakeLock.enable(); else state.wakeLock.disable();
  }
}

function finishAuto(r) {
  if (!r.ok) {
    ui.toast('ยังเรียนรู้ท่าปกติไม่ได้ (ช่วงที่นั่งท่าดีและนิ่งยังน้อย) — ใช้เกณฑ์มาตรฐานไปก่อน', 5000);
    return;
  }
  setProfile(applyBaseline(state.profile, r.medians, { source: 'auto' }));
  const progress = getMode(state.settings.mode).scoring === 'progress';
  ui.toast(progress
    ? 'บันทึกค่าเริ่มต้นของคุณแล้ว — จากนี้จะวัดผลเทียบกับค่านี้'
    : 'เรียนรู้ท่าปกติของคุณแล้ว — กด "ปรับเทียบ 2 ท่า" ถ้าต้องการเกณฑ์ที่แม่นยำยิ่งขึ้น', 5000);
}

// ───────────────────────── งานเบื้องหลัง (task) ─────────────────────────

function tickTask(t, values, flags) {
  const task = state.task;
  if (!task) return;
  task.capture.add(t, values, flags);
  const st = task.capture.status(t);

  if (task.type === 'manual') {
    if (t * 1000 - state.lastCalibRender > 100) { state.lastCalibRender = t * 1000; renderCalibration(st); }
    ui.setSummary('calibrating', 'กำลังปรับเทียบ — ทำตามขั้นตอนในการ์ดด้านล่าง');
  } else if (task.type === 'camera') {
    ui.setSummary('camera', st.phase === 'capture'
      ? `กำลังจับท่าปัจจุบันเป็นฐานใหม่ ${Math.round(st.progress * 100)}%`
      : 'นั่งท่าปกติและอยู่นิ่ง ๆ สักครู่…');
  } else if (task.type === 'rebase') {
    ui.setSummary('camera', `ตรวจพบกล้องขยับ — หยุดเตือนและปรับฐานใหม่ ${Math.round(st.progress * 100)}%`);
  }

  if (st.phase === 'done' || st.phase === 'timeout') {
    state.task = null;
    finishTask(task, st.phase === 'done' ? task.capture.result() : null);
  }
}

function finishTask(task, r) {
  const success = r?.ok;

  if (task.type === 'manual') {
    if (!success) {
      state.calib.phase = `error-${task.which}`;
      state.calib.error = 'ตรวจจับท่าได้ไม่ชัดพอ (เห็นไหล่/ใบหน้าไม่ครบ) — ขยับให้อยู่กลางภาพแล้วลองใหม่';
      return renderCalibration();
    }
    if (task.which === 'good') {
      state.calib.good = r.medians;
      state.calib.phase = 'intro-bad';
    } else {
      state.calib.bad = r.medians;
      const { profile, changed } = profileFromTwoPoints(state.profile, state.calib.good, state.calib.bad);
      state.calib.proposal = profile;
      state.calib.changed = changed;
      state.calib.phase = 'review';
    }
    return renderCalibration();
  }

  if (task.type === 'camera') {
    if (!success) return ui.toast('จับท่าไม่สำเร็จ (ยังขยับอยู่หรือมองไม่ชัด) — กด "ขยับกล้อง" ใหม่อีกครั้ง', 5000);
    setProfile(applyBaseline(state.profile, r.medians, { source: 'auto' }));
    state.auto.stop();
    state.fatigue.badFor = 0;
    return ui.toast('ตั้งท่าปัจจุบันเป็นฐานอ้างอิงใหม่แล้ว');
  }

  if (task.type === 'rebase') {
    if (!success) return ui.toast('ปรับฐานอัตโนมัติไม่สำเร็จ — นั่งท่าปกติแล้วกด "ขยับกล้อง"', 5000);
    const hasPre = Object.values(task.pre).some(Number.isFinite);
    const next = hasPre
      ? rebaseByOffset(state.profile, task.pre, r.medians)
      : applyBaseline(state.profile, r.medians, {});
    setProfile(next, { persist: state.profile.source !== 'default' });
    state.auto.resetSamples();
    return ui.toast('ปรับฐานอ้างอิงตามตำแหน่งกล้องใหม่แล้ว');
  }
}

function startRebase(t) {
  const pre = summarize(state.history.window(t - CAMERA_SHIFT.preWindowSec, t - CAMERA_SHIFT.preGapSec));
  state.history.clear();
  state.auto.resetSamples();
  state.smooth2d.reset();
  state.smoothWorld.reset();
  state.motion.reset();
  state.liveness.reset();
  state.task = {
    type: 'rebase',
    pre,
    capture: new Capture({
      prepSec: CAMERA_SHIFT.settleDelaySec, captureSec: CAMERA_SHIFT.settleSec,
      requireStill: true, stillSec: 0.3, intervalMs: 100, timeoutSec: CAMERA_SHIFT.timeoutSec, minSamples: 5,
    }).start(t),
  };
  ui.toast('ตรวจพบกล้องขยับ — หยุดเตือนชั่วคราวและปรับฐานใหม่');
}

function startCameraButton() {
  if (!state.running) return;
  if (state.evalRun) return ui.toast('กำลังทดสอบความแม่นยำอยู่ — จบการทดสอบก่อน');
  if (state.task?.type === 'manual') return ui.toast('กำลังปรับเทียบ 2 ท่าอยู่ — ทำให้เสร็จหรือยกเลิกก่อน');
  state.history.clear();
  state.shift.reset();
  state.motion.reset();
  state.liveness.reset();
  state.locker.reset();
  state.task = {
    type: 'camera',
    capture: new Capture({
      captureSec: CAMERA_BUTTON.captureSec, requireStill: true, stillSec: CAMERA_BUTTON.stillSec,
      intervalMs: 100, timeoutSec: CAMERA_BUTTON.timeoutSec, minSamples: 5,
    }).start(nowSec()),
  };
  ui.toast('หยุดตรวจชั่วคราว — นั่งท่าปกติ ระบบจะจับท่าใหม่ทันทีที่คุณนิ่ง');
}

function falseAlarm() {
  const keys = state.currentFlagged.length ? state.currentFlagged : state.lastAlertKeys;
  if (!keys.length) return ui.toast('ตอนนี้ไม่มีท่าที่กำลังเตือนให้ปรับ');
  const { profile, relaxed } = relaxProfile(state.profile, keys);
  setProfile(profile);
  state.fatigue.reset();
  state.lastAlertKeys = [];
  state.stats.noteFalseAlarm();
  const label = (k) => (k === 'slump' ? 'ไหล่ห่อ' : ISSUE_LABELS[k]);
  ui.toast(`ผ่อนเกณฑ์แล้ว: ${relaxed.map(label).join(', ')} · รีเซ็ตภาระรอบนี้`);
}

// ───────────────────────── การ์ดปรับเทียบ 2 ท่า ─────────────────────────

function openCalibration() {
  if (!state.running) return;
  if (state.evalRun) return ui.toast('กำลังทดสอบความแม่นยำอยู่ — จบการทดสอบก่อน');
  evalUi.hide();
  if (state.task && state.task.type !== 'manual') state.task = null;
  Object.assign(state.calib, { phase: 'intro-good', good: null, bad: null, proposal: null, changed: [], error: '' });
  renderCalibration();
}

function closeCalibration() {
  if (state.task?.type === 'manual') state.task = null;
  state.calib.phase = null;
  ui.renderCalib(null);
}

function startManualCapture(which) {
  state.calib.phase = `capture-${which}`;
  state.task = {
    type: 'manual',
    which,
    capture: new Capture({
      prepSec: CALIBRATION.prepSec, captureSec: CALIBRATION.captureSec, intervalMs: CALIBRATION.sampleIntervalMs,
      minSamples: CALIBRATION.minSamples, timeoutSec: 30,
    }).start(nowSec()),
  };
  renderCalibration();
}

function renderCalibration(st = null) {
  const c = state.calib;
  const step = c.phase?.endsWith('bad') ? 2 : c.phase === 'review' ? 3 : 1;
  const progress = (x) => {
    if (!x) return { value: 0, text: 'เตรียมตัว…' };
    if (x.phase === 'prep') return { value: 0, text: `เตรียมตัว… ${x.countdown}` };
    return { value: x.progress, text: `กำลังบันทึก ${Math.round(x.progress * 100)}% — ค้างท่าไว้` };
  };

  const views = {
    'intro-good': {
      title: 'ขั้นที่ 1: ท่าปกติ (ท่าที่ดี)',
      desc: 'นั่งหลังตรง ศีรษะอยู่เหนือไหล่ มองหน้าจอตามปกติ แล้วกดบันทึก — ระบบนับถอยหลัง 2 วินาทีแล้วบันทึก 3 วินาที',
      primary: 'บันทึกท่าปกติ', secondary: 'คืนค่ามาตรฐาน',
    },
    'capture-good': { title: 'ขั้นที่ 1: ท่าปกติ', desc: 'นั่งตัวตรงและนิ่งไว้', progress: progress(st) },
    'intro-bad': {
      title: 'ขั้นที่ 2: ท่าที่มักเผลอทำ',
      desc: 'ทำท่าที่คุณมักเผลอทำเวลาเหนื่อยหรือจดจ่อ เช่น ยื่นคอเข้าหาจอ ก้มหน้า หรือหลังค่อม แล้วค้างไว้',
      primary: 'บันทึกท่าที่มักเผลอทำ',
    },
    'capture-bad': { title: 'ขั้นที่ 2: ท่าที่มักเผลอทำ', desc: 'ค้างท่านั้นไว้', progress: progress(st) },
    'error-good': { title: 'ขั้นที่ 1: ท่าปกติ', desc: c.error, primary: 'ลองอีกครั้ง' },
    'error-bad': { title: 'ขั้นที่ 2: ท่าที่มักเผลอทำ', desc: c.error, primary: 'ลองอีกครั้ง' },
    review: {
      title: 'ขั้นที่ 3: ตรวจสอบเกณฑ์',
      desc: c.changed.length
        ? `ได้เกณฑ์เฉพาะตัวคุณ ${c.changed.length} ตัวชี้วัด (●) — เกณฑ์เริ่มเตือนอยู่กึ่งกลางระหว่างสองท่า ตัวที่เหลือใช้ช่วงมาตรฐานโดยอิงท่าปกติของคุณ`
        : 'สองท่าต่างกันน้อยเกินไป จึงใช้ช่วงมาตรฐานโดยอิงท่าปกติของคุณ — กด "ทำใหม่" แล้วทำท่าที่ 2 ให้ชัดขึ้นได้',
      rows: c.proposal ? ['neck', 'pitch', 'forward', 'trunk', 'slump', 'tilt'].map((k) => ({
        label: METRIC_SPECS[k].label, spec: c.proposal.metrics[k], personal: c.changed.includes(k),
      })) : null,
      primary: 'บันทึกและใช้งาน', secondary: 'ทำใหม่',
    },
  };
  const v = views[c.phase];
  if (!v) return ui.renderCalib(null);
  ui.renderCalib({ step, ...v });
}

function onCalibPrimary() {
  const ph = state.calib.phase;
  if (ph === 'intro-good' || ph === 'error-good') return startManualCapture('good');
  if (ph === 'intro-bad' || ph === 'error-bad') return startManualCapture('bad');
  if (ph === 'review') {
    setProfile(state.calib.proposal);
    state.auto.stop();
    state.fatigue.reset();
    closeCalibration();
    ui.toast('บันทึกเกณฑ์เฉพาะตัวคุณแล้ว (จำไว้ในเบราว์เซอร์นี้)');
  }
}

function onCalibSecondary() {
  const ph = state.calib.phase;
  if (ph === 'intro-good') {
    clearProfile();
    setProfile(defaultProfile(), { persist: false });
    state.fatigue.reset();
    state.auto.start(nowSec());
    closeCalibration();
    ui.toast('คืนค่าเกณฑ์มาตรฐานแล้ว — จะเรียนรู้ท่าปกติของคุณใหม่อัตโนมัติ');
  } else if (ph === 'review') {
    openCalibration();
  }
}

// ───────────────────────── โหมดทดสอบความแม่นยำ ─────────────────────────

const EVAL_SETUP_KEY = 'posture-monitor.eval-setup.v1';

function evalDefaults() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(EVAL_SETUP_KEY) ?? 'null'); } catch { /* ignore */ }
  const ids = new Set(state.evalTrials.map((t) => t.meta.participant));
  // เสนอรหัสถัดไปที่ยังไม่ถูกใช้ (P01, P02, …)
  let n = 1;
  while (ids.has(`P${String(n).padStart(2, '0')}`)) n++;
  return {
    participant: `P${String(n).padStart(2, '0')}`,
    device: d?.device ?? (device.isMobile ? 'phone' : 'laptop'),
    light: d?.light ?? 'normal',
    angle: d?.angle ?? 'front',
    holdSec: d?.holdSec ?? 20,
    rounds: d?.rounds ?? 2,
  };
}

function evalEstimate() {
  const s = evalUi.readSetup();
  return protocolDuration(buildProtocol({ holdSec: s.holdSec, rounds: s.rounds }), state.evalRec.transitionSec);
}

function openEval() {
  if (state.evalRun) return;
  closeCalibration();
  evalUi.showSetup({ defaults: evalDefaults(), calib: state.profile.source, estSec: 0, trialCount: state.evalTrials.length });
  evalUi.setEstimate(evalEstimate());
}

function startEval() {
  if (!state.running) return ui.toast('เปิดกล้องและเริ่มตรวจก่อน แล้วค่อยเริ่มทดสอบ');
  if (state.task) return ui.toast('รอให้การปรับเทียบ/ปรับฐานเสร็จก่อน');
  const s = evalUi.readSetup();
  if (!s.participant) return ui.toast('กรุณาใส่รหัสผู้ทดสอบ เช่น P01 (ไม่ต้องใช้ชื่อจริง)');
  try { localStorage.setItem(EVAL_SETUP_KEY, JSON.stringify(s)); } catch { /* ignore */ }

  const t = nowSec();
  const steps = s.mode === 'guided' ? buildProtocol({ holdSec: s.holdSec, rounds: s.rounds, seed: s.participant }) : null;
  state.evalRec.start({
    participant: s.participant, device: s.device, light: s.light, angle: s.angle,
    calib: state.profile.source, mode: state.settings.mode,
    protocol: s.mode === 'guided' ? `guided ${s.rounds}x${s.holdSec}s` : 'manual',
  }, t);
  state.evalRun = { mode: s.mode, steps, idx: 0, stepStart: t, startT: t,
    total: steps ? protocolDuration(steps, state.evalRec.transitionSec) : null };
  state.evalRec.setTruth(steps ? steps[0].label : 'good', t);
  state.fatigue.reset();
  evalUi.showRun(s.mode);
  ui.toast(s.mode === 'guided' ? 'เริ่มทดสอบ — ทำท่าตามที่แสดงในการ์ด' : 'เริ่มทดสอบ — กดปุ่มบอกท่าที่กำลังทำทุกครั้งที่เปลี่ยนท่า');
}

function evalFrame(t, dt, info) {
  const run = state.evalRun;
  if (!run) return;
  const rec = state.evalRec;
  const trans = rec.transitionSec;

  if (run.steps) {
    const step = run.steps[run.idx];
    if (t - run.stepStart >= step.sec + trans) {
      run.idx++;
      if (run.idx >= run.steps.length) return finishEval();
      run.stepStart = t;
      rec.setTruth(run.steps[run.idx].label, t);
      chime('soft');
    }
  }

  const r = rec.add(t, dt, info);

  if (t * 1000 - state.evalLastUi < 200) return;
  state.evalLastUi = t * 1000;
  const truth = rec.trial.truth;
  let live;
  let liveOk = null;
  if (r.counted) {
    const groups = [...r.pred];
    const said = groups.length ? groups.map((g) => LABEL_TEXT[g]).join(' + ') : 'ท่าดี';
    liveOk = truth === 'good' ? !groups.length : groups.includes(truth);
    live = `แอปตรวจได้: ${said} ${liveOk ? '✓ ตรงกับเฉลย' : '✗ ไม่ตรง'}`;
  } else {
    live = { absent: 'ไม่พบผู้ทดสอบในภาพ (ไม่นับ)', unclear: 'มองไม่ชัด (ไม่นับ)', notLive: 'ไม่พบการเคลื่อนไหวจริง (ไม่นับ)', moving: 'กำลังขยับ/ปรับฐาน (ไม่นับ)' }[info.reason]
      ?? 'กำลังเปลี่ยนท่า (ไม่นับ)';
  }
  const step = run.steps?.[run.idx];
  evalUi.updateRun({
    stepText: run.steps
      ? `ท่าที่ ${run.idx + 1}/${run.steps.length} · ผ่านไป ${Math.round(t - run.startT)} วิ`
      : `กดบอกท่าเอง · ผ่านไป ${Math.round(t - run.startT)} วิ`,
    label: truth,
    transitionLeft: rec.transitionLeft(t),
    secLeft: step ? Math.max(0, step.sec + trans - (t - run.stepStart)) : null,
    progress: run.total ? Math.min(1, (t - run.startT) / run.total) : null,
    live,
    liveOk,
  });
}

function finishEval() {
  if (!state.evalRun) return;
  state.evalRun = null;
  const trial = state.evalRec.finish();
  if (!trial || trial.evaluatedSec < 10) {
    ui.toast('ข้อมูลที่ประเมินได้น้อยเกินไป (น้อยกว่า 10 วินาที) จึงไม่บันทึกรอบนี้', 5000);
  } else {
    const res = saveTrial(trial);
    state.evalTrials = res.ok ? res.trials : [...res.trials];
    if (!res.ok) ui.toast('พื้นที่เก็บในเครื่องใกล้เต็ม — ดาวน์โหลด CSV ข้อมูลดิบเก็บไว้ก่อนล้างผล', 7000);
    showEvalResults();
  }
  openEval();
}

function showEvalResults() {
  if (!state.evalTrials.length) return ui.toast('ยังไม่มีผลทดสอบ');
  evalUi.renderResults(aggregate(state.evalTrials));
  evalUi.el.dialog.showModal();
}

function downloadText(name, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

// ───────────────────────── Service Worker / ออฟไลน์ ─────────────────────────

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    ui.setOffline({ supported: false });
    return;
  }
  try {
    await navigator.serviceWorker.register('./sw.js');
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'cache-status') ui.setOffline({ supported: true, ready: e.data.files >= 3, files: e.data.files });
    });
    refreshOfflineStatus();
  } catch (err) {
    console.warn('[sw]', err);
    ui.setOffline({ supported: false });
  }
}

async function refreshOfflineStatus() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  reg?.active?.postMessage({ type: 'cache-status' });
}

// ───────────────────────── ผูกปุ่ม ─────────────────────────

const el = ui.el;
el.btnStart.addEventListener('click', start);
el.btnEnd.addEventListener('click', endSession);
el.btnCalibrate.addEventListener('click', openCalibration);
el.btnCameraMoved.addEventListener('click', startCameraButton);
el.btnFalseAlarm.addEventListener('click', falseAlarm);
el.calib.primary.addEventListener('click', onCalibPrimary);
el.calib.secondary.addEventListener('click', onCalibSecondary);
el.calib.cancel.addEventListener('click', closeCalibration);

el.chkPrivacy.addEventListener('change', () => ui.setBusy(false));
el.btnPrivacyMore.addEventListener('click', () => el.privacyDialog.showModal());
el.btnPrivacyFooter.addEventListener('click', () => el.privacyDialog.showModal());

el.selMode.addEventListener('change', (e) => applySettings({ ...state.settings, mode: e.target.value }, { announce: true }));

el.chkMirror.addEventListener('change', (e) => {
  state.mirror = e.target.checked;
  ui.setMirror(state.mirror);
});

el.chkSound.addEventListener('change', (e) => {
  applySettings({ ...state.settings, sound: e.target.checked });
  if (e.target.checked) { state.audio ??= new (window.AudioContext || window.webkitAudioContext)(); chime('soft'); }
});

el.selCamera.addEventListener('change', async (e) => {
  try {
    await openCamera(e.target.value);
    resetTracking();
    startCameraButton(); // เปลี่ยนกล้อง = มุมมองใหม่ → จับฐานใหม่
  } catch (err) {
    ui.setSummary('poor', cameraErrorMessage(err));
  }
});

// ธีม
const btnTheme = document.getElementById('btn-theme');
theme.onChange((t, pref) => {
  btnTheme.setAttribute('aria-label', t === 'dark' ? 'สลับเป็นธีมสว่าง' : 'สลับเป็นธีมมืด');
  for (const r of document.querySelectorAll('#theme-options input')) r.checked = r.value === pref;
});
btnTheme.addEventListener('click', () => theme.toggle());
document.getElementById('theme-options').addEventListener('change', (e) => {
  e.stopPropagation(); // ไม่ต้องบันทึกการตั้งค่าอื่นซ้ำ
  theme.set(e.target.value);
});
// พิมพ์รายงานด้วยธีมสว่างเสมอ (ประหยัดหมึก อ่านง่าย)
let themeBeforePrint = null;
window.addEventListener('beforeprint', () => { themeBeforePrint = document.documentElement.dataset.theme; document.documentElement.dataset.theme = 'light'; });
window.addEventListener('afterprint', () => { if (themeBeforePrint) document.documentElement.dataset.theme = themeBeforePrint; });

// ตั้งค่า
el.btnSettings.addEventListener('click', () => {
  ui.renderSettings(state.settings);
  refreshOfflineStatus();
  el.settingsDialog.showModal();
});
document.getElementById('settings-form').addEventListener('change', () => {
  applySettings(ui.readSettings(), { announce: true });
  ui.renderSettings(state.settings); // อัปเดตส่วนที่ซ่อน/ปิดตามค่าใหม่
});
el.btnClearData.addEventListener('click', () => {
  if (!window.confirm('ลบค่าปรับเทียบ การตั้งค่า ประวัติสรุปผล และความยินยอมทั้งหมดในเครื่องนี้?')) return;
  clearAllStoredData();
  window.location.reload();
});
el.btnClearCache.addEventListener('click', async () => {
  const reg = await navigator.serviceWorker?.ready.catch(() => null);
  reg?.active?.postMessage({ type: 'clear-model-cache' });
  ui.toast('ลบไฟล์โมเดลที่แคชไว้แล้ว — จะดาวน์โหลดใหม่เมื่อเริ่มตรวจครั้งถัดไป');
  setTimeout(refreshOfflineStatus, 500);
});

// ทดสอบความแม่นยำ
const ev = evalUi.el;
document.getElementById('btn-eval').addEventListener('click', openEval);
ev.start.addEventListener('click', startEval);
ev.stop.addEventListener('click', finishEval);
ev.close.addEventListener('click', () => evalUi.hide());
ev.results.addEventListener('click', showEvalResults);
ev.card.addEventListener('change', (e) => {
  if (e.target.matches('#eval-hold, #eval-rounds, input[name="eval-mode"]')) evalUi.setEstimate(evalEstimate());
});
ev.labels.addEventListener('click', (e) => {
  const b = e.target.closest('[data-label]');
  if (b && state.evalRun?.mode === 'manual') state.evalRec.setTruth(b.dataset.label, nowSec());
});
ev.dlSummary.addEventListener('click', () => downloadText(`posture-eval-summary-${stamp()}.csv`, summaryCSV(state.evalTrials)));
ev.dlConfusion.addEventListener('click', () => downloadText(`posture-eval-confusion-${stamp()}.csv`, confusionCSV(aggregate(state.evalTrials))));
ev.dlLog.addEventListener('click', () => downloadText(`posture-eval-log-${stamp()}.csv`, logCSV(state.evalTrials)));
ev.dialogClose.addEventListener('click', () => ev.dialog.close());
document.getElementById('eval-dialog-x').addEventListener('click', () => ev.dialog.close());
ev.clear.addEventListener('click', () => {
  if (!window.confirm('ลบผลทดสอบความแม่นยำทั้งหมดในเครื่องนี้? (ดาวน์โหลด CSV เก็บไว้ก่อนได้)')) return;
  clearTrials();
  state.evalTrials = [];
  ev.dialog.close();
  openEval();
});

// รายงาน
el.btnReportPrint.addEventListener('click', () => window.print());
el.btnReportClose.addEventListener('click', () => el.reportDialog.close());
el.btnReportX.addEventListener('click', () => el.reportDialog.close());
el.btnReportNew.addEventListener('click', () => {
  el.reportDialog.close();
  start();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    resetTracking();
    state.wakeLock.onVisible();
  }
});

// ───────────────────────── สถานะเริ่มต้น ─────────────────────────

ui.populateModes(state.settings.mode);
el.chkSound.checked = state.settings.sound;
el.chkPrivacy.checked = hasPrivacyAck();
ui.setBusy(false);
ui.setRunning(false);
ui.setConfidence('idle', 0);
ui.setSummary('idle', 'กด "เปิดกล้องและเริ่มตรวจ" เพื่อเริ่ม');
ui.setModelBadge(device.variant, '–');
ui.setFaceBadge(device.faceEnabled ? 'ใบหน้า –' : 'ใบหน้า: ปิด');
ui.setProfileStatus(state.profile);
registerServiceWorker();
if (!window.isSecureContext) {
  ui.showStart(true, { status: cameraErrorMessage({ name: 'InsecureContextError' }), isError: true });
}
