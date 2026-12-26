# Pembayaran Sekolah: draft for its page

Checked against tag `school-payment/v0.8.1` (`99b9149eee`) on 2026-12-26. The release notes are from the tags `school-payment/v0.1.0` to `v0.8.1`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Catat SPP, tabungan, dan beasiswa siswa; wali melihat tagihan dari HP.
```

Evidence: `src/features/schoolpay/client.ts`, `src/features/schoolpay/app/Portal.tsx` (guardians).

## Kalimat pembuka

```text
Catat pembayaran SPP, cetak kuitansinya, dan lihat siapa yang masih menunggak. Wali murid bisa melihat tagihan anaknya dari HP.
```

## Untuk siapa

```text
Sekolah atau madrasah yang masih mencatat SPP di buku atau Excel
Bendahara yang ingin tahu tunggakan setiap kelas tanpa menghitung sendiri
Petugas kasir yang menerima pembayaran dan setoran tabungan siswa
Wali murid yang ingin melihat tagihan dan kuitansi dari HP
Satu sekolah; satu pemasangan belum bisa dipakai untuk beberapa sekolah
```

## Yang bisa dilakukan

```text
Buat tagihan SPP setiap bulan dan biaya sekali bayar, dengan tarif berbeda tiap tingkat
Masukkan banyak siswa sekaligus dengan menyalin dari Excel
Centang tagihan yang dibayar di kasir, boleh dicicil, lalu cetak kuitansinya
Kirim kuitansi ke wali lewat WhatsApp; Anda sendiri yang menekan kirim
Catat setoran dan penarikan tabungan siswa, dan bayar tagihan dari tabungan
Beri beasiswa atau keringanan, untuk beberapa bulan atau untuk biaya sekali bayar
Wali masuk dengan nomor HP untuk melihat tagihan, kuitansi, dan tabungan anaknya
Wali mengunggah bukti transfer, lalu petugas mencocokkan dan menyetujuinya
Lihat tunggakan per kelas, uang yang diterima tiap petugas hari ini, dan saldo tabungan
Siapkan tahun ajaran baru: salin kelas, tarif, dan beasiswa, lalu naikkan siswa sekaligus
Transaksi yang salah dibatalkan dengan alasan, tidak dihapus, jadi jejaknya tetap ada
Coba dulu dengan data contoh, lalu hapus semuanya saat siap memakai data asli
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.8.1`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat yang membuka aplikasi, untuk mengambil bentuk huruf. Tidak ada data siswa. | Selalu |
| WhatsApp | Nomor wali, nama siswa, jumlah yang dibayar, dan alamat kuitansi. Anda sendiri yang menekan kirim. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show school-payment/v0.8.1:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, loaded by the app and the sign-in pages (`src/renderer.tsx:36`). The public receipt `/k/<token>` uses `src/style.css`, which asks for nothing outside. |
| WhatsApp | `src/features/schoolpay/wa.ts:5,7`, opened from the receipt (`src/features/schoolpay/app/ReceiptPage.tsx:45`). The server sends nothing. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:29,38,46`; off by default in `src/features/auth/settings.ts:22`. The profile picture is loaded from Google (`src/features/auth/Profile.tsx:77`, `src/ui/Shell.tsx`). |
| Email server | `src/features/mail/smtp.ts:140`; off by default in `src/features/mail/settings.ts:11`. Nothing in this version sends mail except the admin's test. |

Not outside services: transfers are checked by the school's own staff, there is no payment gateway (`docs/school-payment/SPEC.md`, "Scope"); the proofs of transfer are stored in the owner's own Cloudflare account. `mcp` is disabled in `src/project/config.ts`. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `school-payment-private-files`, for the guardians' proofs of transfer.

## What does not work yet

- No automatic payment: no virtual account, no QRIS, no reading of the bank's mutations. A member of staff compares every transfer by hand.
- No automatic message to guardians. No accounting journal, no teachers' salaries, one school per installation (`docs/school-payment/SPEC.md`, "Scope").
- Whoever has the link of a receipt can open it (`/k/<token>`), without an account. That is on purpose, for WhatsApp.
- Making and removing the example data uses about half of Cloudflare's free writes of one day (SPEC 13.2). The app says so itself on that screen.

## Tangkapan layar

Taken from the tag with its example data (`scripts/seed.ts`; invented names), finished by `school-payment/contoh-isi.mjs`: an invented school, no bank names, false phone numbers, and a drawn proof of transfer.

