# Struktur Presentasi Vlog – Arsitektur Cloud Computing Tahap 2
## Panduan untuk Video Presentasi PJBL

**Durasi Target:** 10-15 menit  
**Format:** Screen recording + voice over + slide presentation  
**Tools:** OBS Studio / Loom / Zoom Recording

---

## 📋 Outline Presentasi

### **Pembukaan (1-2 menit)**

#### Slide 1: Judul
```
Laporan Arsitektur Cloud Computing – Tahap Dua
Project-Based Learning (PJBL)
Sistem HUMAS Politeknik Negeri Lampung

Nama: [Nama Anda]
NIM: [NIM Anda]
Tanggal: 9 Desember 2026
```

**Script Pembukaan:**
> "Assalamualaikum warahmatullahi wabarakatuh, selamat pagi/siang. Pada kesempatan kali ini, saya akan mempresentasikan laporan tahap dua arsitektur cloud computing untuk proyek PJBL kami, yaitu Sistem Informasi Manajemen Humas Politeknik Negeri Lampung, atau yang kami sebut PRIMA."

---

### **Bagian 1: Ringkasan Proyek (2-3 menit)**

#### Slide 2: Gambaran Proyek
```
PRIMA – Public Relations Information Management Application

🎯 Tujuan:
- Sistem manajemen kehumasan terpusat
- Real-time monitoring & tracking
- Multi-platform (Web + Mobile)

👥 Pengguna:
- Admin Humas (Web Dashboard)
- Anggota Tim (Mobile App)
```

**Visual:** Screenshot halaman login web & mobile app

**Script:**
> "PRIMA adalah sistem informasi manajemen kehumasan yang dirancang untuk memudahkan Admin Humas dalam mengelola kegiatan liputan, jadwal tim, dokumentasi, dan pelaporan secara real-time. Sistem ini terdiri dari tiga komponen utama: Backend API, Frontend Admin Panel, dan Mobile Application."

#### Slide 3: Arsitektur Multi-Platform
```
┌─────────────────┐
│  Frontend Web   │  Next.js 14
│  Admin Panel    │  Port 3000
└────────┬────────┘
         │ REST API + SSE
         ▼
┌─────────────────┐      ┌──────────────┐
│   Backend API   │◄────►│  PostgreSQL  │
│   NestJS        │      │  Database    │
│   Port 3001     │      │  Port 5432   │
└────────┬────────┘      └──────────────┘
         │
         ├──────────────┐
         ▼              ▼
┌──────────────┐  ┌──────────────┐
│   Firebase   │  │   Mobile     │
│     FCM      │  │   Flutter    │
└──────────────┘  └──────────────┘
```

**Script:**
> "Arsitektur kami menggunakan pendekatan microservices-ready dengan NestJS sebagai backend API, Next.js untuk admin panel, dan Flutter untuk aplikasi mobile. Database menggunakan PostgreSQL dengan Prisma ORM. Untuk real-time communication, kami menggunakan Socket.io WebSocket dan Firebase Cloud Messaging untuk push notification."

---

### **Bagian 2: Pembaruan dari Tahap Sebelumnya (3-4 menit)**

#### Slide 4: Security Hardening
```
🔒 Keamanan yang Ditingkatkan:

✅ IDOR Prevention
✅ Approval Bypass Protection
✅ TOCTOU Mitigation
✅ Timing Attack Protection
✅ Helmet.js + CSP Headers
✅ Docker Non-Root User
✅ CI Security Audit
```

**Visual:** Screenshot kode security middleware, commit GitHub

**Script:**
> "Pada tahap dua ini, kami melakukan hardening keamanan yang signifikan. Kami menutup celah IDOR pada endpoint kegiatan, mencegah approval bypass dengan validasi role-based access control, dan mitigasi TOCTOU pada validasi check-in GPS. Kami juga mengimplementasikan Helmet.js untuk HTTP headers keamanan dan menjalankan container Docker sebagai non-root user untuk mengurangi attack surface."

#### Slide 5: Push Notification & Deep Link
```
📱 Firebase Cloud Messaging (FCM):

✅ Background notification handler
✅ Deep-link routing
✅ FCM token sync
✅ Notification → Detail Kegiatan
```

**Visual:** Demo notifikasi di HP, tap notifikasi → buka detail kegiatan

