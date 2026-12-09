# PRIMA — Website Humas Polinela

Website profil sekaligus pusat informasi aplikasi **PRIMA Mobile** untuk Unit
Kehumasan & Publikasi Politeknik Negeri Lampung.

## Struktur proyek

```
.
├── index.html                 # Struktur halaman (markup saja)
├── README.md
└── assets
    ├── css
    │   └── style.css          # Seluruh gaya tampilan
    ├── js
    │   ├── config.js          # Konfigurasi (video, APK, URL web admin)
    │   └── main.js            # Interaksi & logika antarmuka
    ├── img
    │   ├── logo-humas.png
    │   ├── favicon.png
    │   ├── video-poster.jpg
    │   ├── screens          # Screenshot asli PRIMA Mobile (hero & Sorotan)
    │   └── README.md
    ├── video
    │   └── README.md          # Letakkan video demo di sini
    └── apk
        └── README.md          # Letakkan berkas APK di sini
```

## Menjalankan

Bisa langsung dengan membuka `index.html` di browser, atau menjalankan server
lokal (disarankan):

```bash
python -m http.server 8000
```

Lalu buka `http://localhost:8000`.

## Konfigurasi

Semua pengaturan ada di `assets/js/config.js`:

- `apkDownloadUrl` — tautan/berkas APK.
- `videoUrl` — berkas video atau tautan YouTube/Drive.
- `videoPosterUrl` — gambar poster video.
- `webAdminUrl` — alamat Portal Web Admin.
- Metadata rilis: versi, ukuran, Android minimal, tanggal rilis.

## Catatan

- Font Google (Sora, Plus Jakarta Sans, JetBrains Mono) memerlukan koneksi
  internet.
- Ikon SVG sengaja ditanam langsung di `index.html` agar tetap tampil saat
  halaman dibuka lewat `file://` (sprite SVG eksternal bisa diblokir browser).
- Semua path aset memakai path relatif, sehingga folder proyek bisa dipindah
  atau diunggah ke hosting statis tanpa perubahan.
