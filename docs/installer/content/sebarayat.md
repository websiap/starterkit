# SebarAyat: draft for its page

Checked against tag `sebarayat/v0.1.4` (`5c5edc71e5`) on 2026-12-26. The release notes are from the tags `sebarayat/v0.1.0` to `v0.1.4`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Buat gambar dan video ayat Al-Qur'an untuk dibagikan, langsung dari browser.
```

Evidence: `src/features/sebarayat/editor/renderImage.ts`, `editor/encodeVideo.ts`; `docs/sebarayat/SPEC.md`, section 1.

## Kalimat pembuka

```text
Pilih ayat, atur tampilannya, lalu unduh sebagai gambar atau video dengan bacaan murottal. Pengunjung bisa memakainya tanpa akun.
```

## Untuk siapa

```text
Pengurus masjid, majelis taklim, atau sekolah yang rutin membagikan ayat di media sosial
Pengelola akun dakwah yang ingin tampilannya seragam, dengan nama akun dan logo sendiri
Siapa saja yang ingin membuat status WhatsApp berisi ayat, tanpa aplikasi edit gambar
```

## Yang bisa dilakukan

```text
Pilih surah dan ayat, atau ambil acak dari 91 ayat pilihan menurut temanya
Tulisan Arab memakai huruf Mushaf Madinah; terjemahannya dari Kemenag RI
Teks ayat dan terjemahan tidak bisa diketik ulang, supaya tidak salah ketik
Ambil sebagian ayat saja; aplikasi mengingatkan kalau potongannya kurang pas
Pilih gaya siap pakai, warna, atau foto Anda sendiri sebagai latar
Ukuran untuk status WhatsApp, Instagram, YouTube, atau slide
Tambahkan nama akun, ikon media sosial, dan logo Anda
Unduh gambarnya, bagikan langsung dari HP, atau salin teksnya
Buat video dengan bacaan qari; teksnya mengikuti bacaan
Atur sendiri daftar ayat pilihan dan qari di halaman admin
Foto, logo, dan video Anda diolah di perangkat sendiri, tidak diunggah
Untuk membuat video, pakai Chrome, Edge, atau Safari terbaru; di browser lain belum tentu bisa
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.1.4`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Quran Foundation (huruf mushaf) | Alamat internet (IP) pengunjung dan halaman mushaf yang dibutuhkan. Foto dan logo tidak ikut. | Selalu |
| Quran.com atau EveryAyah (suara qari) | Alamat internet (IP) pengunjung, qari, dan ayat yang dipilih di halaman video. | Selalu |
| Google (masuk dengan akun Google) | Permintaan masuk admin. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show sebarayat/v0.1.4:<file>`):

