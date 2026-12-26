# GelarEvent: draft for its page

Checked against tag `event/v0.3.3` (`8fa90b3cc1`) on 2026-12-26. The app was called Acara up to 0.3.2; its usecase stays `event`, and "acara" stays the word for an event. The release notes are the ones in the tag (`src/project/release-notes.md`). How to enter it: `README.md`.

## Ringkasan satu baris

```text
Jual atau bagikan tiket acara, lalu periksa tiket peserta di pintu masuk.
```

Evidence: `docs/event/SPEC.md` (free and paid tickets), `src/features/event/app/EventWorkspace.tsx` (check-in).

## Kalimat pembuka

```text
Buat halaman acara, terima pendaftaran, dan catat siapa yang hadir. Peserta mendapat tiket dengan kode QR tanpa membuat akun.
```

## Untuk siapa

```text
Komunitas dan panitia yang mengadakan kelas, lomba, atau pertemuan
Lembaga pelatihan yang membuka pendaftaran berbayar
Pengurus kegiatan rutin, misalnya setiap pekan
Satu penyelenggara dengan timnya sendiri; belum cocok untuk konser besar
```

## Yang bisa dilakukan

```text
Buat halaman acara dengan gambar, lokasi, dan keterangan
Buka tiket gratis, berbayar, atau donasi, dengan batas jumlahnya
Atur jadwal berulang untuk kegiatan rutin
Terima transfer bank; Anda memeriksa uangnya, lalu menandai pesanan lunas
Tiket peserta punya kode QR dan bisa dicetak
Pindai tiket dengan kamera HP, atau cari nama peserta di pintu masuk
Beri petugas tautan dan kode akses khusus, tanpa membuat akun
Tambah pertanyaan pendaftaran, kode promo, dan barang seperti kaos
Tambah banyak peserta sekaligus dari daftar nama
Lihat laporan penjualan dan kehadiran, lalu unduh datanya
Pengembalian uang hanya dicatat; uangnya Anda kirim sendiri di luar aplikasi
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.3.3`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| WhatsApp | Saat Anda menghubungi pemesan: nomor, nama, dan tautan pesanannya. Saat dibagikan: judul dan tautan acara. | Saat tombolnya ditekan |
| Duitku (pembayaran online) | Nama, email, nomor telepon, kode pesanan, dan jumlah yang dibayar pemesan. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat email pemesan dan isi email: rincian pesanan, tautan tiket, dan pembatalan. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk tim. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data acara dan peserta tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show event/v0.3.3:<file>`):

| Service | Evidence |
|---|---|
| WhatsApp | links with the text filled in: `src/features/event/app/orders/OrderSheet.tsx:34`, `app/orders/BulkOrderSheet.tsx:199`, `app/PublishDialog.tsx:47`, `site/OrderPage.tsx:73`; on the front page (`routes/public/index.tsx:23`) a link without text to the organizer's own number. The app sends nothing by itself. |
| Duitku | `src/features/event/duitku.ts:11-12`, `site/PaymentStep.tsx:43` (its payment window is loaded from Duitku); works only after the merchant code and key are filled in (`settings.ts`) |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Which emails: `ORDER_MAIL_LABELS` in `src/features/event/contract.ts:590`, to the buyer only. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:9`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); the event plugin has none, and `notes` is disabled in `src/project/config.ts`. |

