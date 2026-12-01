// stretches.js — คลังท่ายืดเหยียดเฉพาะจุด + เลือกท่าตามปัญหาที่พบบ่อยในเซสชัน

export const STRETCHES = {
  chinTuck: {
    name: 'Chin Tucks (ดึงคางเข้า)',
    target: 'กล้ามเนื้อคอส่วนลึกด้านหน้า (Deep neck flexors)',
    steps: [
      'นั่งหลังตรง มองตรงไปข้างหน้า',
      'เลื่อนคางถอยหลังตรง ๆ เหมือนทำ "คางสองชั้น" โดยไม่ก้มหน้า',
      'ค้าง 3–5 วินาที แล้วคลาย',
    ],
    dose: '10 ครั้ง · วันละ 2–3 รอบ',
  },
  scm: {
    name: 'ยืด Sternocleidomastoid (SCM)',
    target: 'กล้ามเนื้อด้านข้างหน้าคอ ที่ตึงเมื่อคอยื่น',
    steps: [
      'นั่งตรง มือขวาจับขอบเก้าอี้หรือวางบนไหปลาร้าขวาเพื่อตรึงไหล่',
      'เอียงศีรษะไปทางซ้าย แล้วหมุนหน้าเงยขึ้นเล็กน้อยไปทางขวา',
      'ค้างไว้ หายใจช้า ๆ แล้วสลับข้าง',
    ],
    dose: 'ค้าง 20–30 วินาที × 2 รอบ/ข้าง',
  },
  upperTrap: {
    name: 'ยืด Upper Trapezius (บ่า)',
    target: 'กล้ามเนื้อบ่า-คอด้านบน',
    steps: [
      'นั่งตรง มือขวาจับใต้เก้าอี้หรือวางข้างลำตัว',
      'เอียงหูซ้ายเข้าหาไหล่ซ้าย มือซ้ายวางบนศีรษะช่วยกดเบา ๆ',
      'รู้สึกตึงที่บ่าขวา ค้างไว้แล้วสลับข้าง',
    ],
    dose: 'ค้าง 20–30 วินาที × 2 รอบ/ข้าง',
  },
  levator: {
    name: 'ยืด Levator Scapulae',
    target: 'กล้ามเนื้อจากคอลงสะบัก (ตึงเมื่อก้มหน้านาน)',
    steps: [
      'หันหน้าไปทางซ้ายประมาณ 45° แล้วก้มมองกระเป๋าเสื้อซ้าย',
      'มือซ้ายวางหลังศีรษะช่วยดึงลงเบา ๆ',
      'รู้สึกตึงที่หลังคอด้านขวา ค้างไว้แล้วสลับข้าง',
    ],
    dose: 'ค้าง 20–30 วินาที × 2 รอบ/ข้าง',
  },
  eyeBreak: {
    name: 'พักสายตา 20-20-20',
    target: 'ลดการก้มเข้าหาจอจากสายตาล้า',
    steps: [
      'ทุก 20 นาที มองไกลประมาณ 6 เมตร (20 ฟุต) นาน 20 วินาที',
      'ระหว่างนั้นทำ Chin Tuck 2–3 ครั้ง',
      'ตรวจระดับจอ: ขอบบนจอควรอยู่ระดับสายตาหรือต่ำกว่าเล็กน้อย',
    ],
    dose: 'ทุก 20 นาที',
  },
  doorwayPec: {
    name: 'ยืดอกที่วงกบประตู (Pectoralis)',
    target: 'กล้ามเนื้ออกที่ดึงไหล่ห่อไปหน้า',
    steps: [
      'ยืนที่วงกบประตู วางแขนทั้งสองข้างบนวงกบ ข้อศอกงอระดับไหล่',
      'ก้าวเท้าหนึ่งไปข้างหน้า ให้อกเคลื่อนผ่านวงกบจนรู้สึกตึงที่อก',
      'ไม่แอ่นหลัง ค้างไว้หายใจปกติ',
    ],
    dose: 'ค้าง 20–30 วินาที × 3 รอบ',
  },
  thoracicExt: {
    name: 'แอ่นหลังส่วนบนบนพนักเก้าอี้ (Thoracic extension)',
    target: 'กระดูกสันหลังส่วนอกที่โค้งงอจากการค่อม',
    steps: [
      'นั่งชิดพนักเก้าอี้ที่ขอบพนักอยู่ระดับสะบัก',
      'ประสานมือหลังศีรษะ ค่อย ๆ แอ่นอกขึ้นเหนือพนัก ไม่แอ่นเอว',
      'ค้าง 3–5 วินาที แล้วกลับท่าเดิม',
    ],
    dose: '8–10 ครั้ง',
  },
  scapSqueeze: {
    name: 'บีบสะบัก (Scapular squeeze)',
    target: 'กล้ามเนื้อระหว่างสะบัก (Rhomboids / Middle trapezius)',
    steps: [
      'นั่งตรง แขนวางข้างลำตัว',
      'บีบสะบักทั้งสองเข้าหากันและลงล่าง เหมือนเก็บสะบักใส่กระเป๋าหลัง',
      'ค้าง 5 วินาที แล้วคลาย ไม่ยักไหล่',
    ],
    dose: '10–12 ครั้ง · วันละ 2–3 รอบ',
  },
  sideBend: {
    name: 'ยืดลำตัวด้านข้าง (Side bend)',
    target: 'กล้ามเนื้อลำตัวด้านข้าง (รวม Quadratus lumborum)',
    steps: [
      'นั่งหรือยืนตรง ยกแขนข้างหนึ่งขึ้นเหนือศีรษะ',
      'เอนตัวไปด้านตรงข้ามช้า ๆ จนรู้สึกตึงด้านข้างลำตัว',
      'ค้างไว้แล้วสลับข้าง — ยืดข้างที่ตึงกว่า (ข้างไหล่สูง) นานกว่าเล็กน้อย',
    ],
    dose: 'ค้าง 20–30 วินาที × 2 รอบ/ข้าง',
  },
  shoulderRolls: {
    name: 'หมุนไหล่ (Shoulder rolls)',
    target: 'คลายบ่าและไหล่ทั้งสองข้างให้สมดุล',
    steps: [
      'ยักไหล่ขึ้นหาหู แล้วหมุนไปด้านหลังและลงล่างช้า ๆ',
      'ทำต่อเนื่องเป็นวงกลม แล้วสลับหมุนไปด้านหน้า',
    ],
    dose: '10 รอบ/ทิศทาง',
  },
  jawRelax: {
    name: 'คลายกรามและคอ (หลังเท้าคาง)',
    target: 'ข้อต่อขากรรไกรและคอที่รับแรงกดข้างเดียว',
    steps: [
      'ปล่อยมือจากคาง วางลิ้นแตะเพดานปากหลังฟันหน้า ฟันบน-ล่างไม่สบกัน',
      'อ้าปากช้า ๆ เล็กน้อยโดยลิ้นยังแตะเพดาน แล้วปิด',
      'ตามด้วย Chin Tuck 5 ครั้ง',
    ],
    dose: '5–10 ครั้ง',
  },
  walkBreak: {
    name: 'ลุกเดิน 2–3 นาที',
    target: 'ลดแรงกดหมอนรองกระดูกและการไหลเวียนเลือด',
    steps: [
      'ลุกจากเก้าอี้ เดินไปดื่มน้ำหรือเดินรอบห้อง',
      'ยืนแอ่นหลังเบา ๆ มือเท้าเอว 5 ครั้ง',
    ],
    dose: 'ทุก 30–60 นาที',
  },
};

