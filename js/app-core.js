/**
 * ====================================================================
 * DPAS Kru-Mind Core Engine (GitHub Pages + Firebase Firestore + Drive API)
 * ====================================================================
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// 1. ตั้งค่า Firebase (โปรเจกต์ DPAS-1)
const firebaseConfig = {
  apiKey: "AIzaSyATqmLoIsZq3HSlf_Mg9nRHP7NxlFCAGJ0",
  authDomain: "dpas-1.firebaseapp.com",
  projectId: "dpas-1",
  storageBucket: "dpas-1.firebasestorage.app",
  messagingSenderId: "797238873608",
  appId: "1:797238873608:web:120a281a46dd4defb14bbd",
  measurementId: "G-ZD6RG7Z7H5"
};

// 2. Web App URL (ที่ลงท้ายด้วย /exec) จาก Google Apps Script
const DRIVE_API_URL = "https://script.google.com/macros/s/AKfycby8sQc0YlvYLXH3wXK5kLAaSR-eT9UXaZHmzZuAHMNOXErh-bXwbf9b7xXj_JGZmvaviw/exec";

// เริ่มต้นเชื่อมต่อ Firebase Firestore
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const COLLECTION_NAME = "dpas_data";

/**
 * ฟังก์ชันกลางสำหรับเรียกใช้ได้จากทุกแท็บผ่าน window.DPAS
 */
