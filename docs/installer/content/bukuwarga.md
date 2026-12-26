# BukuWarga: draft for its page

Checked against tag `bukuwarga/v0.1.0` (`7182e5bcf8`) on 2026-12-26. The release note is from the tag's plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Buku kas, iuran, surat, dan jadwal ronda untuk pengurus RT atau RW.
```

Evidence: `src/features/bukuwarga/client.ts` (Iuran, Kas, Surat, Ronda).

## Kalimat pembuka

```text
Catat iuran tiap rumah dan kas RT di satu tempat. Warga melihat kas dan tagihannya sendiri lewat satu tautan, tanpa membuat akun.
```

## Untuk siapa

```text
Pengurus RT atau RW yang masih memakai buku tulis atau Excel
Bendahara yang menagih iuran bulanan dari rumah ke rumah
Ketua dan sekretaris yang membuat surat pengantar dan jadwal ronda
Warga yang ingin tahu uang kas dipakai untuk apa
Satu RT atau satu RW; RW dengan beberapa RT memakai satu buku kas bersama
```

## Yang bisa dilakukan

```text
Lihat rumah mana yang sudah dan belum membayar iuran tiap bulan
Atur beberapa jenis iuran, tarif rumah kosong, dan keringanan untuk rumah tertentu
Catat pembayaran, lalu kirim tautan kuitansinya lewat WhatsApp
Buka WhatsApp dengan pesan tagihan yang sudah terisi; Anda sendiri yang menekan kirim
Warga mengirim foto bukti transfer; bendahara mencocokkannya dengan rekening, lalu menyetujui
Catat kas masuk dan keluar, dengan foto nota kalau perlu
Buat laporan bulanan untuk dicetak, dibuka di Excel, atau dikirim ke grup WhatsApp
Kunci bulan yang sudah selesai; catatan yang salah dibatalkan dengan alasan, bukan dihapus
Bagikan satu tautan berisi kas, pengumuman, dan kegiatan, tanpa nama penunggak
Warga mengajukan surat pengantar, ketua menyetujui, lalu suratnya siap dicetak
Atur kelompok ronda, catat kehadiran, dan lihat rekapnya
Beri peran untuk ketua, bendahara, sekretaris, dan pengawas
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.1.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat pengurus, untuk mengambil bentuk huruf. Halaman untuk warga tidak memakainya. | Selalu |
| WhatsApp | Nomor warga dan isi pesannya, misalnya nama, nomor rumah, tagihan, tautan, atau kode rumah. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show bukuwarga/v0.1.0:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, on the officers' app and the sign-in page only. Seen in a browser: the resident's link and a house's page ask for nothing outside the app. |
| WhatsApp | links to `wa.me` with the text filled in: `src/features/bukuwarga/app/bits.tsx:58,71`. The app sends nothing by itself. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:215`). |

Not outside services: photos of transfers and receipts are stored in the owner's own Cloudflare account; an Excel file is read in the browser (`src/features/bukuwarga/app/xlsx-read.ts`). `mcp` is disabled in `src/project/config.ts`. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `bukuwarga-private-files`, for the photos.

## What does not work yet

- Payments are only recorded. There is no QRIS or payment gateway, and nobody but the treasurer checks a proof of transfer against the bank account.
- WhatsApp messages are not sent automatically, and there is no message to all houses at once.
- A kind of dues can only start in the current month or later. What was owed before is one opening amount per house, not a list of months.
- One RT or RW per installation. An RW has one cash book; the RT is only a label on a house.
- NIK is not stored: the printed letter leaves a line for it. Only the ketua's picture of a signature can be added, not a certified digital signature.
- Ronda has a recap but no fines. Residents have no accounts: whoever holds a house's code can open that house's page, and whoever holds the link of a receipt can read its name and house number.
- A backup file holds no photos and no signature (the app says so on its backup page).
- Nothing in the tag's documents shows a real RT using it yet.

## Tangkapan layar

Taken from the tag with invented data (`bukuwarga/contoh-isi.mjs`): an RT that has used the app for six months. The proofs of transfer are drawings.

| File | Kind | Caption |
|---|---|---|
| `bukuwarga/1-beranda-laptop.webp` | laptop | Beranda: saldo kas, tunggakan, dan yang menunggu keputusan pengurus |
| `bukuwarga/2-warga-hp.webp` | hp | Yang dilihat semua warga dari tautan: kas dan pengumuman |
| `bukuwarga/3-iuran-laptop.webp` | laptop | Papan iuran: rumah yang lunas dan yang belum, bulan demi bulan |
| `bukuwarga/4-rumah-hp.webp` | hp | Halaman satu rumah: tagihan dan bukti transfer yang dikirim |
| `bukuwarga/5-bukti-laptop.webp` | laptop | Bendahara memeriksa bukti transfer sebelum menyetujui |
| `bukuwarga/6-laporan-laptop.webp` | laptop | Laporan kas bulanan, siap dikirim ke grup atau dicetak |
| `bukuwarga/7-surat-laptop.webp` | laptop | Surat pengantar yang sudah disetujui, siap dicetak |
| `bukuwarga/8-ronda-laptop.webp` | laptop | Kelompok ronda dan jadwal berikutnya |

# Catatan rilis

## 0.1.0

```text
Versi pertama.

- Data rumah dan warga, bisa ditempel dari Excel.
- Iuran per rumah: tarif, keringanan, tunggakan, pembayaran, dan kuitansi.
- Buku kas, laporan bulanan, dan tutup bulan.
- Pesan tagihan yang tinggal dikirim lewat WhatsApp.
- Tautan untuk warga, dan kode untuk membuka halaman rumahnya sendiri.
- Bukti transfer dari warga yang diperiksa bendahara.
- Pengumuman, kegiatan, surat pengantar, dan jadwal ronda.
- Peran untuk ketua, bendahara, sekretaris, dan pengawas.
```
