// face-engine.js — ห่อ MediaPipe Face Landmarker (478 จุด รวมม่านตา + blendshapes + transformation matrix)
import { FACE_MODEL_URL, TRACKING } from './config.js';
import { loadVision, createWithFallback, monotonic } from './vision-loader.js';

export async function createFaceEngine({ onStatus } = {}) {
  const { vision, fileset } = await loadVision();
  onStatus?.('กำลังโหลดโมเดลใบหน้า…');

  const { task, delegate } = await createWithFallback(vision.FaceLandmarker, fileset, (d) => ({
    baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: d },
    runningMode: 'VIDEO',
    numFaces: TRACKING.numFaces,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: true,                // eyeLookDown → แยก "เหลือบตา" ออกจาก "ก้มคอ"
    outputFacialTransformationMatrixes: true,   // มุมศีรษะ 3 แกน
  }));

  const ts = monotonic();

  return {
    delegate,
    /** คืนทุกใบหน้า: [{landmarks, matrix, blendshapes}] */
    detect(video, nowMs) {
      const r = task.detectForVideo(video, ts(nowMs));
      return (r?.faceLandmarks ?? []).map((lm, i) => ({
        landmarks: lm,
        matrix: r.facialTransformationMatrixes?.[i]?.data ?? null,
        blendshapes: r.faceBlendshapes?.[i]?.categories ?? null,
      }));
    },
    close() { task.close(); },
  };
}