Not outside services: the letters come from the app itself since 0.3.2 (`src/ui/style.css:5`, also on the public pages; seen in a browser: the front page, an event, an order, a ticket, the check-in page, and the team's pages ask for nothing outside the app); the QR codes are drawn and read in the browser, and pictures are stored in the owner's own Cloudflare account. The links to a map, a website, Instagram, or an online meeting are the ones the organizer types; they open only when somebody presses them. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `acara-files` (covers, gallery, logos).

## What does not work yet

- A bank transfer is checked by a person. **Saya sudah bayar** is only the buyer's word: there is no place for a picture of the proof. Look at the account before marking an order paid.
- An unpaid order holds its tickets for a time (24 hours by default) and is then cancelled by itself. The buyer can already open and print the ticket, marked **BELUM LUNAS**; the check-in refuses it unless the organizer allows unpaid orders in.
- Online payment through Duitku was tested only with imitated answers, never with Duitku itself (`docs/event/HANDOFF.md`, "Open items"). The page does not promise it. Try it in Duitku's test mode first.
- A refund is only written down. The money goes back outside the app.
- Order emails need the organizer's own email server and were not tried with a real one. Without them the buyer must keep the link of the order, or look it up with the order code and the email or number.
- Whoever has the link of an order sees the names and the tickets. A copied ticket is not stopped by itself: the second scan only answers that this participant already checked in, and the helper decides.
- **Petugas** accounts see every order and participant with email and number. Since 0.3.2 only an admin makes them. An app where **Pendaftaran publik** was once on may still have accounts of strangers: look at the list in **Pengguna**.
- In the login mode "Google-only untuk pengguna" no new Petugas can be added. The way out: set **Mode login** in **Pengaturan** back to "Password dan Google (opsional)", then make the account in **Pengguna**. The guide for Google sign-in, and **Pengguna** in that mode, still tell the admin to turn on **Pendaftaran publik**, which is gone.
- The price on a card of the front page ("Mulai Rp...") leaves out taxes and fees, also for an event that shows its prices with them.
- Scanning needs internet. The camera was not tried on a real iPhone, nor the USB mode with a real scanner.
- No seat numbers and no waiting list. Built for up to a few thousand participants per event.
- An app without a name of its own shows GelarEvent on the front page and in order emails after the upgrade. The owner sets a name in **Pengaturan**, "Nama situs".
- A backup file holds no pictures (covers, gallery, logos). The backup page says so since 0.3.2: keep the original files.

## Tangkapan layar

Taken with an invented community (`event/contoh-isi.mjs`): picture 6 from tag `event/v0.3.2`, the others from `event/v0.3.1`. All eight were taken again from `event/v0.3.2` and compared: only the summary looks different (it counts tickets and products apart), so the others stayed. 0.3.3 changes only the app's name, and no picture shows it: they show the invented community's name, and "Acara" in them is the menu for events. The covers are drawings, and the bank account is made of zeros. In `2-transfer-hp` the address of the order was replaced by one at example.com, because the copy ran on a local address.

| File | Kind | Caption |
|---|---|---|
| `event/1-acara-laptop.webp` | laptop | Halaman acara dengan pilihan tiketnya |
| `event/2-transfer-hp.webp` | hp | Setelah memesan: jumlah transfer, rekening, dan batas waktunya |
| `event/3-tiket-hp.webp` | hp | Tiket peserta dengan kode QR |
| `event/4-pesanan-laptop.webp` | laptop | Semua pesanan, termasuk transfer yang perlu Anda periksa |
| `event/5-checkin-hp.webp` | hp | Di pintu masuk: berapa peserta yang sudah hadir |
| `event/6-ringkasan-laptop.webp` | laptop | Langkah sampai acara siap dibuka, dan mana yang sudah selesai |
| `event/7-tiket-laptop.webp` | laptop | Jenis tiket dan barang yang dijual, dengan jumlah terjual |
| `event/8-depan-laptop.webp` | laptop | Halaman depan dengan semua acara yang akan datang |

# Catatan rilis

## 0.3.3

```text
Aplikasi ini sekarang bernama GelarEvent. Dulu namanya Acara. Tidak ada yang pindah atau hilang: alamat, akun, acara, pesanan, tiket, dan semua tautan tetap sama, dan Anda tidak perlu masuk lagi. Nama dan logo yang sudah Anda pasang sendiri tidak berubah.

Kalau Anda belum memasang nama sendiri, halaman depan dan email pesanan kini memakai nama GelarEvent. Untuk menggantinya, buka Pengaturan dan isi "Nama situs".
```

## 0.3.2

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Penting: orang luar tidak bisa lagi mendaftar sendiri menjadi Petugas. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa melihat semua pesanan dan peserta, termasuk email dan nomornya. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup. Hanya admin yang bisa menambah akun tim.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

Kalau tim Anda memakai mode login "Google-only untuk pengguna": Petugas baru tidak bisa lagi ditambahkan di mode itu, jadi buka Pengaturan, ubah "Mode login" ke "Password dan Google (opsional)", lalu buat akunnya di menu Pengguna.

- Harga "Mulai Rp..." di halaman depan kini hanya dihitung dari tiket yang masih bisa dibeli, bukan dari barang seperti kaos.
- Halaman backup kini menjelaskan bahwa gambar tidak ikut di dalam file.
```

## 0.3.1

```text
- Halaman acara dan sisa tiket tetap ringan walau banyak yang membukanya.
```

## 0.3.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Kirim email pesanan ke pemesan lewat server email Anda sendiri. Isi emailnya bisa diubah.
- Tambah banyak peserta sekaligus dari daftar nama.
- Menu dikelompokkan supaya lebih mudah dicari.
```

## 0.2.0

```text
- Atur tampilan tiket untuk tiap acara: logo, warna, tanggal, dan catatan.
- Admin bisa mengisi nama tampilan untuk akun tim.
- Tampilan di HP lebih nyaman disentuh.
```

## 0.1.1

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Pasang logo dan ikon Anda sendiri.
- Aplikasi bisa dipasang di layar utama HP lewat menu "Pasang aplikasi".
- Admin yang lupa kata sandi bisa dipulihkan dengan kode sekali pakai.
- Akun tim tidak lagi terkunci karena orang lain salah memasukkan kata sandi.
- Tim bisa masuk dengan akun Google, kalau Anda menyalakannya.
- Asisten AI bisa disambungkan ke akun Anda. Awalnya mati, dan data acara tidak ikut.
```

## 0.1.0

```text
Versi pertama.

- Halaman acara dengan tiket gratis, berbayar, atau donasi.
- Jadwal sekali atau berulang.
- Pemesanan tanpa akun, dengan transfer bank yang Anda periksa sendiri.
- Tiket dengan kode QR, dan pemeriksaan tiket di pintu masuk.
- Pertanyaan pendaftaran, kode promo, pajak, dan biaya.
- Laporan penjualan dan kehadiran dengan unduhan data.
```
