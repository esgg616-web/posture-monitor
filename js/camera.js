// camera.js — เปิด/ปิดกล้อง และรายการกล้องในเครื่อง
import { CAMERA } from './config.js';

export async function startCamera(video, { deviceId = null, facingMode = 'user' } = {}) {
  if (!window.isSecureContext) {
    throw Object.assign(new Error('insecure'), { name: 'InsecureContextError' });
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' });
  }

  const build = (size) => {
    const v = {
      width: { ideal: size.width },
      height: { ideal: size.height },
      frameRate: { ideal: CAMERA.frameRate, max: CAMERA.frameRate },
    };
    if (deviceId) v.deviceId = { exact: deviceId };
    else v.facingMode = facingMode;
    return { audio: false, video: v };
  };

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(build(CAMERA.ideal));
  } catch (err) {
    if (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError') {
      stream = await navigator.mediaDevices.getUserMedia(build(CAMERA.fallback));
    } else {
      throw err;
    }
  }

  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  if (video.readyState < 1) {
    await new Promise((res) => video.addEventListener('loadedmetadata', res, { once: true }));
  }
  await video.play();

  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings?.() ?? {};

  return {
    stream,
    width: video.videoWidth,
    height: video.videoHeight,
    deviceId: settings.deviceId ?? deviceId,
    facingMode: settings.facingMode ?? facingMode,
    label: track?.label ?? '',
    stop() {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}

export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

export function cameraErrorMessage(err) {
  switch (err?.name) {
    case 'InsecureContextError':
      return 'ต้องเปิดผ่าน https:// หรือ http://localhost เท่านั้น เบราว์เซอร์จึงจะอนุญาตให้ใช้กล้อง';
    case 'NotSupportedError':
      return 'เบราว์เซอร์นี้ไม่รองรับการใช้กล้อง ลองใช้ Chrome, Edge หรือ Safari รุ่นล่าสุด';
    case 'NotAllowedError':
    case 'SecurityError':
      return 'ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณากดอนุญาตที่แถบที่อยู่ของเบราว์เซอร์ แล้วลองใหม่';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'ไม่พบกล้องในอุปกรณ์นี้';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'กล้องถูกใช้งานโดยแอปอื่นอยู่ (เช่น Zoom/Meet) ปิดแอปนั้นแล้วลองใหม่';
    default:
      return `เปิดกล้องไม่สำเร็จ: ${err?.message ?? err}`;
  }
}
