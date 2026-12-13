# Rangkuman Struktur VPS & Permasalahan Sistem HUMASS

> Tanggal: 12 Desember 2026

---

## 1. Arsitektur Deployment VPS

```
VPS: deploy@web-yuda (Ubuntu)
├── Domain: web-yuda-154384.abyte.my.id
├── ~/apps/Project-Humas-App/
│   ├── backend/          → NestJS + Prisma (PM2: humas-backend, port 3001)
│   ├── frontend/         → Next.js (port 3000)
│   └── docker-compose.yml → PostgreSQL 16 + Backend + Frontend
├── Process Manager: PM2 (humas-backend, fork mode)
├── Database: PostgreSQL 16 (docker: humas_postgres)
└── Reverse Proxy: Nginx → https://web-yuda-154384.abyte.my.id/api/
```

### Stack Lengkap

| Layer | Teknologi | Status |
|-------|-----------|--------|
| Mobile App | Flutter/Dart (PRIMA.apk) | APK lokal, belum publish Play Store |
| Frontend Web | Next.js 16 | Docker container |
| Backend API | NestJS + Prisma ORM | PM2 process (restart 301x) |
| Database | PostgreSQL 16 | Docker volume |
| Realtime | SSE (Server-Sent Events) | Aktif |
| Push Notification | Firebase Cloud Messaging | **Belum aktif** |
| Auth | JWT + Persistent Session | Aktif |

### Modul Backend (NestJS)

| Modul | Path | Fungsi |
|-------|------|--------|
| Auth | `backend/src/auth/` | Login, JWT, persistent session |
| Users | `backend/src/users/` | Manajemen user & role (RBAC) |
| Activities | `backend/src/activities/` | Kegiatan, check-in, dokumentasi, persetujuan |
| Schedules | `backend/src/schedules/` | Jadwal harian |
| Content Plans | `backend/src/content-plans/` | Perencanaan konten |
| Equipment Loans | `backend/src/equipment-loans/` | Peminjaman peralatan |
| Live Location | `backend/src/live-location/` | Pelacakan lokasi real-time |
| Notifications | `backend/src/notifications/` | Notifikasi in-app + push FCM |
| Reports | `backend/src/reports/` | Laporan kegiatan |
| Dashboard | `backend/src/dashboard/` | Statistik dashboard |
| Incoming Letters | `backend/src/incoming-letters/` | Surat masuk |
| Events | `backend/src/events/` | SSE realtime events |
| Uploads | `backend/src/uploads/` | Upload file & media |
| System | `backend/src/system/` | Monitoring sistem |

---

## 2. Permasalahan #1: Notifikasi Push Tidak Muncul di Mobile

### Gejala

Admin membuat kegiatan/penugasan dari website → notifikasi tersimpan di database tapi **tidak muncul sebagai push notification** di aplikasi mobile.

### Akar Penyebab (4 Titik)

| No | Penyebab | File | Status |
|----|----------|------|--------|
| 1 | **Firebase Admin SDK belum terkonfigurasi** di VPS | `backend/src/notifications/push-notification.service.ts` (baris 52–122) | `firebaseConfigured: false` — semua variabel `FIREBASE_*` di `.env` masih dikomentari |
| 2 | **Notifikasi kegiatan manual tidak menyertakan `userId` target** | `backend/src/activities/activities.service.ts` (baris 406–423) | `prisma.notification.create` di `create()` hanya membuat notifikasi broadcast (tanpa `userId`), bukan per-anggota |
| 3 | **Fallback notifikasi lokal di mobile hanya SnackBar** | `mobile/lib/screens/main_shell.dart` (baris 59–86) | `onNewNotification` hanya menampilkan SnackBar, tidak memicu `showLocalNotification()` ke notification bar Android |
| 4 | **LDPlayer tidak punya Google Play Services** | Emulator | `FirebaseMessaging.instance.getToken()` gagal di emulator tanpa GPlay |

### Alur Notifikasi Saat Ini (Broken)

