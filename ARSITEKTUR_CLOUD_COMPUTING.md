<<<<<<< HEAD
# Arsitektur Cloud Computing — PRIMA HUMAS Polinela

> Tanggal: 12 Desember 2026

---

## Gambaran Umum

Sistem PRIMA menggunakan arsitektur **3-tier cloud** yang di-deploy di atas satu VPS Ubuntu, dengan layanan pihak ketiga (Firebase, Cloudinary) untuk fitur spesifik.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     VPS Ubuntu (web-yuda-154384.abyte.my.id)            │
│                                                                         │
│   ┌──────────┐     ┌──────────────────┐     ┌───────────────────────┐  │
│   │  Nginx   │────▶│  Frontend        │     │  Backend              │  │
│   │  Reverse │     │  Next.js 16      │     │  NestJS + Prisma      │  │
│   │  Proxy   │     │  Docker :3000    │     │  Docker/PM2 :3001     │  │
│   │  + SSL   │     └──────────────────┘     │                       │  │
│   └──────────┘                               │  ┌─────────────────┐  │  │
│        │                                     │  │ PostgreSQL 16   │  │  │
│        │                                     │  │ Docker :5432    │  │  │
│        │                                     │  └─────────────────┘  │  │
│        │                                     └───────────┬───────────┘  │
│        │                                                 │              │
│   ┌────▼─────────────────────────────────────────────────▼──────────┐   │
│   │                    Docker Bridge Network (humas_network)         │   │
│   └─────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│   Volume: humas_pg_data (database) │ humas_uploads (file upload)       │
└─────────────────────────────────────────────────────────────────────────┘
         │                          │                        │
         │ HTTPS                    │ FCM Push               │ File Upload
         │                          │                        │
    ┌────▼─────┐          ┌────────▼────────┐      ┌────────▼──────┐
    │  Client  │          │  Firebase Cloud  │      │   Cloudinary  │
    │  Mobile  │          │  Messaging (FCM) │      │   (CDN Foto)  │
    │  Flutter │          │  Google Infra    │      │               │
    │  Android │          └─────────────────┘      └───────────────┘
    └──────────┘
```

---

## Layer 1: Compute — VPS & Containerization

### VPS (Virtual Private Server)

| Spesifikasi | Detail |
|-------------|--------|
| Provider | Abyte Cloud |
| OS | Ubuntu |
| Domain | `web-yuda-154384.abyte.my.id` |
| CPU | 2 vCPU |
| RAM | 4 GB |
| Storage | 80 GB SSD |

### Containerization (Docker)

Proyek menggunakan **Docker Compose** ([docker-compose.yml](docker-compose.yml)) dengan 3 service yang berjalan di isolated container:

| Container | Image | Port | Fungsi |
|-----------|-------|------|--------|
| `humas_postgres` | `postgres:16-alpine` | 5432 (localhost only) | Database PostgreSQL |
| `humas_backend` | Custom (Node 20 Alpine) | 3001 | REST API + SSE |
| `humas_frontend` | Custom (Node 20 Alpine) | 3000 | Web Admin Panel |

### Multi-stage Docker Build

Setiap Dockerfile menggunakan 2 stage untuk mengurangi ukuran image akhir:

1. **Builder stage** — install dependencies, compile, build
2. **Runner stage** — hanya berisi artifact hasil build, berjalan sebagai **non-root user** (`node`) untuk keamanan

```dockerfile
# Backend Dockerfile
FROM node:20-alpine AS builder    → npm ci, prisma generate, npm run build
FROM node:20-alpine AS runner     → USER node, hanya copy dist/ + node_modules/
```

```dockerfile
# Frontend Dockerfile
FROM node:20-alpine AS builder    → npm ci, npm run build
FROM node:20-alpine AS runner     → USER node, hanya copy .next/ + public/
```

### Process Management

- Backend di VPS dijalankan via **PM2** (Process Manager 2) dengan mode `fork`
- Auto-restart jika crash (`restart: unless-stopped` di Docker, PM2 auto-restart)
- Health check otomatis setiap 30 detik via `curl /api/health`

```bash
# PM2 Status
┌────┬──────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name             │ mode     │ ↺    │ status    │ cpu      │ memory   │
├────┼──────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ humas-backend    │ fork     │ 301  │ online    │ 0%       │ 18.2mb   │
└────┴──────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘
```

---

## Layer 2: Networking — Reverse Proxy & Security

### Nginx sebagai Reverse Proxy

```
Client Request (HTTPS)
    │
    ▼
