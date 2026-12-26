# Mizwala: draft for its page

Checked against tag `mizwala/v0.4.0` (`348a3807ff`) on 2026-12-26. The release notes are from the tags `mizwala/v0.1.0` to `v0.4.0`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Layar TV masjid: jam, jadwal sholat, dan pengumuman, tetap jalan tanpa internet.
```

Evidence: `docs/mizwala/SPEC.md`, "Goals"; `src/features/mizwala/tv/screen.ts` (service worker).

## Kalimat pembuka

```text
TV masjid Anda menampilkan jadwal sholat, hitung mundur iqomah, kajian, dan kas. Pengurus mengatur isinya dari HP, dan TV mengikuti dalam beberapa detik.
```

## Untuk siapa

```text
Pengurus masjid atau musala yang ingin memasang jadwal sholat digital di TV
Masjid yang internetnya sering putus: jadwal tetap jalan dari isi yang tersimpan di TV
Masjid yang punya TV atau kotak TV dengan browser terbaru, dan mau mencobanya dulu
Satu pemasangan untuk satu masjid; TV-nya boleh lebih dari satu
```

## Yang bisa dilakukan

```text
Jadwal sholat dihitung dari lokasi masjid; cocokkan dulu dengan jadwal resmi sebelum dipakai
Pilih cara hitung, misalnya Kemenag, Muhammadiyah, atau MABIMS, dan koreksi tiap waktu per menit
Layar berganti sendiri: hitung mundur adzan, iqomah dengan nama imam, lalu gelap saat sholat
Pilih 4 bentuk tampilan dan 8 warna; tiap TV boleh berbeda, mendatar atau tegak
Tampilkan gambar, video, pengumuman, kajian, petugas, dan laporan kas bergantian
Putar adzan dan murottal sesuai jadwal, dari file suara Anda sendiri
Atur tanggal Hijriah, termasuk awal bulan hasil sidang isbat
Siapkan petugas tarawih, takjil, dan daftar peserta qurban
Pasangkan TV dengan kode 6 angka atau kode QR dari HP pengurus
Tanpa internet, jam, jadwal, gambar, dan suara yang sudah tersimpan di TV tetap jalan
Setelah listrik padam, sebagian TV lupa jamnya; layar memberi tahu, bukan menampilkan jadwal salah
Supaya layar dan suara menyala sendiri, TV perlu aplikasi kiosk (browser khusus untuk layar)
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.4.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| OpenStreetMap | Titik lokasi masjid yang ingin dilihat pengurus di peta. | Saat tombolnya ditekan |
| YouTube | Alamat internet (IP) TV dan video yang diputar, kalau Anda memasang slide YouTube. | Hanya kalau Anda nyalakan |
| Situs web pilihan Anda | Alamat internet (IP) TV, kalau Anda memasang slide halaman web. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Isi layar masjid tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show mizwala/v0.4.0:<file>`):

| Service | Evidence |
|---|---|
| OpenStreetMap | "Lihat di peta", a link with the coordinates: `src/features/mizwala/admin/PrayerTimes.tsx:103`. No map is loaded inside the app. |
| YouTube, web pages | frames of those slide types only: `src/features/mizwala/tv/slides.tsx:139,141` (`www.youtube-nocookie.com`). Skipped while offline. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:78`. |
| AI assistants | off by default in `src/features/mcp/settings.ts`. Mizwala has no tools of its own; the only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`), since `notes` is disabled in `src/project/config.ts`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test. |

Not outside services: prayer times are calculated on the TV with a library inside the app (`src/features/mizwala/lib/prayer.ts`, `adhan`), the letters come from the app or the TV itself (`src/ui/style.css:6`, `tv/style.ts:14`), pictures and sound are in the owner's own Cloudflare account, and the live updates use the app's own address (`tv/screen.ts:174`). "Pakai lokasi HP ini (GPS)" asks the phone's own location service. "jadwal Kemenag" is a link to `bimasislam.kemenag.go.id` that carries no data (`admin/PrayerTimes.tsx:29`). In the browser on 2026-12-26 the pages Waktu sholat, Tampilan layar, and Layar asked no other address. Searched with `grep -nE "https?://|fetch\(|connect\(|<iframe|new WebSocket"` over `src/features/mizwala`, `src/project`, and `public`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `mizwala-media`, for pictures, videos, and sound.

## What does not work yet

- **Never seen on a real TV.** Everything was checked in a browser on a computer (`docs/mizwala/HANDOFF.md`): not the reading distance of 5 to 10 m, not a kiosk browser that starts by itself, not adzan playing by itself, not a TV box after a power cut. So the texts name no brand or kind of TV.
- What a TV needs (the app's own guide, `/panduan`): a browser that keeps pages for offline use, the app's address over https, free space for all pictures and sound, and for daily use a kiosk browser that starts with the TV and may play sound by itself. Without that permission adzan stays silent until somebody presses a key once.
- Without internet: the clock, times, countdowns, pictures, videos, sound, and running text go on. New content, YouTube, web pages, and "Uji di TV" wait for the internet. The first setup needs it.
- After a power cut without internet: a TV that keeps its clock goes on. Many TV boxes lose it; the screen then says "Jam perangkat belum benar" and hides the times until the internet is back once, or somebody sets the clock.
- Prayer times are calculated. With the Kemenag method they were compared with official tables of 69 cities: at most 1 minute apart (`docs/mizwala/PLAN.md`, Log, 2026-12-23). In highland districts the mosque must choose "Dataran tinggi" itself. The other methods were not compared with a table.
- The app page's row *Perangkat* says "HP atau laptop" for every app; this one also needs a TV, which *Untuk siapa* says.
- The backup does not hold pictures, videos, and sound files.

## Tangkapan layar

Taken from the tag with an invented mosque (`mizwala/contoh-isi.mjs`); every name and number is invented, and the picture on the slide is a drawing. No Qur'an or hadith text is shown. The place is the app's own default (Jakarta), only for the calculation.

The TV pictures are the page `/tv` of a paired screen, 16:9 (1200x675, kind laptop: the page has no kind for a TV), with only the browser's clock moved to the moment shown. The app worked out everything on them. The times are those of its own calculation for 26 December 2026 (`dayTimes` in `lib/prayer.ts`): Imsak 04:06, Subuh 04:16, Terbit 05:35, Dzuhur 11:57, Ashar 15:23, Maghrib 18:11, Isya 19:26. The letters are Roboto, which the page asks for first and Android has; it was loaded by hand, since the computer lacks it.

| File | Kind | Caption |
|---|---|---|
| `mizwala/1-mozaik-laptop.webp` | laptop | Layar TV: jam, hitung mundur, jadwal sholat, dan kajian |
| `mizwala/2-fokus-laptop.webp` | laptop | Tampilan Fokus: angka besar untuk ruang yang luas |
| `mizwala/3-iqomah-laptop.webp` | laptop | Setelah adzan: hitung mundur iqomah dan nama imam |
| `mizwala/4-panggung-laptop.webp` | laptop | Di antara waktu sholat, gambar Anda tampil di tengah layar |
| `mizwala/5-waktu-laptop.webp` | laptop | Jadwal dihitung dari lokasi; cocokkan dengan jadwal Kemenag |
| `mizwala/6-tampilan-laptop.webp` | laptop | Pilih bentuk dan warna layar, dan langsung lihat hasilnya |
| `mizwala/7-pasang-hp.webp` | hp | Pasangkan TV dengan kode yang tampil di layarnya |
| `mizwala/8-petugas-hp.webp` | hp | Atur imam dan muadzin tiap sholat dari HP |

# Catatan rilis

## 0.4.0

```text
Kalau masjid Anda memakai tampilan Fokus, bentuknya berubah setelah memperbarui.

