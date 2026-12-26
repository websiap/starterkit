# Kioslink: draft for its page

Checked against tag `kioslink/v0.2.0` (`0c3d04175d`) on 2026-12-26. The release note of 0.2.0 is the one in the tag (`src/project/release-notes.md`); 0.1.0 has none, so its note is written here from the tag. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Satu halaman untuk link bio Anda, sekaligus tempat menjual produk digital.
```

Evidence: `docs/kioslink/SPEC.md`, section 1; `src/features/kios/client.ts`. Written for 0.1.0 and still right for 0.2.0.

## Kalimat pembuka

```text
Pasang satu alamat di bio media sosial Anda. Di sana orang menemukan semua link Anda, dan bisa langsung membeli e-book, templat, atau file lain.
```

## Untuk siapa

```text
Pembuat konten yang ingin satu alamat untuk semua link-nya
Penulis, guru, dan desainer yang menjual e-book, templat, atau lembar kerja
Penjual di lynk.id yang ingin punya halaman sendiri
Satu penjual untuk satu toko; belum untuk barang yang dikirim lewat kurir
```

## Yang bisa dilakukan

```text
Susun halaman dari blok: link, teks, gambar, video, dan produk
Atur warna, foto, dan bentuk tombol, dengan pratinjau tampilan HP
Jual file atau link dengan harga tetap, bayar sesukanya, atau gratis
Terima transfer bank; Anda memeriksa rekening, lalu menandai pesanan lunas
Pembeli mengunduh dari Area Pembeli dengan kode yang dikirim ke emailnya
Buat voucher, flash sale, dan tambahan yang ditawarkan saat checkout
Pembeli yang sudah lunas bisa memberi bintang dan ulasan; Anda bisa membalas
Lihat jumlah kunjungan, klik tiap blok, dan penjualan
Salin produk digital dari akun lynk.id Anda; filenya Anda unggah sendiri
Satu pesanan untuk satu produk; belum ada keranjang belanja atau pengembalian uang
Periksa pesanan baru di Beranda; Anda belum tentu mendapat email saat ada yang membeli
Wajib punya server email: tanpa itu toko belum bisa menerima pesanan
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.2.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Server email pilihan Anda | Alamat email pembeli dan isi email: rincian pesanan, rekening Anda, tautan pesanan, dan kode masuk. Wajib untuk berjualan. | Hanya kalau Anda nyalakan |
| Duitku (pembayaran online) | Nama, email, nomor telepon kalau diisi, nomor pesanan, nama produk, dan jumlah yang dibayar pembeli. | Hanya kalau Anda nyalakan |
| YouTube atau TikTok | Alamat internet (IP) pengunjung, di halaman yang Anda pasangi video dari sana. | Hanya kalau Anda nyalakan |
| Situs asal gambar | Alamat internet (IP) pengunjung, kalau Anda menulis alamat gambar dari situs lain di teks atau deskripsi. | Hanya kalau Anda nyalakan |
| Meta Pixel | Kunjungan, produk yang dilihat, dan jumlah pembelian, tanpa nama atau email. Awalnya pengunjung ditanya dulu. | Hanya kalau Anda nyalakan |
| Google Analytics | Kunjungan, produk yang dilihat, dan jumlah pembelian, tanpa nama atau email. Awalnya pengunjung ditanya dulu. | Hanya kalau Anda nyalakan |
| lynk.id (impor produk) | Kunci API Anda, untuk membaca daftar produk Anda di sana. Kuncinya tidak disimpan. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk admin. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data toko dan pembeli tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show kioslink/v0.2.0:<file>`):

| Service | Evidence |
|---|---|
| Email server | `src/features/mail/smtp.ts`; off by default in `src/features/mail/settings.ts`. The shop is closed without it: `open: mailEnabled(sql)` in `src/features/kios/payments.ts`. Which emails: `src/features/kios/emails.ts`. |
| Duitku | `src/features/kios/duitku.ts:15-16,71`, `online.ts:74`; off by default (`kios.online` in `settings.ts`) and needs the seller's own account |
| YouTube, TikTok | `VideoFrame` in `src/features/kios/site/Storefront.tsx:140`: a frame of `youtube-nocookie.com` or `tiktok.com`, in a video block or a product's video |
| Pictures from elsewhere | `img-src https:` in `src/features/kios/site/policy.ts`; a picture uploaded in the app stays in the app. The import keeps pictures inside a description at lynk.id and says so (`import.ts`). |
| Meta Pixel, Google Analytics | `src/features/kios/site/lacak.ts:28,34`; off until an id is filled in. Seen in a browser with made-up ids: nothing is asked for before **Izinkan**, and the order page asks for nothing even after it. The seller can choose **Langsung** instead, which does not ask first (`settings.ts`). |
| lynk.id | `src/features/kios/lynk.ts:20,36`, and the product's picture from the address that lynk.id gives (`import.ts:52`) |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109`. For the admin only: buyers use a code by email. |
| AI assistants | off by default in `src/features/mcp/settings.ts`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |

