# Resto: draft for its page

Checked against tag `resto/v0.3.1` (`32bb4136b7`) on 2026-12-26. The release notes are from the tags `resto/v0.1.0` to `v0.3.1`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Kasir restoran: pesanan, dapur, meja, dan laporan untuk satu atau banyak cabang.
```

## Kalimat pembuka

```text
Catat pesanan di kasir, dapur langsung melihatnya, lalu terima pembayaran. Penjualan setiap cabang terlihat di satu laporan.
```

## Untuk siapa

```text
Warung, kafe, atau restoran yang masih mencatat pesanan di kertas
Pemilik beberapa cabang yang ingin melihat penjualan semuanya di satu tempat
Kasir yang memakai laptop, tablet, atau HP
Tempat makan yang selalu punya internet, karena aplikasi ini tidak jalan tanpa internet
```

## Yang bisa dilakukan

```text
Ketuk menu untuk membuat pesanan, pilih meja atau bawa pulang, lalu simpan atau langsung bayar
Pesanan muncul di layar dapur, lengkap dengan catatan seperti "tidak pedas"
Pasang layar di dapur, atau layar untuk pelanggan di meja kasir, tanpa perlu masuk dengan akun
Lihat meja mana yang terisi dan pesanan mana yang belum dibayar
Catat pembayaran tunai, QRIS, transfer, atau kartu; satu pesanan boleh memakai beberapa cara bayar
Kembalian tunai dihitung sendiri, dan struk bisa dicetak dari browser
Buka dan tutup shift kasir, lalu lihat selisih uang di laci
Atur pajak restoran (PB1), biaya layanan, pembulatan, dan batas diskon kasir
Tandai menu yang habis, dan beri harga berbeda di tiap cabang
Kembalikan uang satu pesanan penuh, dengan alasan yang tercatat
Lihat penjualan per hari, kasir, dan cabang, lalu unduh ke Excel (CSV)
Pembayaran QRIS dan kartu hanya dicatat; uangnya tetap lewat bank atau mesin EDC Anda
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.3.1`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show resto/v0.3.1:<file>`):

| Service | Evidence |
|---|---|
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off until `auth.googleEnabled` is on (`src/features/auth/settings.ts`). The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:80`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test. |

Not outside services: the letters come from the app itself (`src/ui/style.css:6`), the QR code of the screen page is made in the browser (`src/features/resto/app/kiosk/Qr.tsx`), payments are only recorded (`docs/resto/SPEC.md`, "Settlement, integrity, and receipts"), and the live updates of the screens use the app's own address (`src/features/resto/app/live.ts:41`). `mcp` is disabled in `src/project/config.ts`. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** not needed. `wrangler.jsonc` binds only the app's own database: no R2, no AI.

## What does not work yet

- Not proven: the cashier on a real phone with its keyboard open, and printing a receipt. The project checked the cashier in a browser at phone sizes only (360 and 390 px).
- No offline use, no refund of part of an order, no direct printing to a thermal printer, no stock of ingredients (`docs/resto/SPEC.md`, "Non-goals").

## Tangkapan layar

Taken from the tag with invented data (`resto/contoh-isi.mjs`).

| File | Kind | Caption |
|---|---|---|
| `resto/1-kasir-laptop.webp` | laptop | Kasir: ketuk menu, pilih meja, lalu simpan atau bayar |
| `resto/2-pesanan-hp.webp` | hp | Meja yang terisi dan pesanan yang belum dibayar |
| `resto/3-dapur-laptop.webp` | laptop | TV dapur: pesanan yang harus dimasak, lengkap dengan catatannya |
| `resto/4-pelanggan-laptop.webp` | laptop | Layar pelanggan: pesanan dan totalnya terlihat saat kasir mencatat |
| `resto/5-laporan-laptop.webp` | laptop | Laporan penjualan semua cabang menurut cara bayar |
| `resto/6-menu-laptop.webp` | laptop | Daftar menu: ubah harga atau tandai yang habis |
| `resto/7-bayar-hp.webp` | hp | Terima pembayaran di HP; kembaliannya dihitung sendiri |

# Catatan rilis

## 0.3.1

```text
- Halaman kasir sekarang pas di layar HP, dari memilih menu sampai menerima pembayaran.
- Layar pelanggan dan kode QR untuk memasang layar sekarang tampil rapi.
- Logo restoran Anda muncul di layar pelanggan.
- Di HP, menu aplikasi di samping langsung tertutup setelah Anda memilih halaman.
```

## 0.3.0

```text
- Atur pajak restoran (PB1), biaya layanan, pembulatan, dan batas diskon kasir. Awalnya semua nol, jadi harga tidak berubah sebelum Anda mengaturnya.
- Beri diskon untuk satu pesanan, dengan alasan.
- Supervisor bisa mengembalikan uang satu pesanan penuh. Laporan menampilkan penjualan setelah dikurangi pengembalian.
- Makanan yang ditolak pelanggan bisa dibatalkan sebelum dibayar, walau sudah diantar.
- Kalau ada beberapa layar pelanggan, tiap kasir bisa memilih layar di depannya.
- Jumlah pesanan yang diubah dari dua perangkat tidak lagi saling menimpa.
- Pesanan tidak lagi tercatat dua kali saat internet lambat.
- Unduhan CSV sekarang memuat semua transaksi.
```

## 0.2.0

```text
Setelah memperbarui, kasir harus membuka shift sebelum menerima pembayaran.

- Kasir sekarang satu layar: ketuk menu, lalu simpan atau bayar.
- Shift kasir: isi uang modal, catat kas masuk dan keluar, lalu hitung uang saat tutup.
- Panduan awal untuk usaha baru: nama usaha, cabang, menu, dan meja, dengan contoh menu siap pakai.
- Pasang layar dapur, pelayan, dan pelanggan di TV atau tablet tanpa akun.
- Alur dapur bisa lebih singkat: satu tombol Selesai untuk satu pesanan.
- Tambah banyak meja sekaligus.
- Pasang logo dan ikon restoran Anda sendiri.
```

## 0.1.0

```text
Versi pertama.

- Kelola beberapa cabang dengan satu daftar menu; harga tiap cabang bisa berbeda.
- Catat pesanan per meja atau bawa pulang, dan pisahkan tagihan.
- Layar untuk dapur dan pelayan.
- Terima pembayaran dengan beberapa cara, lalu cetak struk.
- Beri peran untuk staf: supervisor, kasir, pelayan, atau dapur.
- Laporan penjualan per cabang dan catatan perubahan.
```