- Tampilan Fokus dibuat ulang: kotak untuk tiap waktu sholat, garis kemajuan menuju adzan, dan waktu Terbit.
- Warna baru: Monokrom (hitam, abu-abu, dan putih).
- Jam iqomah di jadwal bisa disembunyikan. Hitung mundur iqomah tetap ada.
- Isian di halaman admin tidak lagi keluar dari kotaknya.
- Bentuk huruf halaman admin tidak lagi diambil dari Google.
```

## 0.3.1

```text
Penting: perbarui sebelum Ramadhan. Dengan metode Kemenag, versi 0.3.0 dan sebelumnya menampilkan Maghrib terlalu awal: sering 1 menit, dan 4 sampai 6 menit di dataran tinggi. Dzuhur juga 1 menit terlalu awal.

Setelah memperbarui, buka halaman Waktu sholat:

- Periksa koreksi Dzuhur dan Maghrib yang pernah Anda isi. Koreksi lama bisa membuat waktunya bergeser dua kali.
- Pilih jenis daerah: Biasa atau Dataran tinggi. Pilihan awalnya Biasa.
- Cocokkan hasilnya dengan jadwal resmi Kemenag untuk kecamatan Anda.

Waktu Terbit juga diperbaiki. Metode lain tidak berubah.
```

## 0.3.0

```text
Dengan metode Kemenag, versi ini masih menampilkan Maghrib terlalu awal. Pasang 0.3.1 atau yang lebih baru.

- Empat bentuk tampilan: Mozaik, Panggung, Fokus, dan Klasik, untuk TV mendatar atau tegak.
- Tujuh pilihan warna, beberapa berganti mengikuti waktu sholat.
- Tiap TV boleh punya tampilan sendiri.
- Jam iqomah tampil di bawah tiap waktu sholat, dan nama imam di layar iqomah.
- Mulai 15 menit sebelum sholat, gambar berhenti dan hitung mundur membesar.
- Hitungan hari menuju Ramadhan, Idul Fitri, dan Idul Adha.
- Nama singkat masjid khusus untuk TV.
```

## 0.2.0

```text
- Putar adzan dan murottal dari file suara Anda, sesuai jadwal.
- Ramadhan: petugas tarawih, kultum, dan takjil tiap malam, serta layar gelap saat tarawih.
- Qurban: daftar peserta dan tempat yang masih tersedia.
- Jadwal tidur: layar gelap pada jam tertentu, dan menyala lagi menjelang sholat.
- Panduan menyiapkan TV untuk pengurus.
```

## 0.1.0

```text
Versi pertama.

- Jam, jadwal sholat, dan tanggal Hijriah di TV, tetap jalan tanpa internet.
- Layar berganti sendiri saat adzan, iqomah, sholat, dan khutbah Jumat.
- Slide gambar, video, dan pengumuman, serta teks berjalan.
- Petugas sholat, petugas Jumat, laporan kas, kajian, dan kutipan.
- Pasangkan TV dengan kode dari HP pengurus.
```