```
Admin buat kegiatan (website)
  → activities.service.ts create()
    → prisma.notification.create (broadcast, tanpa userId) ✅ tersimpan di DB
    → pushService.sendForNotifications()
      → ensureFirebaseInitialized() → FALSE → return (dilewati) ❌
        → FCM tidak terkirim ke device
          → Mobile app tidak terima push ❌
```

### Solusi yang Diperlukan

1. **VPS (P1):** Isi `FIREBASE_SERVICE_ACCOUNT_JSON` di `.env` dengan credential dari Firebase Console → Project Settings → Service Accounts → Generate new private key
2. **Backend (P2):** Ubah `create()` di `activities.service.ts` agar membuat notifikasi **per-anggota** (dengan `userId`) bukan hanya broadcast
3. **Mobile (P3):** Tambahkan `FcmService.instance.showLocalNotification()` di `onNewNotification` sebagai fallback ketika FCM server belum aktif

---

## 3. Permasalahan #2: Login Ulang Tiap Kali App Ditutup (LDPlayer)

### Gejala

Login → close app → buka lagi → muncul SplashScreen + Login + Persetujuan lagi (seharusnya langsung Beranda).

### Akar Penyebab (3 Kemungkinan)

| No | Penyebab | File | Keterangan |
|----|----------|------|------------|
| 1 | **APK yang terpasang di LDPlayer belum build terbaru** | — | File `PRIMA.apk` (build lama 30 Nov) vs `app-release.apk` (build terbaru 9 Des 18:32 yang sudah bypass SplashScreen). Jika yang terpasang masih yang lama, logika `main.dart` belum punya bypass. |
| 2 | **SharedPreferences jatuh ke memory fallback** | `mobile/lib/services/local_storage.dart` (baris 17–29) | Jika `SharedPreferences.getInstance()` gagal di emulator, data (`auth_token`, `is_logged_in`, `legal_consent_accepted`) disimpan di `_memory` (RAM) → hilang saat app ditutup. |
| 3 | **ADB LDPlayer belum aktif** | — | Tidak bisa inspeksi `/data/data/id.ac.polinela.humas.prima/shared_prefs/` untuk memastikan data tersimpan. |

### Alur Startup Saat Ini

```
main.dart → main()
  → LocalStorage.init()
    → SharedPreferences.getInstance() → GAGAL di LDPlayer?
      → fallback ke _memory (RAM)
  → AuthService.instance.load()
    → LocalStorage.getBool('is_logged_in') → null (karena _memory kosong setelah restart)
      → isLoggedIn = false
        → initialHome = SplashScreen ❌
```

### Logika Bypass yang Sudah Ada (main.dart baris 67–79)

```dart
if (AuthService.instance.isLoggedIn) {
  final hasPolicyConsent =
      await LegalConsentService.instance.hasAcceptedCurrentPolicy();
  if (hasPolicyConsent) {
    initialHome = const MainShell(); // ← Langsung Beranda, tanpa SplashScreen
  }
}
```

Logika ini **sudah benar**, tapi tidak berfungsi jika `SharedPreferences` tidak persisten di LDPlayer.

### Sinkronisasi Senyap di MainShell

Begitu masuk `MainShell`, aplikasi melakukan sinkronisasi di latar belakang:

```dart
// main_shell.dart initState()
unawaited(AuthService.instance.refreshSessionIfNeeded());    // Perpanjang sesi
unawaited(ApiService.instance.fetchProfile()...);            // Sinkron profil
unawaited(FcmService.instance.syncTokenWithBackend());       // Sinkron token FCM
unawaited(appData.refreshAll(simulateNetwork: false));       // Cache + server
```

---

## 4. Status Build & Deploy Terkini

