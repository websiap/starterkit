# Shopkit: draft for its page

Checked against tag `shopkit/v0.1.1` (`1a49621359`) on 2026-12-26. The release notes are the ones in the tag (`src/project/release-notes.md`). How to enter it: `README.md`.

## Ringkasan satu baris

```text
Toko online milik sendiri: katalog, pesanan, ongkir, stok, dan laporan.
```

Evidence: `src/features/shopkit/client.ts`, `src/features/shopkit/admin/CourierForm.tsx`.

## Kalimat pembuka

```text
Buka toko online dengan alamat sendiri. Pembeli memesan tanpa harus punya akun, dan Anda mengurus pesanan, stok, dan pengiriman di satu tempat.
```

## Untuk siapa

```text
Pemilik toko yang ingin berjualan di situsnya sendiri
Usaha rumahan yang selama ini mencatat pesanan dari obrolan
Toko yang punya reseller dengan harga khusus
Penjual barang kiriman maupun produk digital, seperti buku elektronik
```

## Yang bisa dilakukan

```text
Pajang produk dengan foto, kategori, ukuran, warna, dan harga coret
Pembeli memesan dari HP tanpa harus membuat akun
Tulis sendiri tarif kurir per wilayah; ongkir dihitung dari alamat dan berat barang
Terima transfer bank atau bayar di tempat; Anda memeriksa uangnya sebelum menandai lunas
Pembeli mengirim data dan foto bukti transfer dari halaman pesanannya
Stok berkurang sendiri saat ada pesanan, dan setiap perubahannya tercatat
Kemas, isi nomor resi, dan cetak invoice atau daftar isi paket
Buat kupon, potongan harga, gratis ongkir, dan paket beberapa produk
Beri harga khusus untuk grup reseller
Atur apa yang boleh dilihat dan diubah oleh tiap staf
Lihat penjualan dan laba per produk, lalu unduh ke Excel
Belum bisa: ongkir otomatis dari ekspedisi, lacak paket, dan sambungan ke marketplace
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.1.1`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Data wilayah websiap (wilayah.websiap.my.id) | Permintaan daftar kecamatan dan kode pos: saat toko baru disiapkan, dan saat tombolnya ditekan. Data toko dan pembeli tidak ikut. | Selalu |
| WhatsApp | Nomor pembeli dan isi pesan yang Anda pilih, misalnya nama dan rincian pesanan. | Saat tombolnya ditekan |
| Duitku (pembayaran online) | Nama, email, nomor telepon, nomor pesanan, dan jumlah yang dibayar pembeli. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat email dan isi email untuk pembeli dan staf: rincian pesanan, status, dan pengingat. | Hanya kalau Anda nyalakan |
| Cloudflare Turnstile | Alamat internet (IP) pembeli dan tanda dari browsernya, untuk menolak robot. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk staf. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data toko tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show shopkit/v0.1.1:<file>`):

| Service | Evidence |
|---|---|
| Region data | The address is in `src/features/shopkit/region-data.ts:26`, the request in `regions.ts:76`. Since 0.1.1 it is asked for without a button: when staff who may manage shipping open Home (`admin/Home.tsx:46`, `admin/DeliveryNotice.tsx`) and the shop has no region data yet. Once is enough; after a failure it tries by itself at most once per hour, and Home shows a button to try again. A shop that sells only digital products is not asked. After that only the button in **Pengaturan > Pengiriman** asks again. The app keeps its own copy and asks for nothing at checkout. *Kapan* is "Selalu" because a new shop does it without anybody choosing it. |
| WhatsApp | links with the text filled in, `src/features/shopkit/format.ts:24`, `whatsapp.ts`. The app sends nothing by itself. |
| Duitku | `src/features/shopkit/duitku.ts:14-15,73`, `online.ts:72`; off by default (`shopkit.online` in `settings.ts`) and needs the shop's own Duitku account |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Which emails: `src/features/shopkit/email-templates.ts`. |
| Turnstile | `src/features/shopkit/turnstile.ts:17`, `site/turnstile.ts:5`; off until both keys are filled in |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109`. For staff only: buyers have accounts of their own. |
| AI assistants | off by default in `src/features/mcp/settings.ts:10`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); the shop has none, and `notes` is disabled in `src/project/config.ts`. |

Not outside services: the letters come from the app itself since 0.1.1 (`src/ui/style.css:5`; seen in a browser: the shop's home, a product, the checkout, an invoice, and the admin's Home, shipping, and report pages ask for nothing outside the app); photos, proofs of transfer, and digital files are stored in the owner's own Cloudflare account. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `shopkit-files` (photos, proofs, digital files).

## What does not work yet

