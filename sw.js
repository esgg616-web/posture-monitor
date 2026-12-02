// sw.js — Service Worker: แคชไฟล์แอป + ไลบรารี/โมเดล MediaPipe (~10–15 MB) เพื่อเปิดครั้งถัดไปได้ทันทีและใช้ออฟไลน์ได้
//
// • ไฟล์แอป (shell)        → stale-while-revalidate: ใช้จากแคชทันที แล้วอัปเดตเบื้องหลัง
// • MediaPipe JS/Wasm/โมเดล → cache-first: ไฟล์ตามเวอร์ชันไม่เปลี่ยน ดาวน์โหลดครั้งเดียว
//
// ไม่มีภาพหรือข้อมูลผู้ใช้ผ่าน Service Worker — แคชเฉพาะไฟล์โปรแกรมที่ดาวน์โหลดมา

const VERSION = '1.3.0';
const SHELL_CACHE = `pm-shell-${VERSION}`;
const RUNTIME_CACHE = 'pm-mediapipe-v1';   // แยกจากเวอร์ชันแอป → อัปเดตแอปแล้วไม่ต้องโหลดโมเดลใหม่

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './js/anti-cheat.js',
  './js/calibration.js',
  './js/camera.js',
  './js/config.js',
  './js/context.js',
  './js/device.js',
  './js/eval-ui.js',
  './js/evaluation.js',
  './js/face-engine.js',
  './js/head-pose.js',
  './js/main.js',
  './js/metrics.js',
  './js/modes.js',
  './js/notify.js',
  './js/one-euro.js',
  './js/overlay.js',
  './js/pose-engine.js',
  './js/power.js',
  './js/profile.js',
  './js/quality.js',
  './js/report.js',
  './js/research-ui.js',
  './js/research.js',
  './js/scoring.js',
  './js/session.js',
  './js/settings.js',
  './js/stretches.js',
  './js/theme.js',
  './js/tracking.js',
  './js/ui.js',
  './js/vision-loader.js',
];

const isMediaPipe = (url) =>
  (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/@mediapipe/tasks-vision@'))
  || (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/mediapipe-models/'));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_FILES);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('pm-shell-') && k !== SHELL_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function cacheFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(SHELL_CACHE);
  // หน้าเว็บที่มี query (?model=full) ใช้ index.html ตัวเดียวกัน
  const hit = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
  const update = fetch(request)
    .then((res) => {
      if (res.ok && res.type === 'basic') cache.put(request.mode === 'navigate' ? './index.html' : request, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(update);
    return hit;
  }
  return (await update) ?? (await cache.match('./index.html')) ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (isMediaPipe(url)) {
    event.respondWith(cacheFirst(request));
  } else if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});

// หน้าเว็บสั่งได้: ถามสถานะแคช / ลบแคชโมเดล
self.addEventListener('message', (event) => {
  const { type } = event.data ?? {};
  if (type === 'cache-status') {
    event.waitUntil((async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const keys = await cache.keys();
      event.source?.postMessage({ type: 'cache-status', files: keys.length, version: VERSION });
    })());
  } else if (type === 'clear-model-cache') {
    event.waitUntil(caches.delete(RUNTIME_CACHE));
  }
});