**Script:**
> "Salah satu fitur utama yang kami tambahkan adalah push notification menggunakan Firebase Cloud Messaging. Notifikasi tetap diterima meskipun aplikasi tertutup, dan ketika user tap notifikasi, aplikasi langsung membuka halaman detail kegiatan terkait melalui deep-link routing. Ini meningkatkan user experience secara signifikan."

#### Slide 6: Session Persistence
```
🔑 Persistent Session (30 Hari):

✅ JWT token dengan file mirror
✅ SharedPreferences + file fallback
✅ Sliding refresh mechanism
✅ Auto-extend on activity
```

**Visual:** Diagram alur session management, screenshot kode

**Script:**
> "Kami juga menyelesaikan masalah session persistence. Sebelumnya, beberapa perangkat Android mengalami session hilang setelah app ditutup karena SharedPreferences tidak persist ke disk. Solusi kami adalah implementasi file mirror di getApplicationSupportDirectory, sehingga token disimpan di dua tempat: SharedPreferences dan file. Jika prefs kosong, token direstore dari file."

#### Slide 7: File Upload & Storage
```
📁 File Management:

✅ Direct VPS upload (/uploads)
✅ Cloudinary integration
✅ JSON body limit: 20MB
✅ Image compression
```

**Visual:** Demo upload foto, screenshot folder uploads di VPS

**Script:**
> "Untuk file upload, kami menyediakan dua opsi: direct upload ke VPS untuk dokumen besar, dan Cloudinary untuk foto dengan auto-optimization. Kami juga menaikkan batas JSON body ke 20MB untuk mendukung upload surat masuk yang berukuran besar."

---

### **Bagian 3: Diagram & Komponen Cloud (2-3 menit)**

#### Slide 8: Cloud Infrastructure
```
☁️ Cloud Infrastructure:

🖥️ VPS (Ubuntu 22.04)
   - 2 vCPU, 4GB RAM, 80GB SSD
   - Provider: Abyte Cloud
   - Domain: web-yuda-154384.abyte.my.id

🗄️ PostgreSQL 16
   - 2GB allocated
   - Daily backup

📦 Storage
   - 10GB local (VPS)
   - 10GB Cloudinary (free tier)

🔔 Firebase FCM
   - Unlimited push notifications
   - Free tier
```

**Visual:** Diagram infrastruktur cloud, screenshot VPS control panel

**Script:**
> "Infrastruktur cloud kami menggunakan VPS Ubuntu dengan spesifikasi 2 vCPU, 4GB RAM, dan 80GB SSD. Database PostgreSQL 16 berjalan di container Docker dengan daily backup. Untuk storage, kami menggunakan kombinasi local storage di VPS dan Cloudinary untuk image optimization. Semua layanan menggunakan free tier yang cukup untuk skala kecil-menengah."

#### Slide 9: Data Flow
```
🔄 Alur Data Check-in:

1. Mobile → Ambil GPS + Selfie
2. POST /api/activities/:id/check-in
3. Backend → Validasi JWT + GPS radius
4. Save to PostgreSQL
5. Send FCM notification to Admin
6. Response → Mobile success message
```

**Visual:** Sequence diagram, demo check-in flow

**Script:**
> "Ini adalah alur data check-in kegiatan. Anggota membuka aplikasi mobile, sistem mengambil koordinat GPS dan foto selfie, kemudian mengirim ke backend API. Backend memvalidasi JWT token dan radius GPS menggunakan Haversine formula, menyimpan ke database, dan mengirim notifikasi ke Admin melalui FCM. Seluruh proses ini terjadi dalam waktu kurang dari 1 detik."

---

### **Bagian 4: Status Implementasi (2-3 menit)**

#### Slide 10: Backend Status
```
✅ Backend (NestJS) – PRODUCTION READY

Modul:
✅ Auth (JWT + Refresh Token)
✅ Activities (Check-in + Geofencing)
✅ Content Plans
✅ Equipment Loans
✅ Live Location (WebSocket)
✅ Notifications (FCM)
✅ Reports & Dashboard

Endpoint: https://web-yuda-154384.abyte.my.id/api
```

**Visual:** Screenshot Swagger UI, API response

**Script:**
> "Backend kami sudah production-ready dengan 11 modul utama. Semua endpoint terdokumentasi di Swagger UI dan dapat diakses di URL yang tertera. Kami juga menyediakan metrics endpoint untuk monitoring performa server."

