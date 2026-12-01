// pose-engine.js — ห่อ MediaPipe Pose Landmarker (GPU → CPU fallback)
import { POSE_MODEL_URLS, TRACKING } from './config.js';
import { loadVision, createWithFallback, monotonic } from './vision-loader.js';

/**
 * @param {{variant:'lite'|'full', onStatus?:(msg:string)=>void}} opts
 */
export async function createPoseEngine({ variant = 'full', onStatus } = {}) {
  onStatus?.('กำลังโหลดไลบรารี MediaPipe…');
  const { vision, fileset } = await loadVision();

  onStatus?.(`กำลังโหลดโมเดลท่าทาง (${variant})…`);
  const { task, delegate } = await createWithFallback(vision.PoseLandmarker, fileset, (d) => ({
    baseOptions: { modelAssetPath: POSE_MODEL_URLS[variant], delegate: d },
    runningMode: 'VIDEO',
    numPoses: TRACKING.numPoses,   // หลายคน → tracking.js เลือกคนเดิม
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false,
  }));

  const ts = monotonic();

  return {
    variant,
    delegate,
    /** คืนทุกคนในภาพ: [{landmarks, world}] (อาร์เรย์ว่าง = ไม่พบคน) */
    detect(video, nowMs) {
      const r = task.detectForVideo(video, ts(nowMs));
      return (r?.landmarks ?? []).map((lm, i) => ({ landmarks: lm, world: r.worldLandmarks?.[i] ?? null }));
    },
    close() { task.close(); },
  };
}