/** ปัญหา → ท่ายืด (เรียงตามความสำคัญ) */
export const ISSUE_STRETCHES = {
  neck: ['chinTuck', 'scm', 'upperTrap'],
  forward: ['chinTuck', 'scm', 'upperTrap'],
  pitch: ['chinTuck', 'levator', 'eyeBreak'],
  trunk: ['doorwayPec', 'thoracicExt', 'scapSqueeze'],
  tilt: ['sideBend', 'upperTrap', 'shoulderRolls'],
  chin: ['jawRelax', 'upperTrap'],
};

/**
 * @param {Array<{key:string, pct:number}>} issues เรียงจากพบบ่อยสุด
 * @param {{minPct?:number, max?:number, longSession?:boolean}} opts
 * @returns {Array<{id:string, forIssue:string} & typeof STRETCHES[string]>}
 */
export function recommendStretches(issues, { minPct = 10, max = 5, longSession = false } = {}) {
  const picked = [];
  const seen = new Set();
  const relevant = issues.filter((i) => i.pct >= minPct);
  // วนทีละ "อันดับ" เพื่อให้ปัญหาอันดับ 2–3 ได้ท่าของตัวเองด้วย
  for (let rank = 0; rank < 3 && picked.length < max; rank++) {
    for (const iss of relevant) {
      const id = ISSUE_STRETCHES[iss.key]?.[rank];
      if (id && !seen.has(id) && picked.length < max) {
        seen.add(id);
        picked.push({ id, forIssue: iss.key, ...STRETCHES[id] });
      }
    }
  }
  if (!picked.length) {
    for (const id of ['shoulderRolls', 'chinTuck']) picked.push({ id, forIssue: null, ...STRETCHES[id] });
  }
  if (longSession && !seen.has('walkBreak') && picked.length < max + 1) {
    picked.push({ id: 'walkBreak', forIssue: null, ...STRETCHES.walkBreak });
  }
  return picked;
}