| File | Kind | Caption |
|---|---|---|
| `school-payment/1-beranda-laptop.webp` | laptop | Beranda bendahara: yang perlu ditindaklanjuti dan ringkasan uang |
| `school-payment/2-kasir-laptop.webp` | laptop | Kasir: centang bulan yang dibayar, jumlahnya dihitung sendiri |
| `school-payment/3-kuitansi-laptop.webp` | laptop | Kuitansi siap dicetak atau dikirim lewat WhatsApp |
| `school-payment/4-wali-hp.webp` | hp | Wali melihat tagihan dan tabungan anaknya dari HP |
| `school-payment/5-verifikasi-laptop.webp` | laptop | Bukti transfer dari wali dicocokkan, lalu disetujui atau ditolak |
| `school-payment/6-tunggakan-laptop.webp` | laptop | Laporan tunggakan per kelas dan per siswa |
| `school-payment/7-beasiswa-laptop.webp` | laptop | Beasiswa dan keringanan setiap siswa |

# Catatan rilis

## 0.8.1

```text
- Orang lain tidak bisa lagi mengunci akun Anda dengan sengaja salah memasukkan kata sandi.
- Tidak ada perubahan pada cara mencatat pembayaran.
```

## 0.8.0

```text
- Beasiswa dan keringanan sekarang juga bisa untuk biaya sekali bayar, misalnya uang gedung atau daftar ulang.
```

## 0.7.2

```text
- Kasir bisa menampilkan tagihan yang sudah lunas, lengkap dengan pembayarannya.
- Kuitansi terbuka di tempat, jadi Anda tidak berpindah dari halaman yang sedang dibuka.
```

## 0.7.1

```text
- Membuat data contoh jadi lebih cepat, dengan satu ukuran saja.
- Ada keterangan berapa jatah gratis Cloudflare yang terpakai saat membuat data contoh.
```

## 0.7.0

```text
- Panduan awal untuk sekolah baru: profil, tahun ajaran, kelas, tarif, siswa, lalu tagihan.
- Data contoh untuk mencoba aplikasi. Semua halamannya bertanda "Data contoh", dan kuitansinya bercap CONTOH.
- Hapus data contoh dan mulai lagi dari awal, dengan kata sandi bendahara.
```

## 0.6.0

```text
- Laporan yang dicetak sekarang berupa dokumen rapi dengan kepala surat dan tempat tanda tangan.
- Laporan tabungan bisa disaring, dan tabungan siswa yang sudah lulus atau pindah terlihat terpisah.
- Siswa terbuka di panel samping dari daftar, tanpa meninggalkan halaman.
- Saat menyiapkan tahun ajaran baru, Anda bisa memilih kelas dan beasiswa yang disalin, serta langsung mengisi tarif baru.
- Luluskan satu kelas sekaligus, dengan pengecualian untuk siswa tertentu.
- Perbaikan: pilihan tahun di daftar siswa sekarang benar-benar membatasi daftarnya.
```

## 0.5.0

```text
- Di HP, menu utama sekarang ada di bagian bawah layar.
- Saat wali membayar lewat transfer, tahun ajaran setiap tagihan ikut terlihat.
```

## 0.4.0

```text
- Tambah beberapa kelas sekaligus.
- Setiap akun menampilkan perannya: Bendahara, Kasir, atau Wali.
- Persiapan tahun ajaran bisa diselesaikan di satu halaman, dan setiap perubahan ditanyakan dulu.
```

## 0.3.0

```text
- Wali langsung melihat berapa yang perlu dibayar sekarang, terpisah dari sisa setahun.
- Kasir mendapat daftar pekerjaan di Beranda, termasuk uang tunai yang diterima hari ini.
```

## 0.2.0

```text
- Beranda menampilkan langkah-langkah untuk mulai memakai aplikasi.
- Istilah dan tanggal ditulis lebih mudah dipahami.
- Klik di mana saja pada satu baris untuk membukanya, dan klik angka di Beranda untuk melihat rinciannya.
- Halaman siswa memisahkan tunggakan sampai hari ini dan sisa tagihan setahun.
```

## 0.1.0

```text
Versi pertama.

- Data tahun ajaran, kelas, dan siswa, termasuk menyalin daftar siswa dari Excel.
- Tagihan bulanan dan sekali bayar, dengan tarif tiap tingkat.
- Kasir, kuitansi, pembatalan transaksi, dan penanganan lebih bayar.
- Tabungan dan beasiswa siswa.
- Laporan kas harian, tunggakan, dan saldo tabungan.
- Halaman wali untuk melihat tagihan dan mengirim bukti transfer.
- Daftar langkah untuk menyiapkan tahun ajaran berikutnya.
```
