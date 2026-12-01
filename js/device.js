// device.js — ตรวจชนิดอุปกรณ์เพื่อเลือกรุ่นโมเดล, FPS, ความถี่ Face Landmarker และมุมมองกล้อง
import { FACE } from './config.js';

export function detectDevice() {
  const ua = navigator.userAgent || '';
  const uaDataMobile = navigator.userAgentData?.mobile;
  const iPadOS = navigator.maxTouchPoints > 1 && /Macintosh/.test(ua);
  const isMobile = uaDataMobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || iPadOS);

  const cores = navigator.hardwareConcurrency || 4;
  const memGB = navigator.deviceMemory || 4;
  const lowEnd = cores <= 4 || memGB <= 3;

  // override ผ่าน URL ได้ เช่น ?model=full&fps=20&hfov=70&face=0
  const params = new URLSearchParams(location.search);
  const forced = params.get('model');
  const variant = forced === 'lite' || forced === 'full'
    ? forced
    : (isMobile || lowEnd ? 'lite' : 'full');

  const fpsParam = Number(params.get('fps'));
  const targetFps = fpsParam > 0 ? Math.min(fpsParam, 60) : (isMobile ? 15 : 30);

  const hfovParam = Number(params.get('hfov'));
  const hfovDeg = hfovParam > 20 && hfovParam < 150 ? hfovParam : (isMobile ? FACE.hfovMobile : FACE.hfovDesktop);

  const faceEnabled = params.get('face') !== '0';
  const faceEveryN = isMobile || lowEnd ? FACE.everyNFramesMobile : FACE.everyNFramesDesktop;

  return { isMobile, lowEnd, cores, memGB, variant, targetFps, hfovDeg, faceEnabled, faceEveryN };
}