Nginx (SSL Termination — Let's Encrypt)
    │
    ├── /api/*        → Backend NestJS :3001
    ├── /*            → Frontend Next.js :3000
    └── /monitor/*    → Static HTML (controller-Server)
```

### Keamanan Jaringan

| Mekanisme | Implementasi | Lokasi Kode |
|-----------|-------------|-------------|
| SSL/TLS | Let's Encrypt (auto-renew) | Nginx config |
| CORS | Whitelist origin dinamis dari env | `backend/src/main.ts` |
| Helmet.js | HTTP security headers (X-Frame, CSP, dll) | `backend/src/main.ts` |
| Rate Limiting | 400 req/60s per IP (`@nestjs/throttler`) | `backend/src/app.module.ts` |
| Body Parser Limit | 20 MB (untuk upload surat besar) | `backend/src/main.ts` |
| Non-root Container | `USER node` di Dockerfile | `backend/Dockerfile`, `frontend/Dockerfile` |
| SQL Injection Prevention | Prisma ORM (parameterized queries) | Semua service |
| IDOR Prevention | Validasi ownership pada endpoint sensitif | `activities.service.ts` |
| TOCTOU Mitigation | `SELECT ... FOR UPDATE` di transaction check-in | `activities.service.ts` |

### Konfigurasi CORS

```typescript
// backend/src/main.ts
app.enableCors({
  origin: (origin, callback) => {
    // Cek terhadap ALLOWED_ORIGINS, CORS_ORIGIN, FRONTEND_URL
    // Dev: izinkan localhost/127.0.0.1
    // Prod: hanya origin yang di-whitelist
  },
  credentials: true,
});
```

---

## Layer 3: Application — Backend API (NestJS)

Backend adalah **monolithic REST API** dengan modul-modul berikut:

```
backend/src/
├── auth/              → JWT + persistent session (30 hari) + sliding refresh
├── users/             → CRUD user + RBAC (SUPER_ADMIN, ADMIN, USER)
├── activities/        → Kegiatan + check-in GPS + approval workflow
├── content-plans/     → Perencanaan konten media sosial
├── schedules/         → Jadwal piket tim
├── equipment-loans/   → Peminjaman peralatan
├── live-location/     → Tracking lokasi real-time
├── notifications/     → In-app notification + FCM push
├── reports/           → Laporan & export
├── dashboard/         → Statistik & agregasi
├── incoming-letters/  → Manajemen surat masuk
├── events/            → SSE (Server-Sent Events) realtime
├── uploads/           → File upload handler
├── system/            → Monitoring & health check
└── common/            → Middleware, filters, interceptors, mappers
```

### Endpoint Utama

| Endpoint | Method | Fungsi |
|----------|--------|--------|
| `/api/auth/login` | POST | Login (username + password) |
| `/api/auth/refresh` | POST | Refresh JWT token |
| `/api/activities` | GET/POST | List & create kegiatan |
| `/api/activities/:id` | GET/PATCH | Detail & update kegiatan |
| `/api/activities/:id/check-in` | POST | Presensi GPS + selfie |
| `/api/activities/:id/documentation` | POST | Upload dokumentasi |
| `/api/activities/:id/assign-team` | POST | Assign PIC & anggota |
| `/api/activities/:id/approve-finish` | POST | Persetujuan akhir |
| `/api/content-plans` | GET/POST | List & create content plan |
| `/api/schedules` | GET/POST | List & create jadwal |
| `/api/equipment-loans` | GET/POST | List & create peminjaman |
| `/api/live-location` | GET/POST | Lokasi real-time |
| `/api/notifications` | GET | List notifikasi user |
| `/api/notifications/test-push` | POST | Test push FCM |
| `/api/fcm/register-token` | POST | Register device token |
| `/api/events/stream` | GET | SSE real-time stream |
| `/api/system/metrics` | GET | Server metrics |
| `/api/health` | GET | Health check |
| `/api/docs` | GET | Swagger UI |

### Real-time Communication (SSE)

Menggunakan **SSE (Server-Sent Events)**, bukan WebSocket:

```typescript
// backend/src/events/realtime-events.service.ts
export type RealtimeScope =
  | 'activities'
  | 'contentPlans'
  | 'schedules'
  | 'notifications'
  | 'teamLocations';
```

**Karakteristik:**
- Heartbeat setiap 25 detik untuk menjaga koneksi tetap hidup
- Version tracking di tabel `RealtimeVersion` untuk sinkronisasi multi-instance
- Support serverless polling fallback (8 detik interval) jika SSE tidak tersedia
- Emit event setelah setiap operasi CRUD

```
Client ──SSE GET /api/events/stream──▶ Server
       ◀── data: {scope:'connected', action:'ready'} ──
       ◀── data: {scope:'activities', action:'updated'} ──
       ◀── data: {scope:'ping', action:'heartbeat'} ───── (setiap 25s)
```

---

## Layer 4: Database — PostgreSQL 16

### Konfigurasi

| Parameter | Nilai |
|-----------|-------|
| Engine | PostgreSQL 16 |
| Docker Image | `postgres:16-alpine` |
| Database | `Polihumas` |
| User | `humas` |
| Port | 5432 (localhost only, tidak expose ke internet) |
| ORM | Prisma (parameterized queries → immune SQL injection) |

### Persistent Storage

- **Data volume:** `humas_pg_data` (Docker volume, tidak hilang saat container restart)
- **Backup directory:** `./backend/prisma/backups` (mount dari host)
- **Health check:** `pg_isready` setiap 10 detik

### Skema Database (Tabel Utama)

```
┌──────────────┐     ┌──────────────────┐     ┌────────────────┐
│     User     │     │    Activity      │     │   Attendance   │
├──────────────┤     ├──────────────────┤     ├────────────────┤
│ id           │     │ id               │     │ id             │
│ fullName     │     │ title            │     │ userId    ─────┤──▶ User
│ username     │     │ date             │     │ activityId ────┤──▶ Activity
│ password     │     │ startTime        │     │ status         │
│ role         │     │ endTime          │     │ latitude       │
│ status       │     │ status           │     │ longitude      │
│ avatar       │     │ location         │     │ distance        │
│ fcmToken     │     │ category         │     │ selfieUrl      │
│ ...          │     │ picId       ─────┤──▶ │ notes          │
└──────────────┘     │ isManual         │     └────────────────┘
                     │ radius           │
                     │ latitude         │     ┌────────────────┐
                     │ longitude        │     │  Notification  │
                     └──────────────────┘     ├────────────────┤
                            │                 │ id             │
                     ┌──────┴───────┐        │ userId    ─────┤──▶ User
                     ▼              ▼        │ title          │
              ┌─────────────┐ ┌──────────┐  │ message        │
              │ActivityMember│ │  Media   │  │ type           │
              ├─────────────┤ ├──────────┤  │ link           │
              │ id          │ │ id       │  │ relatedEntityId│
              │ activityId  │ │activityId│  │ isRead         │
              │ userId      │ │ fileName │  │ createdAt      │
              │ role        │ │ fileUrl  │  └────────────────┘
              │ checkInStatus│ │ fileType│
              │ checkInTime │ │ uploaderId│ ┌────────────────┐
              └─────────────┘ └──────────┘ │  DeviceToken   │
                                           ├────────────────┤
              ┌─────────────┐              │ id             │
              │ ContentPlan │              │ userId    ─────┤──▶ User
              ├─────────────┤              │ token (unique) │
              │ id          │              │ platform       │
              │ title       │              │ createdAt      │
              │ description │              └────────────────┘
              │ platform    │
              │ scheduledAt │              ┌────────────────┐
              │ status      │              │  AuditLog      │
              │ createdById │              ├────────────────┤
              └─────────────┘              │ id             │
                                           │ userId         │
              ┌─────────────┐              │ action         │
              │  Schedule   │              │ entity         │
              ├─────────────┤              │ entityId       │
              │ id          │              │ oldValue (JSON)│
              │ dayOfWeek   │              │ newValue (JSON)│
              │ shiftType   │              │ createdAt      │
              │ memberIds   │              └────────────────┘
              │ ...         │
              └─────────────┘              ┌────────────────┐
                                           │RealtimeVersion │
              ┌─────────────┐              ├────────────────┤
              │EquipmentLoan│              │ scope          │
              ├─────────────┤              │ versionTs      │
              │ id          │              │ updatedAt      │
              │ activityId  │              └────────────────┘
              │ userId      │
              │ borrowerName│
              │ status      │
              │ borrowDate  │
              │ returnDate  │
              └─────────────┘
```

---

## Layer 5: External Cloud Services

### A. Firebase Cloud Messaging (FCM) — Push Notification

```
Backend (NestJS)                    Firebase Server              Mobile (Flutter)
      │                                  │                            │
      │── Firebase Admin SDK ───────────▶│                            │
      │   sendEachForMulticast()         │── FCM Push ──────────────▶│
      │                                  │                            │
      │                                  │   ◀── token register ─────│
      │◀── POST /api/fcm/register ──────│                            │
```

**Server-side** (`backend/src/notifications/push-notification.service.ts`):
- Firebase Admin SDK diinisialisasi dari `FIREBASE_SERVICE_ACCOUNT_JSON` atau file JSON
- Token perangkat disimpan di tabel `DeviceToken`
- Multicast batch (max 500 token per batch)
- Auto-cleanup token invalid

**Konfigurasi Firebase di `.env`:**
```env
# Opsi A (disarankan): tempel seluruh isi file JSON service account
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"mobile-app-d547d",...}

# Opsi B: path ke file JSON service account
FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json

# Opsi C: tiga variabel terpisah
FIREBASE_PROJECT_ID=mobile-app-d547d
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@mobile-app-d547d.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

**Client-side** (`mobile/lib/services/fcm_service.dart`):
- `firebase_messaging` untuk FCM foreground + background
- `flutter_local_notifications` untuk notifikasi lokal
- Background handler: `firebaseMessagingBackgroundHandler` (tetap jalan saat app terminated)
- Deep-link: tap notifikasi → navigasi ke detail kegiatan/content plan
- Auto token refresh & sync ke backend

**Payload FCM:**
```json
{
  "notification": { "title": "...", "body": "..." },
  "android": {
    "priority": "high",
    "notification": {
      "channelId": "prima_notifications",
      "clickAction": "FLUTTER_NOTIFICATION_CLICK",
      "sound": "default"
    }
  },
  "data": {
    "title": "...",
    "body": "...",
    "type": "INFO",
    "link": "/activities/12",
    "entity_type": "activity",
    "entity_id": "12"
  }
}
```

### B. Cloudinary — CDN untuk Foto & Dokumen

```
Mobile (Selfie/Dokumentasi)
    │
    ├── Upload langsung ke Cloudinary (HTTPS)
    │       → Dapat URL HTTPS
    │
    └── POST /api/activities/:id/check-in
            Body: { latitude, longitude, photoUrl: "https://res.cloudinary.com/..." }
```

- Free tier: 10 GB storage + 25 GB bandwidth/bulan
- Auto-optimization: WebP format, responsive images

### C. Google Maps API — Peta Live Location

```dart
// mobile/lib/config/api_config.dart
static const String googleMapsApiKey = 'AIzaSy...';
```

Digunakan di mobile app untuk render peta pada fitur live location tracking.

---

## Layer 6: CI/CD — GitHub Actions

### Workflow 1: Security & Build Audit

**File:** `.github/workflows/security-audit.yml`

**Trigger:** Push atau PR ke branch `main`

```
Push/PR ke main
  │
  ├── Job: backend-security (ubuntu-latest)
  │     ├── npm ci
  │     ├── npx prisma generate
  │     ├── npx tsc --noEmit
  │     ├── npm test --passWithNoTests
  │     └── npm audit --audit-level=high
  │
  └── Job: frontend-security (ubuntu-latest)
        ├── npm ci
        ├── npx tsc --noEmit
        └── npm audit --audit-level=high
```

### Workflow 2: iOS IPA Build

**File:** `.github/workflows/build-ios-ipa.yml`

**Trigger:** Manual (`workflow_dispatch`)

```
Manual trigger
  │
  └── Job: build-ios-ipa (macos-latest)
        ├── Checkout repository
        ├── Setup Flutter (stable)
        ├── Decode iOS Firebase config (dari GitHub Secrets)
        ├── flutter pub get
        ├── flutter build ios --config-only --release --no-codesign
        ├── pod install (CocoaPods)
        ├── flutter build ios --release --no-codesign
        ├── Package Runner.app → PRIMA.ipa
        └── Upload artifact (retention: 30 hari)
```

---

## Layer 7: Monitoring & Observability

### Server Metrics Endpoint

```
GET /api/system/metrics
{
  "uptime": 86400,
  "memoryUsage": { "rss": 245678912, "heapTotal": 123456789, "heapUsed": 98765432 },
  "cpuUsage": { "user": 12345, "system": 6789 },
  "databaseConnections": 15,
  "activeSockets": 8,
  "requestsPerMinute": 45
}
```

### Audit Logger Middleware

```typescript
// backend/src/common/middleware/audit-logger.middleware.ts
// Mencatat setiap request:
{
  timestamp: "2026-12-12T10:30:00.000Z",
  method: "POST",
  path: "/api/activities/15/check-in",
  statusCode: 201,
  latency: "245ms",
  ip: "180.214.xx.xx",
  userAgent: "Mozilla/5.0...",
  userId: 42
}
```

### Web Monitoring Dashboard

- **URL:** `https://web-yuda-154384.abyte.my.id/monitor/`
- Metrics real-time:
  - CPU usage (%)
  - Memory usage (MB)
  - Disk usage (GB)
  - Network I/O (KB/s)
  - Active connections
  - Request rate (req/min)

### PM2 Process Manager

```bash
$ pm2 list
┌────┬──────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name             │ mode     │ ↺    │ status    │ cpu      │ memory   │
├────┼──────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ humas-backend    │ fork     │ 301  │ online    │ 0%       │ 18.2mb   │
└────┴──────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘

$ pm2 logs humas-backend    # Real-time log output
$ pm2 monit                 # Terminal-based monitoring
```

### Session Diagnostics (Mobile)

- Bug icon di login screen → dump session state
- Fields: token presence, is_logged_in, last_active, onboarding, prefs mode, events log

---

## Alur Data End-to-End

### Alur 1: Admin Buat Kegiatan → Notifikasi ke Mobile

```
Admin (Web)                    Backend (VPS)                    Firebase              Mobile
    │                              │                               │                     │
    │── POST /api/activities ─────▶│                               │                     │
    │                              │── prisma.activity.create ────▶│ DB                  │
    │                              │── prisma.notification.create ─▶│ DB                 │
    │                              │── pushService.sendForNotif()──▶│                     │
    │                              │   (Firebase Admin SDK)         │── FCM Push ────────▶│
    │◀── 201 Created ─────────────│                               │                     │── Notifikasi muncul
    │                              │── SSE emit 'activities' ─────▶│                     │── Deep link ke detail
    │                              │                               │                     │
```

### Alur 2: Anggota Check-in Kegiatan

```
Mobile                         Backend (VPS)                    Cloudinary
    │                              │                               │
    │── Ambil GPS + Selfie ───────▶│                               │
    │                              │                               │
    │── Upload selfie ─────────────────────────────────────────────▶│
    │◀── URL HTTPS ────────────────────────────────────────────────│
    │                              │                               │
    │── POST /api/activities/:id/check-in ──▶│                     │
    │   { latitude, longitude, selfieUrl }   │                     │
    │                              │── Validasi JWT                │
    │                              │── Haversine distance check    │
    │                              │── Cek waktu (±15 menit)      │
    │                              │── Cek duplikasi check-in     │
    │                              │── prisma.attendance.create ──▶│ DB
    │◀── 201 { success: true } ───│                               │
```

### Alur 3: Real-time Sync (SSE)

```
Mobile/Web                      Backend (VPS)
    │                              │
    │── GET /api/events/stream ───▶│
    │◀── {scope:'connected'} ─────│
    │                              │
    │   (Admin update kegiatan)    │
    │                              │── eventsService.emit('activities')
    │◀── {scope:'activities', ────│         → SSE push ke semua subscriber
    │      action:'updated'}       │
    │                              │
    │── Mobile sync data ─────────▶│
    │   GET /api/activities?since= │
    │◀── Delta data ──────────────│
```

### Alur 4: Live Location Tracking

```
Mobile A                       Backend (VPS)                    Mobile B / Web
    │                              │                               │
    │── POST /api/live-location ──▶│                               │
    │   { latitude, longitude }    │                               │
    │                              │── Simpan ke DB/cache          │
    │                              │── SSE emit 'teamLocations' ──▶│
    │                              │                               │── Update peta real-time
```

---

## Ringkasan Teknologi per Layer

| Layer | Teknologi | Peran di Cloud |
|-------|-----------|----------------|
| **Infrastructure** | VPS Ubuntu (Abyte Cloud) | Compute & hosting |
| **Containerization** | Docker + Docker Compose | Service isolation & reproducibility |
| **Process Manager** | PM2 | Auto-restart, log management |
| **Reverse Proxy** | Nginx + Let's Encrypt SSL | SSL termination, routing |
| **Backend Runtime** | Node.js 20 + NestJS | REST API + SSE |
| **ORM** | Prisma | Database access (parameterized) |
| **Database** | PostgreSQL 16 | Persistent data store |
| **Realtime** | SSE (Server-Sent Events) | Live sync tanpa WebSocket overhead |
| **Push Notification** | Firebase Cloud Messaging | Background push ke mobile |
| **File Storage** | VPS local + Cloudinary | Hybrid: upload besar di VPS, foto di CDN |
| **Maps** | Google Maps API | Peta live location |
| **CI/CD** | GitHub Actions | Automated build, test, audit |
| **Frontend Hosting** | VPS Docker / Vercel | Web admin panel |
| **Mobile** | Flutter (Android/iOS) | Cross-platform native app |
| **Security** | Helmet, JWT, RBAC, bcrypt | Multi-layer security |
| **Monitoring** | Custom metrics + PM2 logs | Observability |

---

## Estimasi Biaya Cloud

| Layanan | Spesifikasi | Biaya/Bulan | Keterangan |
|---------|-------------|-------------|------------|
| VPS | 2 vCPU, 4 GB RAM, 80 GB SSD | Rp 150.000 | Provider: Abyte Cloud |
| Domain | Subdomain | Rp 0 | web-yuda-154384.abyte.my.id |
| SSL Certificate | Let's Encrypt | Rp 0 | Auto-renew |
| Firebase FCM | Unlimited push | Rp 0 | Free tier |
| Cloudinary | 10 GB storage + 25 GB bandwidth | Rp 0 | Free tier |
| GitHub Actions | 2000 menit/bulan | Rp 0 | Free tier |
| Google Maps API | $200 credit/bulan | Rp 0 | Free tier |
| **TOTAL** | | **Rp 150.000** | Untuk <1000 user |

---

## Skalabilitas

### Kapasitas Saat Ini

| Metrik | Nilai |
|--------|-------|
| Concurrent users | 50–100 |
| Requests/minute | 500–1000 |
| Database size | <1 GB (current), max 10 GB |
| Upload storage | 10 GB local VPS |

### Strategi Scaling

| Level | Strategi | Implementasi |
|-------|----------|-------------|
| **Vertical** | Upgrade VPS | 4 vCPU / 8 GB RAM (Rp 300.000/bulan) |
| **Horizontal** | Load balancer + multiple backend | Nginx upstream + PM2 cluster mode |
| **Database** | Read replicas + connection pooling | PgBouncer + replica PostgreSQL |
| **CDN** | Cloudflare | Static assets & caching |
| **Cache** | Redis | Live location, dashboard stats, session |

---

## Referensi File Penting

| File | Fungsi |
|------|--------|
| `docker-compose.yml` | Orkestrasi Docker (Postgres + Backend + Frontend) |
| `backend/Dockerfile` | Multi-stage build backend (Node 20 Alpine) |
| `frontend/Dockerfile` | Multi-stage build frontend (Node 20 Alpine) |
| `backend/.env` | Konfigurasi database, JWT, Firebase |
| `backend/vercel.json` | Konfigurasi deploy Vercel (fallback) |
| `backend/src/main.ts` | Bootstrap NestJS (CORS, Helmet, Swagger, port) |
| `backend/src/app.module.ts` | Root module (semua imports + throttling) |
| `backend/src/events/realtime-events.service.ts` | SSE realtime (scopes, versioning, heartbeat) |
| `backend/src/notifications/push-notification.service.ts` | FCM push (init, send, register token) |
| `mobile/lib/config/api_config.dart` | Konfigurasi API URL, Google Maps, Mapbox |
| `mobile/lib/services/fcm_service.dart` | Client FCM (register, show, deep-link) |
| `.github/workflows/security-audit.yml` | CI: security audit backend + frontend |
| `.github/workflows/build-ios-ipa.yml` | CI: build iOS IPA (manual trigger) |
=======
# Arsitektur Cloud Computing — PRIMA HUMAS Polinela

> Tanggal: 12 Desember 2026

---

## Gambaran Umum

Sistem PRIMA menggunakan arsitektur **3-tier cloud** yang di-deploy di atas satu VPS Ubuntu, dengan layanan pihak ketiga (Firebase, Cloudinary) untuk fitur spesifik.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     VPS Ubuntu (web-yuda-154384.abyte.my.id)            │
│                                                                         │
│   ┌──────────┐     ┌──────────────────┐     ┌───────────────────────┐  │
│   │  Nginx   │────▶│  Frontend        │     │  Backend              │  │
│   │  Reverse │     │  Next.js 16      │     │  NestJS + Prisma      │  │
│   │  Proxy   │     │  Docker :3000    │     │  Docker/PM2 :3001     │  │
│   │  + SSL   │     └──────────────────┘     │                       │  │
│   └──────────┘                               │  ┌─────────────────┐  │  │
│        │                                     │  │ PostgreSQL 16   │  │  │
│        │                                     │  │ Docker :5432    │  │  │
│        │                                     │  └─────────────────┘  │  │
│        │                                     └───────────┬───────────┘  │
│        │                                                 │              │
│   ┌────▼─────────────────────────────────────────────────▼──────────┐   │
│   │                    Docker Bridge Network (humas_network)         │   │
│   └─────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│   Volume: humas_pg_data (database) │ humas_uploads (file upload)       │
└─────────────────────────────────────────────────────────────────────────┘
         │                          │                        │
         │ HTTPS                    │ FCM Push               │ File Upload
         │                          │                        │
    ┌────▼─────┐          ┌────────▼────────┐      ┌────────▼──────┐
    │  Client  │          │  Firebase Cloud  │      │   Cloudinary  │
    │  Mobile  │          │  Messaging (FCM) │      │   (CDN Foto)  │
    │  Flutter │          │  Google Infra    │      │               │
    │  Android │          └─────────────────┘      └───────────────┘
    └──────────┘
```

---

## Layer 1: Compute — VPS & Containerization

### VPS (Virtual Private Server)

| Spesifikasi | Detail |
|-------------|--------|
| Provider | Abyte Cloud |
| OS | Ubuntu |
| Domain | `web-yuda-154384.abyte.my.id` |
| CPU | 0.5 vCPU |
| RAM | 1 GB |
| Storage | 10 GB SSD |

### Containerization (Docker)

Proyek menggunakan **Docker Compose** ([docker-compose.yml](docker-compose.yml)) dengan 3 service yang berjalan di isolated container:

| Container | Image | Port | Fungsi |
|-----------|-------|------|--------|
| `humas_postgres` | `postgres:16-alpine` | 5432 (localhost only) | Database PostgreSQL |
| `humas_backend` | Custom (Node 20 Alpine) | 3001 | REST API + SSE |
| `humas_frontend` | Custom (Node 20 Alpine) | 3000 | Web Admin Panel |

### Multi-stage Docker Build

Setiap Dockerfile menggunakan 2 stage untuk mengurangi ukuran image akhir:

1. **Builder stage** — install dependencies, compile, build
2. **Runner stage** — hanya berisi artifact hasil build, berjalan sebagai **non-root user** (`node`) untuk keamanan

```dockerfile
# Backend Dockerfile
FROM node:20-alpine AS builder    → npm ci, prisma generate, npm run build
FROM node:20-alpine AS runner     → USER node, hanya copy dist/ + node_modules/
```

```dockerfile
# Frontend Dockerfile
FROM node:20-alpine AS builder    → npm ci, npm run build
FROM node:20-alpine AS runner     → USER node, hanya copy .next/ + public/
```

### Process Management

- Backend di VPS dijalankan via **PM2** (Process Manager 2) dengan mode `fork`
- Auto-restart jika crash (`restart: unless-stopped` di Docker, PM2 auto-restart)
- Health check otomatis setiap 30 detik via `curl /api/health`

```bash
# PM2 Status
┌────┬──────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name             │ mode     │ ↺    │ status    │ cpu      │ memory   │
├────┼──────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ humas-backend    │ fork     │ 301  │ online    │ 0%       │ 18.2mb   │
└────┴──────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘
```

---

## Layer 2: Networking — Reverse Proxy & Security

### Nginx sebagai Reverse Proxy

```
Client Request (HTTPS)
    │
    ▼
Nginx (SSL Termination — Let's Encrypt)
    │
    ├── /api/*        → Backend NestJS :3001
    ├── /*            → Frontend Next.js :3000
    └── /monitor/*    → Static HTML (controller-Server)
```

### Keamanan Jaringan

| Mekanisme | Implementasi | Lokasi Kode |
|-----------|-------------|-------------|
| SSL/TLS | Let's Encrypt (auto-renew) | Nginx config |
| CORS | Whitelist origin dinamis dari env | `backend/src/main.ts` |
| Helmet.js | HTTP security headers (X-Frame, CSP, dll) | `backend/src/main.ts` |
| Rate Limiting | 400 req/60s per IP (`@nestjs/throttler`) | `backend/src/app.module.ts` |
| Body Parser Limit | 20 MB (untuk upload surat besar) | `backend/src/main.ts` |
| Non-root Container | `USER node` di Dockerfile | `backend/Dockerfile`, `frontend/Dockerfile` |
| SQL Injection Prevention | Prisma ORM (parameterized queries) | Semua service |
| IDOR Prevention | Validasi ownership pada endpoint sensitif | `activities.service.ts` |
| TOCTOU Mitigation | `SELECT ... FOR UPDATE` di transaction check-in | `activities.service.ts` |

### Konfigurasi CORS

```typescript
// backend/src/main.ts
app.enableCors({
  origin: (origin, callback) => {
    // Cek terhadap ALLOWED_ORIGINS, CORS_ORIGIN, FRONTEND_URL
    // Dev: izinkan localhost/127.0.0.1
    // Prod: hanya origin yang di-whitelist
  },
  credentials: true,
});
```

---

## Layer 3: Application — Backend API (NestJS)

Backend adalah **monolithic REST API** dengan modul-modul berikut:

```
backend/src/
├── auth/              → JWT + persistent session (30 hari) + sliding refresh
├── users/             → CRUD user + RBAC (SUPER_ADMIN, ADMIN, USER)
├── activities/        → Kegiatan + check-in GPS + approval workflow
├── content-plans/     → Perencanaan konten media sosial
├── schedules/         → Jadwal piket tim
├── equipment-loans/   → Peminjaman peralatan
├── live-location/     → Tracking lokasi real-time
├── notifications/     → In-app notification + FCM push
├── reports/           → Laporan & export
├── dashboard/         → Statistik & agregasi
├── incoming-letters/  → Manajemen surat masuk
├── events/            → SSE (Server-Sent Events) realtime
├── uploads/           → File upload handler
├── system/            → Monitoring & health check
└── common/            → Middleware, filters, interceptors, mappers
```

### Endpoint Utama

| Endpoint | Method | Fungsi |
|----------|--------|--------|
| `/api/auth/login` | POST | Login (username + password) |
| `/api/auth/refresh` | POST | Refresh JWT token |
| `/api/activities` | GET/POST | List & create kegiatan |
| `/api/activities/:id` | GET/PATCH | Detail & update kegiatan |
| `/api/activities/:id/check-in` | POST | Presensi GPS + selfie |
| `/api/activities/:id/documentation` | POST | Upload dokumentasi |
| `/api/activities/:id/assign-team` | POST | Assign PIC & anggota |
| `/api/activities/:id/approve-finish` | POST | Persetujuan akhir |
| `/api/content-plans` | GET/POST | List & create content plan |
| `/api/schedules` | GET/POST | List & create jadwal |
| `/api/equipment-loans` | GET/POST | List & create peminjaman |
| `/api/live-location` | GET/POST | Lokasi real-time |
| `/api/notifications` | GET | List notifikasi user |
| `/api/notifications/test-push` | POST | Test push FCM |
| `/api/fcm/register-token` | POST | Register device token |
| `/api/events/stream` | GET | SSE real-time stream |
| `/api/system/metrics` | GET | Server metrics |
| `/api/health` | GET | Health check |
| `/api/docs` | GET | Swagger UI |

### Real-time Communication (SSE)

Menggunakan **SSE (Server-Sent Events)**, bukan WebSocket:

```typescript
// backend/src/events/realtime-events.service.ts
export type RealtimeScope =
  | 'activities'
  | 'contentPlans'
  | 'schedules'
  | 'notifications'
  | 'teamLocations';
```

**Karakteristik:**
- Heartbeat setiap 25 detik untuk menjaga koneksi tetap hidup
- Version tracking di tabel `RealtimeVersion` untuk sinkronisasi multi-instance
- Support serverless polling fallback (8 detik interval) jika SSE tidak tersedia
- Emit event setelah setiap operasi CRUD

```
Client ──SSE GET /api/events/stream──▶ Server
       ◀── data: {scope:'connected', action:'ready'} ──
       ◀── data: {scope:'activities', action:'updated'} ──
       ◀── data: {scope:'ping', action:'heartbeat'} ───── (setiap 25s)
```

---

## Layer 4: Database — PostgreSQL 16

### Konfigurasi

| Parameter | Nilai |
|-----------|-------|
| Engine | PostgreSQL 16 |
| Docker Image | `postgres:16-alpine` |
| Database | `Polihumas` |
| User | `humas` |
| Port | 5432 (localhost only, tidak expose ke internet) |
| ORM | Prisma (parameterized queries → immune SQL injection) |

### Persistent Storage

- **Data volume:** `humas_pg_data` (Docker volume, tidak hilang saat container restart)
- **Backup directory:** `./backend/prisma/backups` (mount dari host)
- **Health check:** `pg_isready` setiap 10 detik

### Skema Database (Tabel Utama)

```
┌──────────────┐     ┌──────────────────┐     ┌────────────────┐
│     User     │     │    Activity      │     │   Attendance   │
├──────────────┤     ├──────────────────┤     ├────────────────┤
│ id           │     │ id               │     │ id             │
│ fullName     │     │ title            │     │ userId    ─────┤──▶ User
│ username     │     │ date             │     │ activityId ────┤──▶ Activity
│ password     │     │ startTime        │     │ status         │
│ role         │     │ endTime          │     │ latitude       │
│ status       │     │ status           │     │ longitude      │
│ avatar       │     │ location         │     │ distance        │
│ fcmToken     │     │ category         │     │ selfieUrl      │
│ ...          │     │ picId       ─────┤──▶ │ notes          │
└──────────────┘     │ isManual         │     └────────────────┘
                     │ radius           │
                     │ latitude         │     ┌────────────────┐
                     │ longitude        │     │  Notification  │
                     └──────────────────┘     ├────────────────┤
                            │                 │ id             │
                     ┌──────┴───────┐        │ userId    ─────┤──▶ User
                     ▼              ▼        │ title          │
              ┌─────────────┐ ┌──────────┐  │ message        │
              │ActivityMember│ │  Media   │  │ type           │
              ├─────────────┤ ├──────────┤  │ link           │
              │ id          │ │ id       │  │ relatedEntityId│
              │ activityId  │ │activityId│  │ isRead         │
              │ userId      │ │ fileName │  │ createdAt      │
              │ role        │ │ fileUrl  │  └────────────────┘
              │ checkInStatus│ │ fileType│
              │ checkInTime │ │ uploaderId│ ┌────────────────┐
              └─────────────┘ └──────────┘ │  DeviceToken   │
                                           ├────────────────┤
              ┌─────────────┐              │ id             │
              │ ContentPlan │              │ userId    ─────┤──▶ User
              ├─────────────┤              │ token (unique) │
              │ id          │              │ platform       │
              │ title       │              │ createdAt      │
              │ description │              └────────────────┘
              │ platform    │
              │ scheduledAt │              ┌────────────────┐
              │ status      │              │  AuditLog      │
              │ createdById │              ├────────────────┤
              └─────────────┘              │ id             │
                                           │ userId         │
              ┌─────────────┐              │ action         │
              │  Schedule   │              │ entity         │
              ├─────────────┤              │ entityId       │
              │ id          │              │ oldValue (JSON)│
              │ dayOfWeek   │              │ newValue (JSON)│
              │ shiftType   │              │ createdAt      │
              │ memberIds   │              └────────────────┘
              │ ...         │
              └─────────────┘              ┌────────────────┐
                                           │RealtimeVersion │
              ┌─────────────┐              ├────────────────┤
              │EquipmentLoan│              │ scope          │
              ├─────────────┤              │ versionTs      │
              │ id          │              │ updatedAt      │
              │ activityId  │              └────────────────┘
              │ userId      │
              │ borrowerName│
              │ status      │
              │ borrowDate  │
              │ returnDate  │
              └─────────────┘
```

---

## Layer 5: External Cloud Services

### A. Firebase Cloud Messaging (FCM) — Push Notification

```
Backend (NestJS)                    Firebase Server              Mobile (Flutter)
      │                                  │                            │
      │── Firebase Admin SDK ───────────▶│                            │
      │   sendEachForMulticast()         │── FCM Push ──────────────▶│
      │                                  │                            │
      │                                  │   ◀── token register ─────│
      │◀── POST /api/fcm/register ──────│                            │
```

**Server-side** (`backend/src/notifications/push-notification.service.ts`):
- Firebase Admin SDK diinisialisasi dari `FIREBASE_SERVICE_ACCOUNT_JSON` atau file JSON
- Token perangkat disimpan di tabel `DeviceToken`
- Multicast batch (max 500 token per batch)
- Auto-cleanup token invalid

**Konfigurasi Firebase di `.env`:**
```env
# Opsi A (disarankan): tempel seluruh isi file JSON service account
FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"mobile-app-d547d",...}

# Opsi B: path ke file JSON service account
FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json

# Opsi C: tiga variabel terpisah
FIREBASE_PROJECT_ID=mobile-app-d547d
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@mobile-app-d547d.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

**Client-side** (`mobile/lib/services/fcm_service.dart`):
- `firebase_messaging` untuk FCM foreground + background
- `flutter_local_notifications` untuk notifikasi lokal
- Background handler: `firebaseMessagingBackgroundHandler` (tetap jalan saat app terminated)
- Deep-link: tap notifikasi → navigasi ke detail kegiatan/content plan
- Auto token refresh & sync ke backend

**Payload FCM:**
```json
{
  "notification": { "title": "...", "body": "..." },
  "android": {
    "priority": "high",
    "notification": {
      "channelId": "prima_notifications",
      "clickAction": "FLUTTER_NOTIFICATION_CLICK",
      "sound": "default"
    }
  },
  "data": {
    "title": "...",
    "body": "...",
    "type": "INFO",
    "link": "/activities/12",
    "entity_type": "activity",
    "entity_id": "12"
  }
}
```

### B. Cloudinary — CDN untuk Foto & Dokumen

```
Mobile (Selfie/Dokumentasi)
    │
    ├── Upload langsung ke Cloudinary (HTTPS)
    │       → Dapat URL HTTPS
    │
    └── POST /api/activities/:id/check-in
            Body: { latitude, longitude, photoUrl: "https://res.cloudinary.com/..." }
```

- Free tier: 10 GB storage + 25 GB bandwidth/bulan
- Auto-optimization: WebP format, responsive images

### C. Google Maps API — Peta Live Location

```dart
// mobile/lib/config/api_config.dart
static const String googleMapsApiKey = 'AIzaSy...';
```

Digunakan di mobile app untuk render peta pada fitur live location tracking.

---

## Layer 6: CI/CD — GitHub Actions

### Workflow 1: Security & Build Audit

**File:** `.github/workflows/security-audit.yml`

**Trigger:** Push atau PR ke branch `main`

```
Push/PR ke main
  │
  ├── Job: backend-security (ubuntu-latest)
  │     ├── npm ci
  │     ├── npx prisma generate
  │     ├── npx tsc --noEmit
  │     ├── npm test --passWithNoTests
  │     └── npm audit --audit-level=high
  │
  └── Job: frontend-security (ubuntu-latest)
        ├── npm ci
        ├── npx tsc --noEmit
        └── npm audit --audit-level=high
```

### Workflow 2: iOS IPA Build

**File:** `.github/workflows/build-ios-ipa.yml`

**Trigger:** Manual (`workflow_dispatch`)

```
Manual trigger
  │
  └── Job: build-ios-ipa (macos-latest)
        ├── Checkout repository
        ├── Setup Flutter (stable)
        ├── Decode iOS Firebase config (dari GitHub Secrets)
        ├── flutter pub get
        ├── flutter build ios --config-only --release --no-codesign
        ├── pod install (CocoaPods)
        ├── flutter build ios --release --no-codesign
        ├── Package Runner.app → PRIMA.ipa
        └── Upload artifact (retention: 30 hari)
```

---

## Layer 7: Monitoring & Observability

### Server Metrics Endpoint

```
GET /api/system/metrics
{
  "uptime": 86400,
  "memoryUsage": { "rss": 245678912, "heapTotal": 123456789, "heapUsed": 98765432 },
  "cpuUsage": { "user": 12345, "system": 6789 },
  "databaseConnections": 15,
  "activeSockets": 8,
  "requestsPerMinute": 45
}
```

### Audit Logger Middleware

```typescript
// backend/src/common/middleware/audit-logger.middleware.ts
// Mencatat setiap request:
{
  timestamp: "2026-12-12T10:30:00.000Z",
  method: "POST",
  path: "/api/activities/15/check-in",
  statusCode: 201,
  latency: "245ms",
  ip: "180.214.xx.xx",
  userAgent: "Mozilla/5.0...",
  userId: 42
}
```

### Web Monitoring Dashboard

- **URL:** `https://web-yuda-154384.abyte.my.id/monitor/`
- Metrics real-time:
  - CPU usage (%)
  - Memory usage (MB)
  - Disk usage (GB)
  - Network I/O (KB/s)
  - Active connections
  - Request rate (req/min)

### PM2 Process Manager

```bash
$ pm2 list
┌────┬──────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
│ id │ name             │ mode     │ ↺    │ status    │ cpu      │ memory   │
├────┼──────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
│ 0  │ humas-backend    │ fork     │ 301  │ online    │ 0%       │ 18.2mb   │
└────┴──────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘

$ pm2 logs humas-backend    # Real-time log output
$ pm2 monit                 # Terminal-based monitoring
```

### Session Diagnostics (Mobile)

- Bug icon di login screen → dump session state
- Fields: token presence, is_logged_in, last_active, onboarding, prefs mode, events log

---

## Alur Data End-to-End

### Alur 1: Admin Buat Kegiatan → Notifikasi ke Mobile

```
Admin (Web)                    Backend (VPS)                    Firebase              Mobile
    │                              │                               │                     │
    │── POST /api/activities ─────▶│                               │                     │
    │                              │── prisma.activity.create ────▶│ DB                  │
    │                              │── prisma.notification.create ─▶│ DB                 │
    │                              │── pushService.sendForNotif()──▶│                     │
    │                              │   (Firebase Admin SDK)         │── FCM Push ────────▶│
    │◀── 201 Created ─────────────│                               │                     │── Notifikasi muncul
    │                              │── SSE emit 'activities' ─────▶│                     │── Deep link ke detail
    │                              │                               │                     │
```

### Alur 2: Anggota Check-in Kegiatan

```
Mobile                         Backend (VPS)                    Cloudinary
    │                              │                               │
    │── Ambil GPS + Selfie ───────▶│                               │
    │                              │                               │
    │── Upload selfie ─────────────────────────────────────────────▶│
    │◀── URL HTTPS ────────────────────────────────────────────────│
    │                              │                               │
    │── POST /api/activities/:id/check-in ──▶│                     │
    │   { latitude, longitude, selfieUrl }   │                     │
    │                              │── Validasi JWT                │
    │                              │── Haversine distance check    │
    │                              │── Cek waktu (±15 menit)      │
    │                              │── Cek duplikasi check-in     │
    │                              │── prisma.attendance.create ──▶│ DB
    │◀── 201 { success: true } ───│                               │
```

### Alur 3: Real-time Sync (SSE)

```
Mobile/Web                      Backend (VPS)
    │                              │
    │── GET /api/events/stream ───▶│
    │◀── {scope:'connected'} ─────│
    │                              │
    │   (Admin update kegiatan)    │
    │                              │── eventsService.emit('activities')
    │◀── {scope:'activities', ────│         → SSE push ke semua subscriber
    │      action:'updated'}       │
    │                              │
    │── Mobile sync data ─────────▶│
    │   GET /api/activities?since= │
    │◀── Delta data ──────────────│
```

### Alur 4: Live Location Tracking

```
Mobile A                       Backend (VPS)                    Mobile B / Web
    │                              │                               │
    │── POST /api/live-location ──▶│                               │
    │   { latitude, longitude }    │                               │
    │                              │── Simpan ke DB/cache          │
    │                              │── SSE emit 'teamLocations' ──▶│
    │                              │                               │── Update peta real-time
```

---

## Ringkasan Teknologi per Layer

| Layer | Teknologi | Peran di Cloud |
|-------|-----------|----------------|
| **Infrastructure** | VPS Ubuntu (Abyte Cloud) | Compute & hosting |
| **Containerization** | Docker + Docker Compose | Service isolation & reproducibility |
| **Process Manager** | PM2 | Auto-restart, log management |
| **Reverse Proxy** | Nginx + Let's Encrypt SSL | SSL termination, routing |
| **Backend Runtime** | Node.js 20 + NestJS | REST API + SSE |
| **ORM** | Prisma | Database access (parameterized) |
| **Database** | PostgreSQL 16 | Persistent data store |
| **Realtime** | SSE (Server-Sent Events) | Live sync tanpa WebSocket overhead |
| **Push Notification** | Firebase Cloud Messaging | Background push ke mobile |
| **File Storage** | VPS local + Cloudinary | Hybrid: upload besar di VPS, foto di CDN |
| **Maps** | Google Maps API | Peta live location |
| **CI/CD** | GitHub Actions | Automated build, test, audit |
| **Frontend Hosting** | VPS Docker / Vercel | Web admin panel |
| **Mobile** | Flutter (Android/iOS) | Cross-platform native app |
| **Security** | Helmet, JWT, RBAC, bcrypt | Multi-layer security |
| **Monitoring** | Custom metrics + PM2 logs | Observability |

---

## Estimasi Biaya Cloud

| Layanan | Spesifikasi | Biaya/Bulan | Keterangan |
|---------|-------------|-------------|------------|
| NAT VPS (LXC) | 0.5 vCPU, 1 GB RAM, 10 GB SSD (Ubuntu 26.04 LTS) | Rp 10.000 | Provider: Abyte Cloud (NAT Port 49500-49599, IPv6) |
| Domain | Subdomain | Rp 0 | web-yuda-154384.abyte.my.id |
| SSL Certificate | Let's Encrypt | Rp 0 | Auto-renew |
| Firebase FCM | Unlimited push | Rp 0 | Free tier |
| Cloudinary | 10 GB storage + 25 GB bandwidth | Rp 0 | Free tier |
| GitHub Actions | 2000 menit/bulan | Rp 0 | Free tier |
| Google Maps API | $200 credit/bulan | Rp 0 | Free tier |
| **TOTAL** | | **Rp 10.000** | Untuk <1000 user |

---

## Skalabilitas

### Kapasitas Saat Ini

| Metrik | Nilai |
|--------|-------|
| Concurrent users | 50–100 |
| Requests/minute | 500–1000 |
| Database size | <1 GB (current), max 10 GB |
| Upload storage | 10 GB local VPS |

### Strategi Scaling

| Level | Strategi | Implementasi |
|-------|----------|-------------|
| **Vertical** | Upgrade VPS | 4 vCPU / 8 GB RAM (Rp 300.000/bulan) |
| **Horizontal** | Load balancer + multiple backend | Nginx upstream + PM2 cluster mode |
| **Database** | Read replicas + connection pooling | PgBouncer + replica PostgreSQL |
| **CDN** | Cloudflare | Static assets & caching |
| **Cache** | Redis | Live location, dashboard stats, session |

---

## Referensi File Penting

| File | Fungsi |
|------|--------|
| `docker-compose.yml` | Orkestrasi Docker (Postgres + Backend + Frontend) |
| `backend/Dockerfile` | Multi-stage build backend (Node 20 Alpine) |
| `frontend/Dockerfile` | Multi-stage build frontend (Node 20 Alpine) |
| `backend/.env` | Konfigurasi database, JWT, Firebase |
| `backend/vercel.json` | Konfigurasi deploy Vercel (fallback) |
| `backend/src/main.ts` | Bootstrap NestJS (CORS, Helmet, Swagger, port) |
| `backend/src/app.module.ts` | Root module (semua imports + throttling) |
| `backend/src/events/realtime-events.service.ts` | SSE realtime (scopes, versioning, heartbeat) |
| `backend/src/notifications/push-notification.service.ts` | FCM push (init, send, register token) |
| `mobile/lib/config/api_config.dart` | Konfigurasi API URL, Google Maps, Mapbox |
| `mobile/lib/services/fcm_service.dart` | Client FCM (register, show, deep-link) |
| `.github/workflows/security-audit.yml` | CI: security audit backend + frontend |
| `.github/workflows/build-ios-ipa.yml` | CI: build iOS IPA (manual trigger) |
>>>>>>> 6489730ed0011196d502fbdbb1e182f502042a47
