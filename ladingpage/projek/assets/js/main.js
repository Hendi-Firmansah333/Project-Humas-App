/* ==========================================================================
   PRIMA — Logika antarmuka
   Unit Kehumasan & Publikasi Politeknik Negeri Lampung
   --------------------------------------------------------------------------
   Berisi: toast, konfigurasi tautan, unduh APK, QR, pemutar video, tab
   fitur, alur kerja, FAQ, dan animasi reveal.
   Mockup ponsel di hero kini memakai screenshot asli dari
   assets/img/screens/ (dipasang langsung di index.html).
   ========================================================================== */
      const $ = (s) => document.querySelector(s),
        $$ = (s) => [...document.querySelectorAll(s)];
      const toast = (m) => {
        const t = $("#toast");
        t.textContent = m;
        t.classList.add("on");
        clearTimeout(toast.h);
        toast.h = setTimeout(() => t.classList.remove("on"), 3200);
      };
      $$("[data-web]").forEach((a) => (a.href = CONFIG.webAdminUrl));
      $("#sv").textContent = CONFIG.apkVersion;
      $("#ss").textContent = CONFIG.apkSize;
      $("#sa").textContent = CONFIG.minAndroid;
      $("#sd").textContent = CONFIG.releaseDate;
      $("#burger").onclick = () => $("#nav").classList.toggle("open");
      $$(".mob a").forEach((a) =>
        a.addEventListener("click", () => $("#nav").classList.remove("open")),
      );
      // download
      const dl = $("#dlbtn");
      if (CONFIG.apkDownloadUrl) {
        dl.href = CONFIG.apkDownloadUrl;
        dl.setAttribute("download", "");
      } else
        dl.addEventListener("click", (e) => {
          e.preventDefault();
          toast("Berkas APK belum dipasang. Isi CONFIG.apkDownloadUrl.");
        });
      $$('.btn-p[href="#unduh"]').forEach((b) => {
        if (
          CONFIG.apkDownloadUrl &&
          b.closest(".nav-cta") === null &&
          b.id !== "dlbtn"
        )
          b.addEventListener("click", () => setTimeout(() => dl.click(), 700));
      });
      // QR unduhan APK (fallback pola acak bila pustaka QR tidak termuat)
      (function () {
        const q = $("#qr");
        try {
          if (typeof qrcode !== "undefined" && CONFIG.apkDownloadUrl) {
            const url = new URL(CONFIG.apkDownloadUrl, location.href).href;
            const code = qrcode(0, "M");
            code.addData(url);
            code.make();
            const count = code.getModuleCount();
            q.setAttribute("viewBox", `0 0 ${count} ${count}`);
            q.innerHTML = code.createSvgTag({ cellSize: 1, margin: 0 });
            return;
          }
        } catch (e) {
          /* lanjut ke pola cadangan di bawah */
        }
        let s = 7,
          h = "";
        const f = (x, y) =>
          (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
        let o = "";
        const fin = (ox, oy) => {
          for (let y = 0; y < 7; y++)
            for (let x = 0; x < 7; x++) {
              const e = x == 0 || y == 0 || x == 6 || y == 6,
                c = x >= 2 && x <= 4 && y >= 2 && y <= 4;
              if (e || c)
                o += `<rect x="${ox + x}" y="${oy + y}" width="1" height="1" fill="#071A2B"/>`;
            }
        };
        for (let y = 0; y < 21; y++)
          for (let x = 0; x < 21; x++) {
            if (f(x, y)) continue;
            s = (s * 1103515245 + 12345) & 0x7fffffff;
            if ((s >> 8) % 2)
              o += `<rect x="${x}" y="${y}" width="1" height="1" fill="#071A2B"/>`;
          }
        fin(0, 0);
        fin(14, 0);
        fin(0, 14);
        q.innerHTML = o;
      })();
      // video
      const vid = $("#vid"),
        ifr = $("#ifr"),
        poster = $("#poster");
      let mode = "none";
      function parse(u) {
        if (!u) return { t: "none" };
        let m = u.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/);
        if (m) return { t: "yt", id: m[1] };
        m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
        if (m) return { t: "gd", id: m[1] };
        return { t: "file", u };
      }
      const V = parse(CONFIG.videoUrl);
      if (CONFIG.videoPosterUrl) {
        poster.insertAdjacentHTML(
          "afterbegin",
          `<img src="${CONFIG.videoPosterUrl}" alt="Poster video PRIMA">`,
        );
        vid.poster = CONFIG.videoPosterUrl;
      }
      function embed(t) {
        const u =
          V.t === "yt"
            ? `https://www.youtube.com/embed/${V.id}?autoplay=1&rel=0${t ? "&start=" + t : ""}`
            : `https://drive.google.com/file/d/${V.id}/preview`;
        ifr.src = u;
      }
      function start(t = 0) {
        if (V.t === "none") {
          $("#notice").style.display = "block";
          toast("Video belum dipasang. Isi CONFIG.videoUrl.");
          return;
        }
        poster.style.display = "none";
        if (V.t === "file") {
          vid.src = V.u;
          vid.style.display = "block";
          vid.addEventListener(
            "loadedmetadata",
            () => {
              vid.currentTime = t;
              vid.play().catch(() => {});
            },
            { once: true },
          );
          if (vid.readyState > 0) {
            vid.currentTime = t;
            vid.play().catch(() => {});
          }
        } else {
          ifr.style.display = "block";
          embed(t);
        }
      }
      poster.onclick = () => start(0);
      poster.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          start(0);
        }
      };
      $$("[data-playvideo]").forEach((a) =>
        a.addEventListener("click", () => setTimeout(() => start(0), 600)),
      );
      const cb = $$("#chap button");
      cb.forEach(
        (b) =>
          (b.onclick = () => {
            const t = +b.dataset.t;
            cb.forEach((x) => x.classList.toggle("on", x === b));
            if (V.t === "none") {
              start();
              return;
            }
            if (poster.style.display !== "none") start(t);
            else if (V.t === "file") {
              vid.currentTime = t;
              vid.play();
            } else embed(t);
          }),
      );
      vid.addEventListener("timeupdate", () => {
        let a = 0;
        cb.forEach((b, i) => {
          if (vid.currentTime >= +b.dataset.t) a = i;
        });
        cb.forEach((b, i) => b.classList.toggle("on", i === a));
      });
      // tabs
      $$("#ftabs button").forEach(
        (b) =>
          (b.onclick = () => {
            $$("#ftabs button").forEach((x) =>
              x.classList.toggle("on", x === b),
            );
            $$(".bento").forEach((x) =>
              x.classList.toggle("on", x.id === b.dataset.b),
            );
          }),
      );
      // steps
      const S = [
        [
          "mail",
          "Admin mencatat Surat Masuk / Agenda",
          "Admin memasukkan surat atau agenda, lalu menetapkan titik GPS lokasi kegiatan, radius presensi, PIC, dan anggota tim.",
          "Web Admin Admin Humas",
        ],
        [
          "bell",
          "Push Notification langsung ke HP",
          "Anggota menerima Push Notification FCM di HP, meski aplikasi tertutup. Satu ketukan langsung membuka Detail Tugas.",
          "Mobile â€¢ Anggota Tim",
        ],
        [
          "pin",
          "Check-In GPS + Swafoto di lokasi",
          "Anggota datang ke lokasi. Sistem memeriksa radius dan mendeteksi lokasi tiruan sebelum swafoto check-in diterima.",
          "Mobile â€¢ Geofencing + anti-Fake GPS",
        ],
        [
          "up",
          "Unggah Dokumentasi / Hasil Konten",
          "Anggota mengunggah dokumentasi, tautan draf, dan bukti publikasi langsung ke server.",
          "Mobile â€¢ Arsip server VPS",
        ],
        [
          "check",
          "Verifikasi &amp; Laporan",
          "Kepala atau Admin Humas memverifikasi hasil kegiatan, lalu mencetak laporan dalam format PDF atau Excel.",
          "Web Admin â€¢ Kepala &amp; Admin Humas",
        ],
      ];
      const sw = $("#steps");
      S.forEach((s, i) =>
        sw.insertAdjacentHTML(
          "beforeend",
          `<div class="st" data-i="${i}" role="button" tabindex="0"><div class="n">${i + 1}</div><b>${s[1]}</b></div>`,
        ),
      );
      let cur = 0;
      function step(i) {
        cur = (i + 5) % 5;
        $$(".st").forEach((e, j) => {
          e.classList.toggle("on", j === cur);
          e.classList.toggle("done", j < cur);
        });
        $("#prog").style.width = (80 * cur) / 4 + "%";
        $("#pi").innerHTML = `<use href="#${S[cur][0]}"/>`;
        $("#pt").innerHTML = `${cur + 1}. ${S[cur][1]}`;
        $("#pd").innerHTML = S[cur][2];
        $("#pw").innerHTML = S[cur][3];
      }
      $$(".st").forEach((e) => {
        e.onclick = () => step(+e.dataset.i);
        e.onkeydown = (ev) => {
          if (ev.key === "Enter") step(+e.dataset.i);
        };
      });
      $("#next").onclick = () => step(cur + 1);
      $("#prev").onclick = () => step(cur - 1);
      step(0);
      // faq
      const F = [
        [
          "Siapa yang bisa login di aplikasi APK dan di Web?",
          "Aplikasi APK khusus untuk Anggota Tim Humas. Kepala Humas dan Admin Humas mengelola kegiatan melalui Portal Web Admin.",
        ],
        [
          "Apakah harus login ulang setiap membuka aplikasi?",
          "Tidak. Sesi bersifat persisten dan tetap aktif selama 30 hari pemakaian, sehingga Anda tidak perlu login ulang setiap kali membuka aplikasi.",
        ],
        [
          "Bagaimana cara kerja izin lokasi dan UU PDP?",
          "Saat pertama kali membuka aplikasi, Anda diminta menyetujui kebijakan privasi sesuai UU PDP No. 27/2022 dan memberi izin lokasi serta kamera. Lokasi dipakai untuk validasi check-in dan peta tim. Persetujuan privasi cukup diberikan sekali.",
        ],
        [
          "Apakah notifikasi tetap masuk saat aplikasi ditutup?",
          "Ya. Notifikasi penugasan dikirim lewat Firebase Cloud Messaging dan tetap diterima di latar belakang. Ketuk notifikasi untuk langsung membuka detail kegiatan atau rencana konten.",
        ],
        [
          "Apa kebutuhan spesifikasi HP Android?",
          "PRIMA Mobile memerlukan Android 7.0 atau lebih baru, GPS aktif, kamera depan, dan koneksi internet. Ukuran berkas sekitar 61 MB.",
        ],
      ];
      F.forEach((f, i) =>
        $("#faqs").insertAdjacentHTML(
          "beforeend",
          `<div class="q${i ? "" : " on"}"><button aria-expanded="${!i}">${f[0]}<svg class="i"><use href="#chev"/></svg></button><div class="a"><div><p>${f[1]}</p></div></div></div>`,
        ),
      );
      $$(".q button").forEach(
        (b) =>
          (b.onclick = () => {
            const q = b.parentElement,
              o = q.classList.contains("on");
            $$(".q").forEach((x) => {
              x.classList.remove("on");
              x.firstChild.setAttribute("aria-expanded", false);
            });
            if (!o) {
              q.classList.add("on");
              b.setAttribute("aria-expanded", true);
            }
          }),
      );
      // reveal
      const io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add("in");
              io.unobserve(e.target);
            }
          }),
        { threshold: 0.12 },
      );
      $$(".rv").forEach((e) => io.observe(e));
      // Navbar transparan: teks terang saat berada di atas section gelap
      (() => {
        const navEl = document.querySelector("nav");
        if (!navEl) return;
        const darks = [...document.querySelectorAll(".dark, footer")];
        const update = () => {
          const y = 84;
          const on = darks.some((el) => {
            const r = el.getBoundingClientRect();
            return r.top <= y && r.bottom > y;
          });
          navEl.classList.toggle("on-dark", on);
        };
        addEventListener("scroll", update, { passive: true });
        addEventListener("resize", update);
        update();
      })();
