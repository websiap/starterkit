# Absensi: draft for its page

Checked against tag `absensi/v0.4.0` (`f5af9a03c1`) on 2026-12-26. The release notes are from the tags `absensi/v0.1.0` to `v0.4.0`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Absen masuk dan pulang lewat HP di lokasi kerja, lengkap dengan izin dan lembur.
```

Evidence: `src/features/absensi/client.ts` (Absen, Izin, Lembur), `src/features/absensi/team.ts` (work locations).

## Kalimat pembuka

```text
Karyawan absen dari HP masing-masing dengan foto dan lokasi. Anda melihat siapa yang hadir, terlambat, izin, atau lembur, lalu mengunduh rekapnya.
```

## Untuk siapa

```text
Kantor, toko, klinik, atau pabrik kecil yang masih memakai buku atau mesin absen
Tim yang bekerja bergantian, termasuk shift malam
Bagian personalia yang perlu rekap bulanan untuk menghitung gaji
Usaha dengan beberapa lokasi kerja
Karyawan yang punya HP dengan kamera, GPS, dan internet
```

## Yang bisa dilakukan

```text
Karyawan absen masuk dan pulang dari HP, dengan foto selfie dan lokasi
Tentukan lokasi kerja dan jaraknya; absen hanya bisa di dalam jarak itu
Karyawan yang bertugas di luar bisa mengirim absen untuk Anda setujui
Wajah bisa dicocokkan dengan wajah yang sudah didaftarkan, kalau Anda nyalakan
Atur shift pagi, siang, atau malam, dan hari kerjanya
Karyawan mengajukan izin, sakit, atau cuti; Anda menyetujui atau menolak
Catat lembur yang direncanakan maupun yang mendadak
Lihat siapa yang sudah absen, terlambat, atau belum datang hari ini
Karyawan yang gagal absen bisa melapor, dan laporannya masuk ke daftar "Perlu dicek"
Perbaiki catatan absen yang salah, lalu hitung ulang
Lihat rekap bulanan tiap karyawan dan unduh ke Excel (CSV)
Rekapnya untuk menghitung gaji; aplikasi ini tidak menghitung gajinya
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.4.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat yang membuka aplikasi, untuk mengambil bentuk huruf. Foto dan lokasi tidak ikut. | Selalu |
| OpenStreetMap | Titik lokasi absen yang ingin dilihat admin di peta. Nama dan foto karyawan tidak ikut. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data absen tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show absensi/v0.4.0:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/project/head.tsx:11-12`, on the app's and the sign-in pages only. The front page uses `src/project/public.css`. |
| OpenStreetMap | a link with the coordinates: `src/features/review/admin/Review.tsx:23`, `src/features/reports/admin/ReportDetail.tsx:25`. No map is loaded inside the app. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:80`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:10`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:216`). |

Not outside services: faces are compared on the employee's own phone, with models the app itself serves (`public/models`); selfies are stored in the owner's own Cloudflare account. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `absensi-files`, for the selfies.

## What does not work yet

- It has not been tried at a real office with real phones (`docs/absensi/HANDOFF.md`, "Next"). Ask the user whether the page may go up before that trial.
- The location comes from the phone and can be faked. The face check does not notice a photo held in front of the camera, and it is off until an admin turns it on. The draft therefore says "dicocokkan", never "tidak bisa dicurangi".
- No payroll, no notifications, no use without internet, no way to reset a forgotten password alone: an admin does it.
- Sick notes are pictures only, no PDF. There is no yearly quota of leave.
- A backup file holds no photos. After an update to 0.4.0 the app cannot go back to an older version.

## Tangkapan layar

Taken from the tag with its example data (`scripts/demo-data.ts`; invented employees) and `absensi/contoh-isi.mjs`. The faces are drawings, no real person.

| File | Kind | Caption |
|---|---|---|
| `absensi/1-dashboard-laptop.webp` | laptop | Hari ini: siapa yang hadir, terlambat, atau belum absen |
| `absensi/2-absen-hp.webp` | hp | Karyawan absen dari HP: jadwal, lokasi, dan tombolnya di satu layar |
| `absensi/3-selfie-hp.webp` | hp | Foto selfie saat absen masuk |
| `absensi/4-perlu-laptop.webp` | laptop | Perlu dicek: absen dari luar lokasi menunggu persetujuan |
| `absensi/5-riwayat-hp.webp` | hp | Karyawan melihat riwayat absennya sendiri |
| `absensi/6-rekap-laptop.webp` | laptop | Rekap bulanan tiap karyawan, siap diunduh |

# Catatan rilis

## 0.4.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Karyawan yang bertugas di luar lokasi bisa mengirim absen dengan alasannya, lalu admin menyetujui atau menolak.
- Tombol "Lapor ke admin" saat absen gagal, misalnya karena kamera atau lokasi bermasalah.
- Halaman baru "Perlu dicek" untuk semua yang menunggu keputusan admin.
- Halaman absen menampilkan hari kerja langkah demi langkah: masuk, lembur, lalu pulang.
- Absen pulang juga menyelesaikan lembur yang sedang berjalan.
```

## 0.3.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Hari kerja bisa diatur untuk tiap shift, dan shift 24 jam bisa dibuat sekaligus.
- Tanggal tutup bulan bisa diatur, misalnya dari tanggal 26 sampai 25.
- Perbaiki jam lembur, hapus catatan yang dibuat manual, lalu hitung ulang rekapnya.
- Izin yang sudah disetujui bisa dibatalkan, dan karyawan bisa menarik pengajuannya.
- Dashboard mengenali shift malam dan hari libur.
- Saringan baru di daftar absen dan karyawan.
```

## 0.2.0

```text
- Rekap bulanan tiap karyawan untuk menghitung gaji, dengan unduhan CSV.
- Pasang logo dan ikon perusahaan Anda sendiri.
- Perbaikan pada unduhan dan pada tanggal shift yang melewati tengah malam.
```

## 0.1.0

```text
Versi pertama.

- Absen masuk dan pulang dari HP dengan foto dan lokasi.
- Pencocokan wajah yang bisa dinyalakan.
- Data karyawan, lokasi kerja, shift, dan hari libur.
- Pengajuan izin dan lembur.
- Laporan kerja harian dengan foto.
```