| Komponen | Status | Detail |
|----------|--------|--------|
| Backend VPS | **Online** | PM2 humas-backend, 301 restart, 18.2 MB RAM |
| Backend Build | **Berhasil** | `nest build` sukses, `tsconfig.build.tsbuildinfo` dihapus & rebuild bersih |
| Mobile APK | **app-release.apk** (60.9 MB) | Sudah bypass SplashScreen saat login |
| dart analyze | **No issues found** | — |
| flutter test | **8/8 lolos** | `settings_and_auth_test.dart` + `realtime_sync_test.dart` |
| Firebase FCM | **Belum dikonfigurasi** | `firebaseConfigured: false` |
| ADB LDPlayer | **Belum aktif** | Butuh enable di Settings → Other settings → ADB debugging |

### Konfigurasi .env Backend (Firebase Section)

```env
# ── Push Notification (FCM) ─────────────────────────────────────────────
# WAJIB diisi agar notifikasi background terkirim ke aplikasi mobile.
# Ambil dari Firebase Console > Project mobile-app-d547d > Project Settings
# > Service accounts > Generate new private key, lalu isi salah satu opsi:

# Opsi A (disarankan): tempel seluruh isi file JSON service account
# FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"mobile-app-d547d",...}

# Opsi B: path ke file JSON service account
# FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json

# Opsi C: tiga variabel terpisah
# FIREBASE_PROJECT_ID=mobile-app-d547d
# FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@mobile-app-d547d.iam.gserviceaccount.com
# FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

> **Catatan:** Saat ini semua variabel Firebase masih dikomentari (belum diisi).

---

## 5. Langkah Lanjut yang Diperlukan

| Prioritas | Tindakan | File/Target | Estimasi |
|-----------|----------|-------------|----------|
| **P1** | Isi `FIREBASE_SERVICE_ACCOUNT_JSON` di `.env` VPS | `backend/.env` di VPS | 5 menit |
| **P2** | Perbaiki `activities.service.ts` → notifikasi per-anggota (dengan `userId`) saat create kegiatan | `backend/src/activities/activities.service.ts` | 15 menit |
| **P3** | Tambahkan fallback `showLocalNotification()` di `main_shell.dart` | `mobile/lib/screens/main_shell.dart` | 10 menit |
| **P4** | Enable ADB di LDPlayer → install `app-release.apk` terbaru → verifikasi SharedPreferences persisten | LDPlayer Settings | 5 menit |
| **P5** | (Opsional) Tambahkan logging di `local_storage.dart` untuk deteksi `SharedPreferences` gagal | `mobile/lib/services/local_storage.dart` | 5 menit |

### Detail Teknis Perbaikan

#### P1 — Konfigurasi Firebase di VPS

```bash
# Di VPS
cd ~/apps/Project-Humas-App/backend
# Download service account dari Firebase Console
# Lalu tambahkan ke .env:
echo 'FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"mobile-app-d547d",...}' >> .env
# Restart backend
pm2 restart humas-backend --update-env
```

#### P2 — Notifikasi Per-Anggota di activities.service.ts

Ubah bagian `create()` agar notifikasi ditujukan ke PIC dan semua anggota:

```typescript
// Sebelum (broadcast tanpa userId):
this.prisma.notification.create({
  data: {
    title: 'Penugasan Kegiatan Baru',
    message: `Kegiatan "${activity.title}"...`,
    type: 'INFO',
    link: `/activities/${activity.id}`,
  },
});

// Sesudah (per-anggota dengan userId):
const targetUserIds = [dto.picId, ...(dto.memberIds || [])];
const notifications = targetUserIds.map((uid) => ({
  userId: uid,
  title: 'Penugasan Kegiatan Baru',
  message: `Kegiatan "${activity.title}"...`,
  type: 'INFO' as const,
  link: `/activities/${activity.id}`,
}));
await this.prisma.notification.createMany({ data: notifications });
await this.pushService.sendForNotifications(notifications);
```

#### P3 — Fallback Notifikasi Lokal di main_shell.dart

```dart
// Sebelum (hanya SnackBar):
appData.onNewNotification = (notification) {
  ScaffoldMessenger.of(context).showSnackBar(...);
};

