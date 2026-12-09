# Folder APK

Berkas APK saat ini:

```
assets/apk/app-release.apk   (64.133.023 byte, ±61 MB)
```

Berkas tersebut sudah disambungkan di `assets/js/config.js`:

```js
apkDownloadUrl: "assets/apk/app-release.apk",
```

Tombol unduh di hero, section Sorotan, dan kartu unduh akan mengunduh berkas
ini. QR code pada kartu unduh berisi alamat berkas yang sama (dibangkitkan
otomatis dari `apkDownloadUrl`).

Untuk mengganti APK, timpa berkas di folder ini (atau ubah nama berkas lalu
sesuaikan `apkDownloadUrl` di `assets/js/config.js`).
