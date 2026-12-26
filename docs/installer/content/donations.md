# RuangDerma: draft for its page

Checked against tag `donations/v0.2.3` (`19d4fb4628`) on 2026-12-26. The app was called Donasi up to 0.2.2; its usecase stays `donations`. The release notes are from the tags `donations/v0.1.0` to `v0.2.3`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Halaman galang dana: orang berdonasi tanpa akun, tim Anda memeriksa transfernya.
```

Evidence: `docs/donations/SPEC.md`, "Scope" (guests, manual transfer; Duitku is not built yet), `src/features/donations/admin/Pembayaran.tsx`.

## Kalimat pembuka

```text
Buat halaman kampanye dan terima donasi langsung ke rekening lembaga Anda. Tim Anda mencocokkan setiap transfer sebelum donasi tercatat lunas.
```

## Untuk siapa

```text
Yayasan, masjid, panti asuhan, atau komunitas yang menggalang dana sendiri
Lembaga yang menerima zakat, infak, atau qurban
Panitia bantuan bencana yang perlu halaman donasi untuk dibagikan
Satu lembaga dengan timnya sendiri; orang luar tidak bisa membuat kampanye
```

## Yang bisa dilakukan

```text
Buat halaman kampanye dengan gambar, cerita, target, batas waktu, dan kabar terbaru
Pilih bentuk donasi: nominal pilihan, paket, qurban, zakat fitrah, atau kalkulator zakat
Donatur mengisi nama dan nomor WhatsApp saja, tanpa membuat akun
Tambahkan kode unik di akhir jumlah transfer supaya mudah dicocokkan
Donatur mengirim foto bukti transfer dari halaman donasinya
Tim Anda mencocokkan uang yang masuk di rekening, lalu menandai donasi lunas
Hubungi donatur lewat WhatsApp dengan pesan yang sudah terisi; Anda sendiri yang mengirimnya
Donatur mendapat halaman kuitansi yang bisa dicetak
Tampilkan daftar donatur dan doanya; nama donatur anonim diganti "Hamba Allah"
Lihat laporan donasi per kampanye, lalu unduh ke Excel
Belum ada QRIS atau pembayaran otomatis; donasi masuk lewat transfer bank
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.2.3`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| WhatsApp | Saat tim menghubungi donatur: nomor, nama, dan rincian donasinya. Saat halaman dibagikan: judul dan alamatnya. | Saat tombolnya ditekan |
| Facebook dan Telegram | Judul dan alamat halaman kampanye yang dibagikan. | Saat tombolnya ditekan |
| YouTube atau Vimeo | Alamat internet (IP) pengunjung, kalau Anda memasang video di cerita kampanye. | Hanya kalau Anda nyalakan |
| Cloudflare Turnstile | Alamat internet (IP) donatur dan tanda dari browsernya, untuk menolak robot. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data donasi tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show donations/v0.2.3:<file>`):

| Service | Evidence |
|---|---|
| WhatsApp | links with the text filled in: `src/features/donations/app/Donasi.tsx:58`, `public/CampaignDetail.tsx:32`, `public/invoice.ts:45`, `public/WhatsApp.tsx:19`. The app sends nothing by itself. |
| Facebook, Telegram | share links, `src/features/donations/public/CampaignDetail.tsx:33-34` |
| YouTube, Vimeo | a video that the team puts in a story: `src/features/donations/sanitize.ts:71,73` |
| Turnstile | `src/features/donations/security.ts:72`, `public/turnstile-widget.ts:8`; off until both keys are filled in (`src/features/donations/settings.ts`) |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:9`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:216`). |

