# แอป Folio บน Android

เปิด Folio เต็มจอผ่าน Chrome (Trusted Web Activity) ข้อมูลและการล็อกอินชุดเดียวกับเว็บ แล้วเพิ่มสิ่งที่เว็บทำไม่ได้:

- **เจอบิลเอง:** เฝ้ารูปใหม่ในอัลบั้มที่เลือก แล้วแจ้งเตือน แตะแล้ว Folio อ่านด้วย Gemini และให้ตรวจก่อนบันทึก รูปไม่ออกจากเครื่องก่อนแตะ
- **เตือน DCA:** ในวันที่ถึงกำหนด แล้วซ้ำหลัง 1, 3 และ 7 วันถ้ายังไม่กด "ซื้อ ✓"
- **เตือนบัตรและ Subscription:** บัตรก่อนครบกำหนด 3 วันและ 1 วัน, Subscription ก่อนตัดเงิน 1 วัน · ยอดบัตรมาจาก `settings/due` ซึ่งเว็บคำนวณให้ทุกครั้งที่รายการบิลเปลี่ยน (`billDuePush` ใน `js/rewards.js`)
- **ทางลัด "สแกนสลิป":** กดค้างที่ไอคอน เลือกรูป แล้ว Folio อ่านให้ตรวจ
- **วิดเจ็ตพอร์ต:** มูลค่า กำไร/ขาดทุน (จาก Portfolio Sheet) และ DCA ครั้งถัดไป มีปุ่มซ่อนยอด
- **อัปเดตในแอป:** แก้เว็บแล้วเห็นทันที ส่วนโค้ดในโฟลเดอร์นี้อัปเดตผ่าน GitHub Releases

ต้องใช้ Android 13 ขึ้นไป และมี Chrome

## ตั้งครั้งเดียว (Mac เครื่องที่ใช้ build Kindee)

ใช้กุญแจเซ็นเดียวกับ Kindee (`~/.android/debug.keystore`) ห้าม commit กุญแจหรือ `google-services.json`

1. ดูค่า SHA-1 ของกุญแจ
   ```bash
   "/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool" -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android
   ```
2. [Firebase Console ของ Folio](https://console.firebase.google.com/project/folio-5fcd0/settings/general) → **Your apps → Add app → Android**
   - Package name: `io.github.nattapatkatun_cmd.folio`
   - SHA-1: ค่าจากข้อ 1
   - โหลด `google-services.json` ไว้ที่ `~/Downloads`
3. เก็บสองไฟล์เป็น secret ของ repo
   ```bash
   base64 -i ~/.android/debug.keystore | gh secret set ANDROID_KEYSTORE_B64 -R nattapatkatun-cmd/Folio
   ```
   ```bash
   base64 -i ~/Downloads/google-services.json | gh secret set GOOGLE_SERVICES_B64 -R nattapatkatun-cmd/Folio
   ```
4. ใน repo `nattapatkatun-cmd.github.io` เพิ่มรายการนี้ใน `.well-known/assetlinks.json` ต่อจากของ Kindee **ถ้าไม่มี Chrome จะแสดงแถบที่อยู่และไม่ส่งรูปบิลเข้า Folio**
   ```json
   {
     "relation": ["delegate_permission/common.handle_all_urls"],
     "target": {
       "namespace": "android_app",
       "package_name": "io.github.nattapatkatun_cmd.folio",
       "sha256_cert_fingerprints": ["65:EC:10:6B:8C:34:8D:0E:A9:B8:16:2A:69:2B:C1:9F:9E:11:76:C0:35:0B:EE:B5:35:54:F7:6B:15:61:B5:94"]
     }
   }
   ```
5. เมื่อโค้ดอยู่ใน `main` แล้ว
   ```bash
   gh workflow run android.yml -R nattapatkatun-cmd/Folio
   ```

## บนมือถือ

1. เปิดหน้า Releases ของ repo นี้ใน Chrome โหลด `folio.apk` แล้วติดตั้ง ถ้าเปิด **Auto Blocker** ของ Samsung อยู่ ต้องปิดก่อน
2. ในหน้าตั้งค่าที่ขึ้นครั้งแรก กด **เปิด Folio** แล้วเข้าสู่ระบบหนึ่งครั้ง
3. กดค้างที่ไอคอน → **ตั้งค่าแอป** → เปิดการแจ้งเตือน → อนุญาตรูปแบบ **อนุญาตทั้งหมด** → เลือกอัลบั้มสลิป → เข้าสู่ระบบ Google เพื่อเตือน DCA บัตร และ Subscription

ถ้าบิลขึ้นช้ามาก ให้ตั้งแบตเตอรี่ของแอปเป็น **ไม่จำกัด** รูปที่พลาดจะเจอเมื่อเปิด Folio หรือในรอบตรวจทุกชั่วโมง

## สำหรับคนแก้โค้ด

```bash
./gradlew :app:testDebugUnitTest :app:assembleDebug
```
- ออกเวอร์ชันใหม่: เพิ่ม `versionCode` และ `versionName` ใน `app/build.gradle.kts` แล้ว merge เข้า `main`
- ห้ามเปลี่ยน `applicationId` หรือกุญแจเซ็น
- `Core.kt` คือตรรกะล้วน ภาพหน้าจอจากเทสต์อยู่ใน `app/build/screens`
- ชื่อหน้าที่แอปเปิดได้อยู่ใน `FOLIO_LINKS` (`js/bill.js`)
