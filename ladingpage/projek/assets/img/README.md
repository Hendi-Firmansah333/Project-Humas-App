# Folder gambar

File bawaan:

- `logo-humas.png` — logo resmi Humas Polinela (dipakai di navigasi dan footer).
- `favicon.png` — versi 64 × 64 dari logo untuk ikon tab browser.
- `video-poster.jpg` — thumbnail resmi video demo YouTube (`youtu.be/yn7JVlqmGQQ`).
- `login-bg-pristine-v10.png` — latar hero/tampilan awal (dipakai dengan overlay putih di `style.css`).
- `screens/` — screenshot asli aplikasi PRIMA Mobile.

## Screenshot aplikasi (`screens/`)

Screenshot berikut dipakai pada mockup HP di hero dan section Sorotan:

| Berkas | Layar |
| --- | --- |
| `beranda.jpg` | Beranda (jadwal + pantau lokasi), telah dirapikan di bagian bawah |
| `kegiatan.jpg` | Daftar Kegiatan |
| `peta.jpg` | Pantau Lokasi Tim |
| `notifikasi.jpg` | Notifikasi |
| `konten.jpg` | Konten |

Untuk mengganti screenshot, timpa berkas dengan nama yang sama (atau ubah
`src` pada blok `id="phones"` di `index.html`). Ukuran ideal: rasio vertikal
sekitar 595 × 1280.

Logo asli berukuran 252 × 252 dengan latar transparan. Jika mengganti logo,
letakkan berkas baru di folder ini lalu sesuaikan `src` pada `index.html`
(bagian navigasi dan footer) serta `favicon.png`.

Jika mengganti poster video, perbarui `videoPosterUrl` di
`assets/js/config.js`.