Not outside services: the letters (`src/ui/style.css:5`), the QR code of a receipt, and the Excel file come from the app itself since 0.2.3 (seen in a browser: the list, a campaign, a donor's own page, a receipt, the queue, the report with its Excel download, the form editor, and the settings ask for nothing outside the app); the price of gold for the zakat calculator is typed by the admin, and pictures and proofs are stored in the owner's own Cloudflare account. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds two R2 buckets, `donasi-public-files` (covers) and `donasi-private-files` (proofs of transfer).

## What does not work yet

- No automatic payment: Duitku and QRIS are planned, not built (`docs/donations/SPEC.md`, "Scope"). A donation is paid only after somebody of the team marks it so.
- Every member of the team (CS) sees every donation with the donor's name and number, and may mark it paid. Only an admin can undo that.
- With **Mode login** on **Google-only untuk pengguna**, no new team member (CS) can be added, and only a CS whose account was made through Google before 0.2.3 can sign in. The way out: switch **Mode login** back to **Password dan Google (opsional)**, then make the account. It is off by default (`src/features/auth/server.ts:167`; tried on a copy).
- The donor's page says to ask CS for a new link when it is lost, but the team has no button that makes one.
- The amount shown on a campaign includes the unique codes; the report counts them apart, so the two can differ by a few rupiah.
- The price of gold and the nisab do not update by themselves. The calculator helps to count; it is not a fatwa.
- No accounts for donors, no recurring donation, no automatic messages, no fundraisers or commissions.
- A backup file holds no covers and no proofs of transfer; the app does not say so.

## Tangkapan layar

Taken from tag `donations/v0.2.2` with invented data (`donations/contoh-isi.mjs`). All seven were taken again from `donations/v0.2.3` and compared: the screens look the same, so the pictures stayed. The covers are drawings, and the bank account is made of zeros.

| File | Kind | Caption |
|---|---|---|
| `donations/1-daftar-laptop.webp` | laptop | Halaman depan: kampanye yang sedang berjalan dan dana yang terkumpul |
| `donations/2-kampanye-hp.webp` | hp | Halaman kampanye di HP donatur |
| `donations/3-invoice-hp.webp` | hp | Setelah mengisi donasi: jumlah transfer, rekening, dan tempat mengirim bukti |
| `donations/4-antrean-laptop.webp` | laptop | Tim memeriksa transfer, lalu menandai donasi lunas |
| `donations/5-zakat-hp.webp` | hp | Kalkulator zakat penghasilan, maal, dan emas |
| `donations/6-laporan-laptop.webp` | laptop | Laporan donasi yang sudah lunas dan yang masih menunggu |
| `donations/7-formulir-laptop.webp` | laptop | Atur nominal dan bentuk formulir untuk tiap kampanye |

# Catatan rilis

## 0.2.3

```text
Aplikasi ini sekarang bernama RuangDerma. Dulu namanya Donasi. Tidak ada yang pindah atau hilang: alamat, akun, kampanye, donasi, kuitansi, dan semua tautan tetap sama, dan Anda tidak perlu masuk lagi. Nama dan logo yang sudah Anda pasang sendiri tidak berubah.

Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Penting: orang luar tidak bisa lagi mendaftar sendiri menjadi anggota tim. Dulu ada pengaturan "Pendaftaran publik". Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa melihat data donatur dan menandai donasi lunas. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup. Hanya admin yang bisa menambah akun tim.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

- Menu Bagikan di laptop kini mengirim alamat lengkap kampanye, jadi tautan di WhatsApp, Facebook, Telegram, dan email bisa dibuka.
- Kode QR di kuitansi dan unduhan Excel kini dibuat tanpa mengambil program dari situs lain.
```

## 0.2.2

```text
- Halaman kampanye dan daftar donatur tetap ringan walau banyak yang membukanya.
- Admin bisa mengisi nama tampilan untuk akun tim.
- Tampilan di HP lebih nyaman disentuh.
```

## 0.2.1

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Admin bisa menyambungkan server email sendiri dan mengirim email uji. Donatur belum dikirimi email.
- Akun tim tidak lagi terkunci karena orang lain salah memasukkan kata sandi.
- Halaman masuk, backup, dan pengaturan lebih rapi.
```

## 0.2.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Pasang logo dan ikon lembaga Anda sendiri.
- Aplikasi bisa dipasang di layar utama HP lewat menu "Pasang aplikasi".
- Admin yang lupa kata sandi bisa dipulihkan dengan kode sekali pakai.
- Asisten AI bisa disambungkan ke akun Anda. Awalnya mati, dan data donasi tidak ikut.
- Aplikasi memberi tahu saat ada versi baru.
```

## 0.1.0

```text
Versi pertama.

- Halaman kampanye dengan cerita, kabar, target, dan delapan bentuk formulir donasi.
- Donasi tanpa akun lewat transfer bank, dengan kode unik.
- Bukti transfer dari donatur, yang dicocokkan tim Anda.
- Kuitansi yang bisa dicetak.
- Daftar donatur dan doa, dengan pilihan anonim.
- Laporan donasi dengan unduhan Excel.
```