// Sesudah (tambah local notification sebagai fallback):
appData.onNewNotification = (notification) {
  // 1. SnackBar untuk notifikasi in-app
  ScaffoldMessenger.of(context).showSnackBar(...);
  // 2. Local notification ke notification bar Android
  FcmService.instance.showLocalNotification(
    title: notification.title,
    body: notification.message,
    payload: {
      'entity_type': notification.relatedEntityType ?? '',
      'entity_id': notification.relatedEntityId?.toString() ?? '',
    },
  );
};
```

#### P4 — Enable ADB di LDPlayer

1. Buka LDPlayer
2. Klik ikon **Settings** (Gear) di toolbar kanan
3. Pilih **Other settings** (Pengaturan Lain)
4. Ubah **ADB debugging** → **Open local connection**
5. Klik **Save** → LDPlayer akan restart
6. Verifikasi dari laptop:
   ```powershell
   adb connect emulator-5554
   adb devices
   # Harus muncul: emulator-5554  device
   ```
7. Install APK terbaru:
   ```powershell
   adb install -r app-release.apk
   ```

---

## 6. Diagram Arsitektur Keseluruhan

```
┌─────────────────────────────────────────────────────────────────┐
│                        VPS (web-yuda)                           │
│                                                                 │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐  │
│  │   Nginx      │    │  Frontend    │    │   Backend        │  │
│  │  (Reverse    │───▶│  Next.js     │    │   NestJS         │  │
│  │   Proxy)     │    │  :3000       │    │   :3001          │  │
│  └──────────────┘    └──────────────┘    └───────┬──────────┘  │
│                                                   │             │
│  ┌──────────────────────────────────────────────┐ │             │
│  │           PostgreSQL 16 (Docker)             │◀┘             │
│  │           Database: Polihumas                │               │
│  └──────────────────────────────────────────────┘               │
│                                                                 │
│  ┌──────────────────────────────────────────────┐               │
│  │     PM2: humas-backend (fork mode)           │               │
│  │     Firebase Admin SDK → FCM                 │               │
│  │     ⚠️ BELUM DIKONFIGURASI                   │               │
│  └──────────────────────────────────────────────┘               │
└─────────────────────────────────────────────────────────────────┘
                              │
                    HTTPS / API
                              │
         ┌────────────────────┼────────────────────┐
         │                    │                    │
    ┌────▼─────┐       ┌─────▼──────┐      ┌──────▼──────┐
    │  Web     │       │  Mobile    │      │  LDPlayer   │
    │  Browser │       │  Android   │      │  Emulator   │
    │          │       │  (HP Asli) │      │  ⚠️ No GPlay│
    └──────────┘       └────────────┘      └─────────────┘
```

---

## 7. Referensi File Penting

| File | Fungsi |
|------|--------|
| `backend/.env` | Konfigurasi database, JWT, Firebase |
| `backend/src/notifications/push-notification.service.ts` | Logic push FCM (init, send, register token) |
| `backend/src/notifications/notifications.service.ts` | CRUD notifikasi in-app |
| `backend/src/notifications/notifications.controller.ts` | Endpoint API notifikasi |
| `backend/src/activities/activities.service.ts` | Logic kegiatan (create, update, check-in, approve) |
| `mobile/lib/main.dart` | Entry point app, routing awal (Splash/Beranda/Login) |
| `mobile/lib/screens/main_shell.dart` | Shell utama app (tab navigation, sync, notification handler) |
| `mobile/lib/services/local_storage.dart` | Penyimpanan lokal (SharedPreferences + memory fallback) |
| `mobile/lib/services/auth_service.dart` | Manajemen status login & sesi |
| `mobile/lib/services/fcm_service.dart` | Client FCM (register token, show notification) |
| `mobile/lib/services/realtime_sync_service.dart` | SSE client untuk sinkronisasi real-time |
| `docker-compose.yml` | Orkestrasi Docker (Postgres + Backend + Frontend) |
