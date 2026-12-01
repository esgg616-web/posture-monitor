# Deploy ขึ้น GitHub Pages

ไฟล์ทั้งหมดเป็น static ล้วน ใช้ GitHub Pages ได้ทันที (HTTPS ฟรี → เปิดกล้องได้ทั้งมือถือและคอม)

1. สร้าง repository ว่างชื่อ `posture-monitor` (Public) ที่ https://github.com/new — ไม่ต้องติ๊กสร้าง README
2. push โค้ดนี้ขึ้น branch `main`
3. ไปที่ **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)`** แล้วกด Save
4. รอ 1–2 นาที แอปจะอยู่ที่ `https://<username>.github.io/posture-monitor/`

## ติดตั้งเป็นแอป
- **Android (Chrome):** เปิดลิงก์ → เมนู ⋮ → "ติดตั้งแอป" / "เพิ่มลงในหน้าจอหลัก"
- **iPhone/iPad (Safari):** เปิดลิงก์ → ปุ่มแชร์ → "เพิ่มไปยังหน้าจอโฮม"
- **คอม (Chrome/Edge):** ไอคอนติดตั้งที่แถบที่อยู่

## อัปเดตเวอร์ชัน
แก้ไฟล์แล้วเพิ่มเลข `VERSION` ใน `sw.js` ทุกครั้ง ผู้ใช้จะได้ไฟล์ใหม่ในการเปิดครั้งถัดไป