- A new shop sells no physical goods until the admin adds a courier in **Pengaturan > Pengiriman** (or turns on **Ambil di Toko**). Home says so with a button, and checkout tells the buyer.
- Shipping costs are what the seller typed per region (a flat amount or per kilogram). No expedition is asked, so a wrong rate is the seller's cost. A tracking number is only text; nothing follows the parcel.
- A bank transfer is checked by a person. The proof is a picture from the buyer: look at the account's own list of transactions before marking an order paid.
- Online payment through Duitku is the one that marks an order paid by itself. It is off, needs an account at Duitku, and its automatic report was never tried on a deployed app (`docs/shopkit/HANDOFF.md`), so the page does not promise it.
- Some admin texts promise email even while no email server is filled in: digital goods (`src/features/shopkit/admin/DigitalFields.tsx:49`, `admin/ProductForm.tsx:205`) and the answer to a reseller (`admin/ResellerApplications.tsx:92`). Without email the buyer finds the files on the invoice page, and the reseller sees the answer on the sign-up page.
- A shop that saved its reseller form before 0.1.1 keeps the old opening sentence, which promises news by email. The admin changes it in **Reseller > Formulir**.
- When staff fill in the shipping cost later (**Dihitung oleh Staf**), no message tells the buyer so, not even with email on. The invoice page shows the new total; staff can write to the buyer through WhatsApp.
- Whoever has the address of an invoice sees that order with name and address: do not share it.
- A new staff account may do everything until the admin limits it in **Hak Akses**.
- No import from another shop or a marketplace. Pre-order and lists for resellers exist, are off by default, and are left out of the page.
- A backup file holds no photos, proofs, or digital files; the app does not say so.

## Tangkapan layar

Taken with invented data (`shopkit/contoh-isi.mjs`): picture 3 from tag `shopkit/v0.1.1`, the others from `shopkit/v0.1.0`. All eight were taken again from `shopkit/v0.1.1` and compared: only the invoice page looks different (the box about keeping its address), so the others stayed. The products are drawings, the regions are invented, and the bank account is made of zeros.

| File | Kind | Caption |
|---|---|---|
| `shopkit/1-toko-laptop.webp` | laptop | Toko Anda: produk, harga coret, dan tanda stok habis |
| `shopkit/2-checkout-hp.webp` | hp | Pembeli memilih kurir; ongkir mengikuti tarif yang Anda tulis |
| `shopkit/3-invoice-hp.webp` | hp | Halaman pesanan: jumlah transfer, rekening, dan tombol untuk mengirim bukti |
| `shopkit/4-periksa-laptop.webp` | laptop | Data dan foto bukti dari pembeli, untuk Anda cocokkan dengan rekening |
| `shopkit/5-order-laptop.webp` | laptop | Semua pesanan dengan status bayar dan kirimnya |
| `shopkit/6-ongkir-laptop.webp` | laptop | Tulis tarif kurir per wilayah, atau hitung ongkir per pesanan |
| `shopkit/7-laporan-laptop.webp` | laptop | Laporan penjualan dan laba per produk |
| `shopkit/8-home-laptop.webp` | laptop | Yang perlu dikerjakan hari ini dan stok yang menipis |

# Catatan rilis

## 0.1.1

```text
Perbaikan supaya toko baru bisa langsung menerima pesanan.

- Daftar kecamatan untuk alamat pembeli kini terisi sendiri saat Anda pertama kali membuka Home. Kalau gagal, Home menampilkan alasannya dan satu tombol untuk mencoba lagi.
- Home memberi tahu kalau belum ada kurir, dengan tombol untuk menambahkannya.
- Kalau pengiriman belum disiapkan, pembeli membaca pesan yang jelas di checkout, bukan pencarian alamat yang kosong.
- Checkout dan halaman invoice hanya menjanjikan email kalau toko Anda memang mengirimnya. Kalau tidak, pembeli diminta menyimpan alamat halaman invoice, dengan tombol untuk menyalinnya.
- Checkout menjelaskan bahwa data pembeli yang tidak jadi memesan disimpan 30 hari. Setelah itu datanya terhapus sendiri.

Yang perlu Anda lakukan: buka Home sekali. Kalau ada kotak kuning, tekan tombolnya. Toko yang sudah menerima pesanan tidak perlu mengatur apa pun.
Kalau Anda membuka pendaftaran reseller tetapi email belum aktif, periksa kalimat pembukanya di Reseller > Formulir. Kalimat lama menjanjikan kabar lewat email.
```

## 0.1.0

```text
Versi pertama.

- Toko dengan halaman produk, kategori, keranjang, dan pemesanan tanpa akun.
- Produk dengan ukuran dan warna, stok, paket, dan produk digital.
- Tarif kurir per wilayah yang Anda tulis sendiri.
- Transfer bank dengan kode unik dan bukti dari pembeli, serta bayar di tempat.
- Pembayaran online lewat Duitku kalau Anda punya akunnya. Awalnya mati.
- Pengiriman dengan nomor resi, retur, dan pengembalian uang yang dicatat.
- Kupon, potongan harga, dan harga khusus reseller.
- Laporan penjualan dan stok dengan unduhan Excel.
- Hak akses untuk tiap staf.
```