| Service | Evidence |
|---|---|
| Quran Foundation | `src/features/sebarayat/settings.ts:3` (`verses.quran.foundation`), loaded in `src/features/sebarayat/editor/qcf.ts:40`; an admin may enter another address. |
| Quran.com, EveryAyah | `src/features/sebarayat/app/editor/VideoEditor.tsx:245,256,277`; the addresses of the built-in reciters are in `src/features/sebarayat/lib/reciterSeed.ts`. The video page asks for the sound as soon as it opens. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:80`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test. |

Confirmed in the browser on 2026-12-26: `/` asked only `verses.quran.foundation`; `/video` also `api.quran.com` and `verses.quran.com`. The app's own letters are its own files since 0.1.3 (`src/ui/style.css:6`), no longer from Google Fonts. The verses and the translation are files of the app itself (`public/data`). The app counts downloads per day, without who (`src/features/sebarayat/server.ts:286`). `mcp` is disabled in `src/project/config.ts`. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** not needed. `wrangler.jsonc` binds only the app's own database: no R2, no AI.

## What does not work yet

- Videos were made for real in Chrome on Windows (0.1.3) and in Chromium. **Not tried:** Safari, iPhone, Android, Firefox, 1080p, and a long video (`docs/sebarayat/HANDOFF.md`). A browser that cannot make one says so before it starts.
- Some browsers make a video in a newer format (VP9 or Opus) that not every app or older phone can play.
- The access keys, donations, and paid video of `docs/sebarayat/SPEC.md` (section 6) are not built: everything is free and open.
- Anyone who knows the address can use the editor; there is no way to close it.
- The letters of the translation come from the visitor's device ("Inter", "Georgia", or the system's), so they can look different from the pictures.

## Tangkapan layar

`2-gambar-hp` was taken again from 0.1.4 (the front page got the Gambar/Video switch on phones); the others, taken from 0.1.2, look exactly the same in 0.1.4. **No verse was typed or changed**: the Arabic text and the translation in the pictures are what the app renders itself. `@namaakun` is the app's own example of an account name. The reciter named on the video page is the first of the app's built-in list.

| File | Kind | Caption |
|---|---|---|
| `sebarayat/1-gambar-laptop.webp` | laptop | Pilih ayat, dan gambarnya langsung terlihat |
| `sebarayat/2-gambar-hp.webp` | hp | Buat dan bagikan langsung dari HP |
| `sebarayat/3-tampilan-laptop.webp` | laptop | Gaya siap pakai dan ukuran untuk tiap media sosial |
| `sebarayat/4-sosmed-laptop.webp` | laptop | Tambahkan nama akun, ikon media sosial, dan logo |
| `sebarayat/5-video-laptop.webp` | laptop | Video dengan bacaan qari; teksnya mengikuti bacaan |
| `sebarayat/6-daftar-hp.webp` | hp | 91 ayat pilihan, lengkap dengan temanya |
| `sebarayat/7-ayat-laptop.webp` | laptop | Admin mengatur sendiri daftar ayat pilihan |

# Catatan rilis

## 0.1.4

```text
Perbaikan penting: di versi sebelumnya, tulisan ayat bisa bertumpuk kalau huruf mushafnya belum selesai dimuat, misalnya saat internet lambat. Kalau Anda pernah membuat gambar atau video saat itu, periksa lagi hasilnya sebelum dibagikan.

- Ayat sekarang hanya ditampilkan, diunduh, dibagikan, atau dijadikan video setelah huruf mushafnya siap.
- Kalau hurufnya gagal dimuat, muncul pesan dengan tombol Coba lagi.
```

## 0.1.3

```text
- Membuat video sekarang bisa di lebih banyak browser. Kalau browser Anda tidak bisa, aplikasi memberi tahu sebelum mulai.
- Tombol Buat video menunggu suara qari siap, jadi videonya tidak lagi tanpa suara.
- Di HP, tombol untuk pindah antara gambar dan video sekarang ada di halaman depan, dan bagian atas halaman video pas di layar.
- Ayat langsung terlihat di awal video.
- Bentuk huruf menu dan tombol tidak lagi diambil dari Google.
```

## 0.1.2

```text
- Daftar ayat pilihan dan qari terbuka lebih cepat, dan lebih hemat jatah gratis Cloudflare Anda.
```

## 0.1.1

```text
- Ayat pilihan bertambah menjadi 91, dalam tujuh tema.
- Acak ayat dan daftar ayat pilihan sekarang juga ada di halaman video.
- Teks video berganti lebih halus, dan kata yang sedang dibaca menyala mengikuti suara qari.
- Perbaikan: ayat yang sedang dibaca disorot di dalam teks lengkapnya, dan kata terakhir yang pendek tidak lagi hilang terlalu cepat.
- Menu admin dikelompokkan supaya lebih mudah dicari.
```

## 0.1.0

```text
Versi pertama.

- Buat gambar ayat dengan huruf Mushaf Madinah dan terjemahan Kemenag RI.
- Gaya siap pakai, latar foto, nama akun, ikon media sosial, dan logo.
- Buat video dengan bacaan qari, sampul, dan latar bergerak.
- Halaman admin untuk mengatur ayat pilihan dan qari.
```