window.DPAS = {
  db,
  driveApiUrl: DRIVE_API_URL,

  // ดึงข้อมูลจาก Firestore (มี Cache ใน localStorage ช่วยให้โหลดเร็ว)
  async loadDoc(docKey, fallbackDefault = null) {
    try {
      const ref = doc(db, COLLECTION_NAME, docKey);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data().payload;
        try {
          localStorage.setItem(`dpas_cache_${docKey}`, JSON.stringify(data));
        } catch (e) {}
        return data;
      }
    } catch (err) {
      console.warn(`[DPAS] โหลดจาก Firebase (${docKey}) ไม่สำเร็จ ใช้ข้อมูล Cache แทน:`, err);
    }

    // Fallback: ลองอ่านจาก localStorage
    const cached = localStorage.getItem(`dpas_cache_${docKey}`);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {}
    }
    return fallbackDefault ? JSON.parse(JSON.stringify(fallbackDefault)) : null;
  },

  // บันทึกข้อมูลลงทั้ง localStorage และ Firebase Firestore
  async saveDoc(docKey, payload) {
    try {
      localStorage.setItem(`dpas_cache_${docKey}`, JSON.stringify(payload));
    } catch (e) {}

    try {
      const ref = doc(db, COLLECTION_NAME, docKey);
      await setDoc(ref, {
        payload: payload,
        updatedAt: new Date().toISOString()
      }, { merge: true });
      return { success: true };
    } catch (err) {
      console.error(`[DPAS] บันทึกลง Firebase (${docKey}) ล้มเหลว:`, err);
      return { success: false, message: err.message };
    }
  },

  // ตรวจจับลิงก์ภาพจากโซเชียลมีเดียที่มีวันหมดอายุ (เช่น Facebook / Instagram / TikTok)
  isExpiringSocialUrl(url) {
    return /(fbcdn\.net|scontent|cdninstagram\.com|tiktokcdn\.com)/i.test(url || "");
  },

  // ดึง File ID จากลิงก์ Google Drive ทุกรูปแบบ
  extractDriveFileId(url) {
    const u = (url || "").trim();
    if (!u) return "";
    const m1 = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m1 && m1[1]) return m1[1];
    const m2 = u.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:.*&)?id=([a-zA-Z0-9_-]+)/);
    if (m2 && m2[1]) return m2[1];
    const m3 = u.match(/lh[3-6]\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
    if (m3 && m3[1]) return m3[1];
    return "";
  },

  // แปลงลิงก์ Google Drive เป็นลิงก์ตรง lh3 (ข้ามขั้นตอน redirect)
  toDriveDirectUrl(url) {
    const u = (url || "").trim();
    const id = this.extractDriveFileId(u);
    if (id) return `https://lh3.googleusercontent.com/d/${id}`;
    return u;
  },

  // แปลงข้อความตอบกลับจาก Apps Script เป็น JSON อย่างปลอดภัย
  async parseApiResponse(response) {
    const rawText = await response.text();
    try {
      return JSON.parse(rawText);
    } catch (e) {
      console.error("[DPAS] Apps Script ตอบกลับไม่ใช่ JSON:", rawText.slice(0, 300));
      return {
        success: false,
        message: "Apps Script ตอบกลับไม่ถูกต้อง (ตรวจสอบว่าได้ Deploy เป็น New version และเปิดสิทธิ์เข้าถึง Anyone แล้ว)"
      };
    }
  },

  // บีบอัดรูปภาพก่อนอัปโหลด (ลดขนาดไฟล์ ทำให้เปิดดูเร็วและไม่เปลืองพื้นที่)
  compressImage(file, maxWidth = 1000, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let width = img.width;
          let height = img.height;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
          resolve(canvas.toDataURL(mime, quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  },

  // อ่านไฟล์ทั่วไป (เช่น PDF, DOCX) เป็น Base64
  readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  },

  // อัปโหลดไฟล์ขึ้น Google Drive ผ่าน Apps Script API
  async uploadFile(file, subFolder = "General", autoCompressImage = true) {
    let base64Data = "";
    const isImage = file.type && file.type.startsWith("image/");

    if (isImage && autoCompressImage) {
      base64Data = await this.compressImage(file, 1000, 0.82);
    } else {
      base64Data = await this.readFileAsDataURL(file);
    }

    return await this.uploadBase64(base64Data, file.name, subFolder);
  },

  // ส่งข้อมูล Base64 ไปบันทึกยัง Google Drive
  async uploadBase64(base64Data, fileName = "file.jpg", subFolder = "General") {
    // กรณียังไม่ได้วาง URL ของ Apps Script จะคืนค่า Base64 กลับไปแสดงผลชั่วคราวก่อน
    if (!DRIVE_API_URL || DRIVE_API_URL.includes("ใส่_WEB_APP_URL")) {
      console.warn("[DPAS] ยังไม่ได้ตั้งค่า DRIVE_API_URL ใน js/app-core.js (ใช้ภาพในเครื่องชั่วคราว)");
      return {
        success: true,
        isLocalFallback: true,
        url: base64Data,
        viewUrl: base64Data,
        name: fileName
      };
    }

    try {
      const response = await fetch(DRIVE_API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "upload",
          subFolder: subFolder,
          name: `${Date.now()}_${fileName}`,
          data: base64Data
        })
      });

      return await this.parseApiResponse(response);
    } catch (err) {
      console.error("[DPAS] อัปโหลดขึ้น Drive ล้มเหลว:", err);
      return { success: false, message: err.message };
    }
  },

  // ส่งลิงก์รูปภาพภายนอก (เช่น Facebook CDN) ให้ Apps Script ดูดมาเก็บถาวรใน Google Drive
  async importImageFromUrl(imageUrl, subFolder = "General") {
    const cleanUrl = (imageUrl || "").trim();
    if (!DRIVE_API_URL || DRIVE_API_URL.includes("ใส่_WEB_APP_URL")) {
      return { success: false, message: "ยังไม่ได้ตั้งค่า DRIVE_API_URL ใน js/app-core.js" };
    }

    try {
      const response = await fetch(DRIVE_API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "importUrl",
          subFolder: subFolder,
          url: cleanUrl
        })
      });

      return await this.parseApiResponse(response);
    } catch (err) {
      console.error("[DPAS] ดูดรูปจาก URL ล้มเหลว:", err);
      return { success: false, message: err.message };
    }
  }
};

// ส่งสัญญาณแจ้งหน้าเว็บว่า Firebase พร้อมใช้งานแล้ว
window.dispatchEvent(new CustomEvent("dpas-core-ready"));
