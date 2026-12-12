# Dokumentasi & Modul Backend HUMASS

Folder ini berisi sumber dan alat pembuat **Modul Pembelajaran Backend HUMASS**
(`../Modul_Pembelajaran_Backend_HUMASS.pdf`).

## Isi folder

| Berkas | Keterangan |
| --- | --- |
| `modul-backend.html` | Sumber tunggal dokumen: CSS cetak, 5 bagian, 31 bab, 202 subbab, daftar isi otomatis. |
| `assets/paged.polyfill.min.js` | Paged.js 0.4.3 (lokal, tanpa CDN) untuk pagination dan margin box. |
| `render-pdf.mjs` | Merender HTML menjadi PDF A4 memakai Chrome headless + DevTools Protocol. |
| `verify-pdf.mjs` | Memeriksa hasil render: jumlah halaman, overflow, nomor TOC, dan footer. |
| `final-check.mjs` | Uji struktur: 5 bagian, 31 bab, tautan TOC, duplikasi ID. |

## Membuat ulang PDF

Prasyarat: Node.js 20+ dan Google Chrome terpasang. Dari folder ini:

```powershell
node render-pdf.mjs .\modul-backend.html ..\..\Modul_Pembelajaran_Backend_HUMASS.pdf
```

Secara bawaan PDF ditulis ke root proyek. Untuk mengambil screenshot halaman
pertama (opsional), tambahkan folder tujuan dan jumlah halaman:

```powershell
node render-pdf.mjs .\modul-backend.html ..\..\Modul_Pembelajaran_Backend_HUMASS.pdf "$env:TEMP\shots" 12
```

Lalu verifikasi:

```powershell
node verify-pdf.mjs
node final-check.mjs
```

## Cara kerja singkat

1. HTML memakai `@page` A4 dengan margin box untuk header dan footer
   (`Hal. n / N`).
2. Paged.js memecah konten menjadi halaman dan menomori halaman.
3. Setelah pagination selesai, skrip kecil di dalam HTML mengisi nomor halaman
   pada daftar isi berdasarkan `data-page-number`.
4. Chrome `Page.printToPDF` menulis PDF dengan `preferCSSPageSize: true`
   sehingga ukuran halaman mengikuti CSS (A4).

Semua nomor halaman mengikuti urutan cetak PDF; setiap bab dimulai pada halaman
baru.
