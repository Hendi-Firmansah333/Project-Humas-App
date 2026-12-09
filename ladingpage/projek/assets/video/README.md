# Folder video

Letakkan video demo di folder ini, misalnya:

```
assets/video/prima-demo.mp4
```

Lalu buka `assets/js/config.js` dan isi:

```js
videoUrl: "assets/video/prima-demo.mp4",
```

Catatan:

- Format `.mp4` (H.264/AAC) paling aman untuk semua browser.
- Tautan YouTube atau Google Drive juga didukung, cukup isi `videoUrl`.
- Selama `videoUrl` kosong, halaman menampilkan poster dan pesan bahwa video
  belum dipasang.