#### Slide 11: Frontend & Mobile Status
```
✅ Frontend (Next.js 14) – DEPLOYED
   - 12 halaman utama
   - Deployed di Vercel
   - URL: project-humas-app.vercel.app

✅ Mobile (Flutter) – PRODUCTION APK
   - 15+ fitur utama
   - APK size: 64 MB
   - Terinstall di 3 perangkat
```

**Visual:** Screenshot web dashboard, mobile app screens

**Script:**
> "Frontend admin panel sudah deployed di Vercel dengan 12 halaman utama. Aplikasi mobile Flutter sudah dalam bentuk APK production dengan ukuran 64 MB dan sudah terinstall di 3 perangkat Android untuk testing."

---

### **Bagian 5: Keamanan & Monitoring (2 menit)**

#### Slide 12: Security Features
```
🛡️ Keamanan:

✅ JWT Authentication (30 hari)
✅ Role-Based Access Control
✅ Rate Limiting (100 req/min)
✅ Helmet.js + CSP
✅ CORS Whitelist
✅ SQL Injection Prevention (Prisma)
✅ IDOR Prevention
✅ HTTPS Only (Let's Encrypt)
```

**Visual:** Screenshot security headers, rate limit response

**Script:**
> "Keamanan adalah prioritas utama kami. Kami mengimplementasikan JWT authentication dengan sliding refresh, role-based access control, rate limiting untuk mencegah brute force attack, dan berbagai proteksi lainnya. Semua komunikasi menggunakan HTTPS dengan SSL certificate dari Let's Encrypt."

#### Slide 13: Monitoring & Logging
```
📊 Monitoring:

✅ Audit Logger Middleware
✅ Metrics Endpoint (/api/system/metrics)
✅ Web Monitoring Dashboard
✅ PM2 Process Manager
✅ Session Diagnostics (Mobile)
```

**Visual:** Screenshot monitoring dashboard, PM2 logs

**Script:**
> "Untuk monitoring, kami menyediakan audit logger middleware yang mencatat setiap request, metrics endpoint untuk monitoring performa real-time, dan web monitoring dashboard. Process manager PM2 memastikan aplikasi tetap running dengan auto-restart jika crash."

---

### **Bagian 6: Estimasi Biaya (1-2 menit)**

#### Slide 14: Cost Breakdown
```
💰 Estimasi Biaya Bulanan:

VPS (2vCPU, 4GB RAM): Rp 150.000
Domain: Rp 0 (free subdomain)
SSL: Rp 0 (Let's Encrypt)
Firebase FCM: Rp 0 (free tier)
Cloudinary: Rp 0 (free tier)
GitHub Actions: Rp 0 (free tier)
Vercel: Rp 0 (free tier)

TOTAL: Rp 150.000/bulan
```

**Visual:** Tabel biaya, pie chart

**Script:**
> "Total biaya operasional cloud kami hanya Rp 150.000 per bulan, didominasi oleh VPS. Semua layanan lain menggunakan free tier yang cukup untuk skala hingga 1000 users. Ini sangat cost-effective untuk sistem enterprise seperti ini."

---

### **Bagian 7: Kendala & Rencana Tindak Lanjut (2 menit)**

#### Slide 15: Kendala yang Ditemui
```
⚠️ Kendala Teknis:

1. SharedPreferences persistence issue → RESOLVED
2. Firebase Admin configuration → RESOLVED
3. Geofencing accuracy → RESOLVED
4. WebSocket connection drops → PARTIAL
5. Large file upload timeout → RESOLVED
```

**Script:**
> "Dalam pengembangan, kami menemui beberapa kendala teknis. Masalah SharedPreferences persistence kami selesaikan dengan file mirror. Firebase configuration juga sudah resolved. Untuk WebSocket connection drops saat app di-background, masih ada beberapa edge cases yang sedang kami investigasi."

#### Slide 16: Rencana Tahap 3
```
🚀 Rencana Tahap 3:

Priority HIGH:
✅ Certificate Pinning
✅ Biometric Authentication
✅ Redis Caching
✅ Database Indexing

Priority MEDIUM:
✅ Sentry Integration
✅ Offline Mode
✅ Multi-language Support

Priority LOW:
✅ Kubernetes Migration
✅ E2E Testing
```

