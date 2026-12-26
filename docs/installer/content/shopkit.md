# Shopkit: draft for its page

Checked against tag `shopkit/v0.1.0` (`cc30da1d86`), the only one, on 2026-12-26. How to enter it: `README.md`.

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

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.1.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat pembeli dan staf, untuk mengambil bentuk huruf. | Selalu |
| Data wilayah websiap (wilayah.websiap.my.id) | Permintaan daftar kecamatan dan kode pos. Data toko dan pembeli tidak ikut. | Saat tombolnya ditekan |
| WhatsApp | Nomor pembeli dan isi pesan yang Anda pilih, misalnya nama dan rincian pesanan. | Saat tombolnya ditekan |
| Duitku (pembayaran online) | Nama, email, nomor telepon, nomor pesanan, dan jumlah yang dibayar pembeli. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat email dan isi email untuk pembeli dan staf: rincian pesanan, status, dan pengingat. | Hanya kalau Anda nyalakan |
| Cloudflare Turnstile | Alamat internet (IP) pembeli dan tanda dari browsernya, untuk menolak robot. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk staf. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data toko tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show shopkit/v0.1.0:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`. Seen in a browser on the shop's home, a product, the checkout, an invoice, and the admin's pages; nothing else outside the app was asked for. |
| Region data | `src/features/shopkit/region-data.ts:26`, `regions.ts:60`: the admin's button in **Pengaturan > Pengiriman**. The app keeps its own copy and asks for nothing at checkout. |
| WhatsApp | links with the text filled in, `src/features/shopkit/format.ts:24`, `whatsapp.ts`. The app sends nothing by itself. |
| Duitku | `src/features/shopkit/duitku.ts:14-15,71`, `online.ts:73`; off by default (`shopkit.online` in `settings.ts`) and needs the shop's own Duitku account |
| Email server | `src/features/mail/smtp.ts:140`; off by default in `src/features/mail/settings.ts:12`. Which emails: `src/features/shopkit/email-templates.ts`. |
| Turnstile | `src/features/shopkit/turnstile.ts:17`, `site/turnstile.ts:5`; off until both keys are filled in |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. For staff only: buyers have accounts of their own. |
| AI assistants | off by default in `src/features/mcp/settings.ts:10`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); the shop has none, and `notes` is disabled in `src/project/config.ts`. |

Not outside services: photos, proofs of transfer, and digital files are stored in the owner's own Cloudflare account. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `shopkit-files` (photos, proofs, digital files).

## What does not work yet

- Before the first sale the admin must press the button that fetches the region data (**Pengaturan > Pengiriman**) and add a courier. Without the region data a buyer finds no district and cannot order anything but digital products.
- Shipping costs are what the seller typed per region (a flat amount or per kilogram). No expedition is asked, so a wrong rate is the seller's cost. A tracking number is only text; nothing follows the parcel.
- A bank transfer is checked by a person. The proof is a picture from the buyer: look at the account's own list of transactions before marking an order paid.
- Online payment through Duitku is the one that marks an order paid by itself. It is off, needs an account at Duitku, and its automatic report was never tried on a deployed app (`docs/shopkit/HANDOFF.md`), so the page does not promise it.
- Checkout says "Invoice dan status pesanan dikirim ke email ini", but nothing is sent until the admin fills in an email server. Until then the buyer has only the invoice page: they must keep its address.
- A buyer who fills in the first step and does not order is kept for 30 days in **Order > Tertinggal** with name, email, and number, and gets one reminder when email is on. The checkout page does not say so.
- Whoever has the address of an invoice sees that order with name and address: do not share it.
- A new staff account may do everything until the admin limits it in **Hak Akses**.
- No import from another shop or a marketplace. Pre-order and lists for resellers exist, are off by default, and are left out of the page.
- A backup file holds no photos, proofs, or digital files; the app does not say so.

## Tangkapan layar

Taken from the tag with invented data (`shopkit/contoh-isi.mjs`). The products are drawings, the regions are invented, and the bank account is made of zeros.

| File | Kind | Caption |
|---|---|---|
| `shopkit/1-toko-laptop.webp` | laptop | Toko Anda: produk, harga coret, dan tanda stok habis |
| `shopkit/2-checkout-hp.webp` | hp | Pembeli memilih kurir; ongkir mengikuti tarif yang Anda tulis |
| `shopkit/3-invoice-hp.webp` | hp | Halaman pesanan: jumlah transfer, rekening, dan tempat mengirim bukti |
| `shopkit/4-periksa-laptop.webp` | laptop | Data dan foto bukti dari pembeli, untuk Anda cocokkan dengan rekening |
| `shopkit/5-order-laptop.webp` | laptop | Semua pesanan dengan status bayar dan kirimnya |
| `shopkit/6-ongkir-laptop.webp` | laptop | Tulis tarif kurir per wilayah, atau hitung ongkir per pesanan |
| `shopkit/7-laporan-laptop.webp` | laptop | Laporan penjualan dan laba per produk |
| `shopkit/8-home-laptop.webp` | laptop | Yang perlu dikerjakan hari ini dan stok yang menipis |

# Catatan rilis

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
