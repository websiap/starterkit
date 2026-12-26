# Kursus (LMS): draft for its page

Checked against tag `lms/v0.3.2` (`0aafa0ab4e`) on 2026-12-26. The release notes are from the tags `lms/v0.1.1` to `v0.3.2` (there is no 0.1.0) and the handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Buat kursus dari video YouTube dan lihat sejauh mana setiap anggota belajar.
```

Evidence: `src/features/lms/contract.ts` (YouTube lessons), `src/features/lms/` (progress).

## Kalimat pembuka

```text
Kumpulkan video YouTube Anda menjadi kursus yang berurutan. Peserta tahu pelajaran mana yang sudah selesai dan bisa mencatat di setiap pelajaran.
```

## Untuk siapa

```text
Pengajar atau pelatih yang videonya sudah ada di YouTube
Komunitas, pengajian, atau lembaga yang ingin video belajarnya tersusun rapi
Usaha yang membuat panduan video untuk pelanggan atau karyawan
Kelas gratis; belum ada pembayaran, dan semua pelajaran bisa ditonton siapa saja
```

## Yang bisa dilakukan

```text
Buat kursus berisi beberapa topik dan pelajaran, lalu seret untuk mengubah urutannya
Tempel daftar pelajaran dari Excel atau spreadsheet sekaligus
Pakai video dari YouTube; lama videonya bisa diambil otomatis
Tambahkan penjelasan tertulis di bawah setiap video
Simpan kursus sebagai draf dulu, lalu terbitkan saat sudah siap
Pengunjung melihat daftar kursus dan menonton tanpa akun
Peserta yang punya akun melihat kemajuan belajarnya dan melanjutkan dari pelajaran terakhir
Pelajaran ditandai selesai sendiri saat videonya habis ditonton
Pelajaran berikutnya bisa diputar otomatis
Peserta menulis catatan pribadi di setiap pelajaran
Buka pendaftaran untuk umum, atau buatkan akun peserta satu per satu
Pasang nama dan logo Anda sendiri
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.3.2`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| YouTube | Alamat internet (IP) pengunjung dan video yang dibuka. Nama akun, kemajuan, dan catatan peserta tidak ikut. | Selalu |
| Google Fonts | Alamat internet (IP) perangkat yang membuka aplikasi, untuk mengambil bentuk huruf. | Selalu |
| Google Analytics dan Tag Manager | Kunjungan ke halaman kursus: halaman yang dibuka, perangkat, dan alamat internet (IP). | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Isi kursus dan jumlah peserta kalau admin yang menyambungkan; selain itu hanya profil akunnya. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show lms/v0.3.2:<file>`):

| Service | Evidence |
|---|---|
| YouTube | the player on every lesson with a video: `src/features/lms/routes/public/courses/[slug]/lessons/[lesson].tsx:58` (`youtube-nocookie.com`), its script `src/features/lms/youtube.ts:19`, and the picture of a course without a cover of its own, `src/features/lms/site/parts.tsx:12` (`i.ytimg.com`). |
| Google Fonts | `src/ui/style.css:1`, also loaded by the public pages (`src/features/lms/site/site.css:2`). |
| Google Analytics, Tag Manager | `src/features/lms/site/Document.tsx:32-34`, on the public pages, only when an ID is filled in (`lms.gaId`, `lms.gtmId` in `src/features/lms/settings.ts`; both empty by default). |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:78`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:10`. The tools in `src/features/lms/tools.ts` are for admins only: they read and change courses and read counts, never a member's notes or progress. A member's connection reaches only `auth.me`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test. |

A cover whose address is on another site is loaded from there; the admin chooses it. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** not needed. `wrangler.jsonc` binds only the app's own database: no R2, no AI. The videos stay at YouTube.

## What does not work yet

