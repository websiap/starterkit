# Bimbel: draft for its page

Checked against tag `bimbel/v0.5.0` (`d1804c9a5e`) on 2026-12-26. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Siswa, jadwal, kehadiran, SPP, dan kas bimbel, untuk satu atau banyak cabang.
```

## Kalimat pembuka

```text
Urus siswa, jadwal, kehadiran, dan pembayaran bimbel di satu tempat. Lihat siapa yang belum bayar, lalu kirim tagihannya lewat WhatsApp.
```

## Untuk siapa

```text
Pemilik bimbel yang ingin tahu keadaan semua cabang tanpa menunggu laporan
Admin cabang yang mengurus siswa, tagihan, dan kas setiap hari
Guru yang mencatat kehadiran siswa dari HP
Bimbel dengan SPP bulanan, cicilan, paket sesi, atau bayar per kedatangan
```

## Yang bisa dilakukan

```text
Tagihan bulanan bisa terbit sendiri, jadi tidak perlu dibuat satu per satu
Lihat siapa yang menunggak dan sudah berapa lama
Buka pengingat dan kwitansi di WhatsApp, siap Anda kirim ke orang tua
Sisa sesi berkurang sendiri saat kehadiran siswa dicatat
Terima cicilan, beri diskon, dan simpan kelebihan bayar sebagai saldo siswa
SPP bulanan tidak ditagih selama siswa cuti
Bagi siswa ke guru yang masih punya tempat dan mengajar jenjangnya
Guru absen dengan memindai kode QR di layar cabang
Catat uang masuk dan keluar, lalu lihat untung rugi tiap cabang
Admin cabang hanya melihat cabangnya, dan guru tidak melihat tagihan
Pindahkan daftar siswa dan guru dari Excel dengan salin dan tempel
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.5.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat yang membuka aplikasi, untuk mengambil bentuk huruf. Tidak ada data siswa. | Selalu |
| WhatsApp | Nomor orang tua, nama siswa, dan isi tagihan atau kwitansi. Anda sendiri yang menekan kirim. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data siswa dan tagihan tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show bimbel/v0.5.0:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, loaded by the app, sign-in pages, and the branch screen (`src/renderer.tsx:28,37`). The public receipt `/k/<token>` uses `src/style.css`, which asks for nothing outside. |
| WhatsApp | `src/features/bimbel/wa.ts:6`; opened from `src/features/bimbel/app/receipts.tsx:23` and `src/features/bimbel/app/SendBill.tsx:31,77`. The server sends nothing. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:78`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:9`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`, and Bimbel has no `tools.ts`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:216`). |

Not outside services: the QR reader and QR maker are part of the app (`jsqr`, `qrcode-generator` in `package.json`), and the update check asks the app itself (`src/ui/update.ts:44`). `wrangler.jsonc` binds only the app's own database. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

## Tangkapan layar

Taken from the tag with its example data (`seed.ts`; invented names, phone numbers replaced by obviously false ones).

| File | Kind | Caption |
|---|---|---|
| `bimbel/1-beranda-laptop.webp` | laptop | Ringkasan semua cabang: siswa, guru, pemasukan, dan tunggakan |
| `bimbel/2-kehadiran-hp.webp` | hp | Kehadiran siswa dicatat dari HP |
| `bimbel/3-tagihan-laptop.webp` | laptop | Tagihan siswa: mana yang lunas dan mana yang belum |
| `bimbel/4-siswa-hp.webp` | hp | Daftar siswa dengan kelas dan gurunya |
| `bimbel/5-jadwal-laptop.webp` | laptop | Jadwal mingguan satu cabang |
| `bimbel/6-laporan-laptop.webp` | laptop | Laba rugi satu cabang dalam sebulan |
| `bimbel/7-beranda-hp.webp` | hp | Ringkasan satu cabang di HP |

# Catatan rilis

## 0.5.0

```text
- Kehadiran siswa bisa dicatat oleh guru dan admin, langsung dari HP.
- Biaya bisa berupa paket sesi. Sisa sesi berkurang sendiri saat siswa hadir.
- Siswa yang tetap hadir setelah sesinya habis tercatat sebagai hutang sesi, dan paket berikutnya melunasinya dulu.
- Biaya bisa dihitung per kedatangan, lalu ditagih dari catatan kehadiran.
- Ada laporan sisa sesi setiap siswa.
```

## 0.4.0

```text
- Beri diskon untuk satu biaya, selama bulan yang Anda pilih.
- Catat cuti untuk satu program atau untuk siswanya.
- Kelebihan bayar bisa disimpan sebagai saldo siswa dan dipakai untuk tagihan berikutnya.
- Tagihan yang keliru bisa dikurangi, dan uangnya bisa dikembalikan.
- Transfer yang masuk bisa diperiksa dulu sebelum tagihan dianggap lunas, dengan kode unik di jumlahnya.
- Denda telat bayar tersedia. Awalnya mati; nyalakan hanya kalau Anda memakainya.
- Ada laporan tunggakan menurut lamanya dan laporan saldo siswa.
```

## 0.3.0

```text
- Biaya sekarang diatur per program: pendaftaran, SPP bulanan, atau cicilan dengan uang muka.
- Data lama ikut dipindahkan ke susunan baru. Periksa harga tiap program setelah memperbarui.
- Beberapa tagihan bisa dibayar sekaligus dalam satu kwitansi.
- Setiap siswa punya kartu berisi program, tagihan, dan pembayarannya.
- Harga baru bisa diterapkan ke siswa lama lewat "Terapkan harga baru".
- Ada peringatan sebelum siswa yang kembali ditagih dua kali untuk hal yang sama.
```

## 0.2.1

```text
- Aplikasi bisa disambungkan ke server email Anda, lengkap dengan email uji.
- Orang lain tidak bisa lagi membuat akun Anda terkunci dengan sengaja salah memasukkan kata sandi.
- Tulisan menu di bagian bawah layar HP lebih pendek dan mudah dibaca.
```

## 0.2.0

```text
- Pasang logo dan ikon bimbel Anda sendiri.
- Aplikasi bisa ditaruh di layar utama HP lewat "Pasang aplikasi".
- Akun admin yang terkunci bisa dipulihkan dengan kode sekali pakai.
- Cadangan lengkap bisa diunduh dengan kode.
- Asisten AI bisa disambungkan, dan untuk sekarang hanya membaca profil akun. Awalnya mati.
```

## 0.1.0

```text
Versi pertama.

- Kelola siswa, guru, dan jadwal untuk satu atau banyak cabang.
- Buat tagihan SPP, terima cicilan, dan kirim kwitansi lewat WhatsApp.
- Tagihan bulanan bisa terbit otomatis.
- Guru absen dengan memindai kode QR yang terus berganti.
- Catat kas dan lihat laba rugi setiap cabang.
```
