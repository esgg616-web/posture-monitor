// power.js — Screen Wake Lock + Adaptive FPS (ประหยัดแบตเตอรี่/ลดความร้อน)

/** ลด FPS เมื่อผู้ใช้ "นิ่งในท่าดี" ต่อเนื่อง · กลับเต็มทันทีเมื่อขยับหรือเสียท่า */
export class AdaptiveFps {
  constructor({ high, low, stableSec }) {
    Object.assign(this, { high, low, stableSec });
    this.calmSince = null;
  }

  reset() { this.calmSince = null; }

  update(t, { calm, enabled = true }) {
    if (!enabled || !calm) { this.calmSince = null; return this.high; }
    this.calmSince ??= t;
    return t - this.calmSince >= this.stableSec ? this.low : this.high;
  }
}

export class WakeLockManager {
  constructor(nav = globalThis.navigator) {
    this.nav = nav;
    this.sentinel = null;
    this.wanted = false;
  }

  get supported() { return !!this.nav?.wakeLock?.request; }
  get active() { return !!this.sentinel && !this.sentinel.released; }

  async enable() {
    this.wanted = true;
    return this.acquire();
  }

  async acquire() {
    if (!this.supported || !this.wanted || this.active) return this.active;
    try {
      this.sentinel = await this.nav.wakeLock.request('screen');
      this.sentinel.addEventListener?.('release', () => { this.sentinel = null; });
    } catch (err) {
      // ถูกปฏิเสธได้เมื่อแบตต่ำ/โหมดประหยัดพลังงาน — แอปยังทำงานต่อได้
      console.warn('[wakeLock]', err?.message ?? err);
      this.sentinel = null;
    }
    return this.active;
  }

  async disable() {
    this.wanted = false;
    try { await this.sentinel?.release(); } catch { /* ignore */ }
    this.sentinel = null;
  }

  /** Wake Lock หลุดเมื่อสลับแท็บ — เรียกตอนกลับมาที่หน้า */
  async onVisible() { if (this.wanted) await this.acquire(); }
}