- No payment and no locked lessons: everything published can be watched by anyone, with or without an account (`docs/lms/SPEC.md`, section 4). Someone who wants to sell a course must not choose this app; *Untuk siapa* says so.
- Videos play inside the page only from YouTube; another address becomes a link. No upload of videos or of a cover picture: a cover is an address, or YouTube's own picture.
- No quizzes, no certificates, no comments.
- A browser may refuse to start the next video by itself; the visitor then presses play (`docs/lms/HANDOFF.md`).

## Tangkapan layar

Taken from the tag with four invented courses (`lms/contoh-isi.mjs`). The covers are drawings. **The picture inside the player is a drawing too** (`lms/contoh-video.html`), put in the place of YouTube's player by the browser that took the pictures: no real video or channel is shown. Everything around it is the app itself. The real player looks different (YouTube's own controls), so the captions of both pictures say that it is an illustration.

| File | Kind | Caption |
|---|---|---|
| `lms/1-katalog-laptop.webp` | laptop | Daftar kursus yang dilihat pengunjung |
| `lms/2-pelajaran-laptop.webp` | laptop | Menonton pelajaran; gambar videonya ilustrasi, aslinya pemutar YouTube |
| `lms/3-kursusku-hp.webp` | hp | Peserta melanjutkan kursus yang sedang diikuti |
| `lms/4-kurikulum-laptop.webp` | laptop | Susun topik dan pelajaran, lalu seret untuk mengubah urutan |
| `lms/5-pelajaran-hp.webp` | hp | Kemajuan dan catatan; gambar videonya ilustrasi, aslinya pemutar YouTube |
| `lms/6-kursus-hp.webp` | hp | Halaman satu kursus: kemajuan, penjelasan, dan isinya |
| `lms/7-daftar-laptop.webp` | laptop | Kelola semua kursus: draf atau terbit |

# Catatan rilis

## 0.3.2

```text
- Tautan kursus lama yang berakhiran garis miring (/) sekarang tetap terbuka.
- Orang lain tidak bisa lagi mengunci akun Anda dengan sengaja salah memasukkan kata sandi.
- Tampilan di HP lebih nyaman disentuh.
- Perbaikan pada kotak pencarian di tabel.
```

## 0.3.1

```text
- Unduh satu backup lengkap, dilindungi kode yang Anda tentukan sendiri.
```

## 0.3.0

```text
- Pelajaran ditandai selesai sendiri saat videonya habis ditonton.
- Pelajaran berikutnya bisa diputar otomatis. Setiap orang menyalakannya sendiri di halaman pelajaran.
```

## 0.2.4

```text
- Halaman backup dan profil sekarang rata kiri seperti halaman lain.
```

## 0.2.3

```text
- Logo Anda tampil di bagian atas halaman kursus.
```

## 0.2.2

```text
- Ikon Anda tampil di tab browser saat orang membuka halaman kursus.
```

## 0.2.1

```text
- Menu "Logo & aplikasi" dipindahkan ke kelompok Sistem.
```

## 0.2.0

```text
- Pasang logo dan ikon Anda sendiri di halaman "Logo & aplikasi".
- Aplikasi bisa dipasang di layar utama HP lewat menu akun.
```

## 0.1.3

```text
- Perbaikan: mengambil lama video dari YouTube sekarang berhasil.
```

## 0.1.2

```text
- Ambil lama semua video YouTube dalam satu kursus sekaligus.
- Menu admin dikelompokkan supaya lebih mudah dicari.
- Kursus bisa dikelola lewat asisten AI, kalau Anda nyalakan. Anda juga bisa membatasinya untuk admin saja.
```

## 0.1.1

```text
Versi pertama.

- Daftar kursus dan halaman belajar dengan video YouTube.
- Peserta mengikuti kursus, menandai pelajaran yang selesai, dan menulis catatan.
- Admin menyusun topik dan pelajaran, juga dengan menempel dari spreadsheet.
- Pindahkan kursus dari situs lama dengan alat impor.
```
