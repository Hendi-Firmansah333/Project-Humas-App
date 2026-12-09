/* ==========================================================================
   PRIMA — Konfigurasi aplikasi
   File ini dimuat sebelum main.js. Ubah nilai di bawah sesuai kebutuhan.
   ========================================================================== */

const CONFIG = {
  // Berkas APK aplikasi (tersimpan di assets/apk/).
  apkDownloadUrl: "assets/apk/app-release.apk",

  // Video pengenalan PRIMA (YouTube).
  videoUrl: "https://youtu.be/yn7JVlqmGQQ",

  // Poster video (opsional). Boleh diganti .jpg/.png bila diinginkan.
  videoPosterUrl: "assets/img/video-poster.jpg",

  webAdminUrl: "https://project-humas-app.vercel.app",
  apkVersion: "v1.0.0",
  apkSize: "~61 MB",
  minAndroid: "Android 7.0+",
  releaseDate: "Desember 2026",
};

// Ekspos ke window agar mudah diperiksa dari konsol browser.
window.CONFIG = CONFIG;