**Visual:** Roadmap timeline, Gantt chart

**Script:**
> "Untuk tahap tiga, kami berencana melakukan security hardening lebih lanjut dengan certificate pinning dan biometric authentication. Kami juga akan mengoptimasi performa dengan Redis caching dan database indexing. Monitoring akan ditingkatkan dengan Sentry integration. Semua ini ditargetkan selesai dalam 10 minggu."

---

### **Penutup (1 menit)**

#### Slide 17: Kesimpulan
```
✅ Kesimpulan:

1. Arsitektur cloud production-ready
2. Security hardening implemented
3. Real-time features active
4. Cost-effective (Rp 150k/bulan)
5. Scalable for future growth
```

**Script:**
> "Sebagai kesimpulan, arsitektur cloud computing tahap dua kami sudah production-ready dengan security hardening, real-time features, dan cost-effective. Sistem ini scalable untuk pertumbuhan user di masa depan."

#### Slide 18: Demo & Q&A
```
🎬 Live Demo

🔗 Links:
- Backend: web-yuda-154384.abyte.my.id/api
- Frontend: project-humas-app.vercel.app
- GitHub: github.com/Hendi-Firmansah333/Project-Humas-App

Terima Kasih
Wassalamualaikum warahmatullahi wabarakatuh
```

**Visual:** QR code ke GitHub repo, live demo aplikasi

**Script:**
> "Sekarang saya akan memberikan demo singkat aplikasi. [Lakukan demo: login, check-in kegiatan, lihat live location, terima notifikasi]. Demikian presentasi saya, terima kasih atas perhatiannya. Wassalamualaikum warahmatullahi wabarakatuh."

---

## 🎥 Tips Recording

### Setup Recording
1. **Screen Resolution:** 1920x1080 (Full HD)
2. **Audio:** Gunakan headset/mic eksternal
3. **Background:** Bersihkan desktop, close unnecessary apps
4. **Lighting:** Pastikan wajah terlihat jelas (jika pakai webcam)

### Tools Rekomendasi
- **OBS Studio:** Free, powerful, customizable
- **Loom:** Easy, cloud-based, auto-upload
- **Zoom:** Record meeting, share screen
- **Canva:** Buat slide presentasi

### Checklist Sebelum Recording
- [ ] Slide presentasi sudah siap
- [ ] Script sudah dilatih (minimal 2x)
- [ ] Demo aplikasi sudah dicek
- [ ] Internet stabil
- [ ] Mic test OK
- [ ] Close notifikasi HP
- [ ] Notify orang rumah (jangan ganggu)

### Editing Tips
- Gunakan **Capcut** atau **DaVinci Resolve** (free)
- Tambahkan **subtitle** untuk accessibility
- Insert **screenshot** saat menjelaskan kode
- Tambahkan **background music** (volume rendah)
- Export: MP4, 1080p, 30fps

---

## 📊 Slide Design Tips

### Color Scheme
- **Primary:** #003D58 (Navy Blue - Polinela brand)
- **Secondary:** #5EEAD4 (Teal - Accent)
- **Background:** #F8FAFC (Light gray)
- **Text:** #0F172A (Dark slate)

### Font
- **Headings:** Plus Jakarta Sans (Bold)
- **Body:** Plus Jakarta Sans (Regular)
- **Code:** JetBrains Mono

### Layout
- **Rule of thirds:** Jangan taruh semua di tengah
- **White space:** Beri napas antar elemen
- **Consistency:** Gunakan template yang sama
- **Visual hierarchy:** Judul > Subjudul > Body

---

## 📝 Checklist Final

### Konten
- [ ] Semua 6 bagian sudah dibahas
- [ ] Diagram arsitektur jelas
- [ ] Demo aplikasi berfungsi
- [ ] Screenshot bukti implementasi
- [ ] Estimasi biaya akurat

### Teknis
- [ ] Audio jelas (no echo, no noise)
- [ ] Video smooth (no lag)
- [ ] Slide readable (font size OK)
- [ ] Durasi 10-15 menit
- [ ] File size reasonable (<500MB)

### Submit
- [ ] Upload ke Google Drive
- [ ] Share link ke dosen
- [ ] Backup ke storage lain
- [ ] Submit sebelum deadline

---

**Good luck with your presentation! 🎓✨**