Not outside services: the letters come from the app itself (`src/ui/style.css`, `src/features/kios/site/fonts/`; seen in a browser: the shop, a product, the checkout, an order, Area Pembeli, and the admin's pages ask for nothing outside the app); pictures and product files are stored in the owner's own Cloudflare account. The links on the page and a product given as a link open only when somebody presses them. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Who sees what:** only admins read orders, buyers, and statistics. A buyer signs in to Area Pembeli with a code sent to the email of the order and sees that email's orders only (`src/features/kios/buyers.ts`). A stranger who gets an account through **Pendaftaran publik** (off by default) sees nothing of the shop: checked, every admin address answers 403.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `kioslink-files` (pictures and product files).

## What does not work yet

- Without an email server the shop takes no orders at all, not even for free products. With wrong email details it does take orders, but no code arrives, so the buyer cannot reach the files. No page of the app says that an email failed. Send the test email in **Pengaturan** first.
- The seller gets no email about a new order or a transfer to check when the admin signs in with a username and password: such an account has no email address, and there is no field for one. Look at **Beranda**, which counts the transfers that wait.
- A bank transfer is checked by a person. **Sudah Transfer** is only the buyer's word, with a name and a bank, and no picture of the proof. Look at the account before pressing **Konfirmasi Lunas**.
- Online payment through Duitku is the one that marks an order paid by itself. It is off, needs an account at Duitku, and was tried once in Duitku's test mode, on a development computer, never with real money or on a deployed app (`docs/kioslink/PLAN.md`, 5). The page does not promise it.
- Files are not protected after the download: a buyer can pass them on. A product given as a link (Google Drive, say) is as open as that link.
- Whoever has the link of an order sees it with the buyer's email, but never the files.
- Refunds are not in the app: a paid order cannot be cancelled or marked as returned.
- One product per order (with its add-ons), no cart. Several bank accounts can be saved, but buyers see only the first.
- No goods that need shipping, no classes, no event tickets, no booking.
- The import copies title, description, price, and picture. Files, stock, vouchers, reviews, old orders, and buyers stay at lynk.id.
- Meta Pixel and Google Analytics were not checked with real ids (`docs/kioslink/PLAN.md`, 16.5).
- A file is at most 25 MB. A backup file holds no pictures or product files, and the backup page does not say so: keep the originals.

## Tangkapan layar

Taken from the tag with an invented seller (`kioslink/contoh-isi.mjs`). The pictures are drawings, the buyers have example.com addresses, and the bank account is made of zeros. In `1-halaman-laptop` the address of the shop was replaced by one at example.com, because the copy ran on a local address.

| File | Kind | Caption |
|---|---|---|
| `kioslink/1-halaman-laptop.webp` | laptop | Susun halaman dari blok, dengan pratinjau tampilan di HP |
| `kioslink/2-toko-hp.webp` | hp | Yang dilihat orang saat membuka link di bio Anda |
| `kioslink/3-produk-hp.webp` | hp | Halaman produk dengan bintang, jumlah terjual, dan voucher |
| `kioslink/4-transfer-hp.webp` | hp | Setelah memesan: rekening, jumlah transfer, dan batas waktunya |
| `kioslink/5-konfirmasi-laptop.webp` | laptop | Pembeli melapor sudah transfer; Anda periksa rekening, lalu konfirmasi |
| `kioslink/6-pembeli-hp.webp` | hp | Area Pembeli: file yang sudah dibayar bisa diunduh |
| `kioslink/7-statistik-laptop.webp` | laptop | Kunjungan, klik, dan penjualan 30 hari terakhir |
| `kioslink/8-ulasan-laptop.webp` | laptop | Ulasan dari pembeli, dengan balasan Anda |

# Catatan rilis

## 0.2.0

```text
Versi ini melengkapi penjualan produk digital. Data toko yang sudah ada tetap utuh.

- Flash sale: harga khusus dengan waktu mulai, waktu selesai, dan kuota. Hitung mundurnya tampil di halaman produk dan checkout.
- Add-on: tawarkan tambahan di checkout, lengkap dengan file atau link sendiri.
- Ulasan pembeli: pembeli memberi bintang dan ulasan dari Area Pembeli. Anda bisa membalas atau menyembunyikannya di menu Ulasan.
- Deskripsi produk boleh memakai HTML: tebal, daftar, link, dan gambar.
- Blok teks kini menampilkan ganti baris seperti yang Anda ketik. Blok yang sudah ada tidak berubah sampai teksnya Anda ubah.
- Pertanyaan pilihan: pembeli memilih jawaban dari daftar yang Anda buat, bukan hanya mengetik bebas.
- Jumlah terjual: tampilkan "12 terjual" di halaman dan kartu produk. Nyalakan per produk di formulir produk. Pesanan lunas yang lama ikut dihitung.
- Video produk: tambahkan link YouTube atau TikTok, dan videonya diputar di halaman produk.
- Impor produk digital dari lynk.id memakai kunci API Anda.
- Meta Pixel dan Google Analytics di Pengaturan > Pelacakan iklan. Bawaannya, pengunjung ditanya dulu sebelum pelacakan dimulai.

Yang perlu Anda tahu: ulasan langsung aktif untuk semua produk. Matikan per produk lewat "Tampilkan ulasan" di formulir produk.
```

## 0.1.0

```text
Versi pertama.

- Halaman link bio dari blok: link, teks, gambar, video, media sosial, dan produk.
- Tampilan dengan warna, foto, dan bentuk tombol pilihan Anda.
- Produk digital berupa file atau link, dengan harga tetap, bayar sesukanya, atau gratis.
- Pemesanan tanpa akun, dengan transfer bank yang Anda periksa sendiri.
- Pembayaran online lewat Duitku kalau Anda punya akunnya. Awalnya mati.
- Area Pembeli untuk mengunduh, dengan kode yang dikirim ke email.
- Voucher, dan statistik kunjungan, klik, serta penjualan.
```
