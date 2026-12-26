# Donasi: draft for its page

Checked against tag `donations/v0.2.2` (`ecc45a0fd5`) on 2026-12-26. The release notes are from the tags `donations/v0.1.0` to `v0.2.2`, their plan and handoff. How to enter it: `README.md`.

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

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.2.2`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat tim Anda, untuk mengambil bentuk huruf. Halaman donatur tidak memakainya. | Selalu |
| esm.sh | Alamat internet (IP) orang yang membuka kuitansi atau mengunduh laporan Excel. Data donasi tidak ikut. | Selalu |
| WhatsApp | Saat tim menghubungi donatur: nomor, nama, dan rincian donasinya. Saat halaman dibagikan: judul dan alamatnya. | Saat tombolnya ditekan |
| Facebook dan Telegram | Judul dan alamat halaman kampanye yang dibagikan. | Saat tombolnya ditekan |
| YouTube atau Vimeo | Alamat internet (IP) pengunjung, kalau Anda memasang video di cerita kampanye. | Hanya kalau Anda nyalakan |
| Cloudflare Turnstile | Alamat internet (IP) donatur dan tanda dari browsernya, untuk menolak robot. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Data donasi tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show donations/v0.2.2:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, on the team's app only. Seen in a browser: the list, a campaign, the donation form, and a donor's own page ask for nothing outside the app. |
| esm.sh | a library that draws the QR code of a receipt, `src/features/donations/public/kuitansi.ts:9` (seen in a browser on `/kuitansi/...`), and the one that writes the Excel file, `src/features/donations/xlsx.ts:38`. Both work inside the browser. |
| WhatsApp | links with the text filled in: `src/features/donations/app/Donasi.tsx:58`, `public/CampaignDetail.tsx:31`, `public/invoice.ts:45`, `public/WhatsApp.tsx:19`. The app sends nothing by itself. |
| Facebook, Telegram | share links, `src/features/donations/public/CampaignDetail.tsx:32-33` |
| YouTube, Vimeo | a video that the team puts in a story: `src/features/donations/sanitize.ts:71,73` |
| Turnstile | `src/features/donations/security.ts:72`, `public/turnstile-widget.ts:8`; off until both keys are filled in (`src/features/donations/settings.ts`) |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:29,38,46`; off by default in `src/features/auth/settings.ts:22`. The profile picture is loaded from Google in `src/ui/Shell.tsx:105`. |
| AI assistants | off by default in `src/features/mcp/settings.ts:8`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |
| Email server | `src/features/mail/smtp.ts:140`; off by default in `src/features/mail/settings.ts:11`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:215`). |

Not outside services: the price of gold for the zakat calculator is typed by the admin, and pictures and proofs are stored in the owner's own Cloudflare account. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds two R2 buckets, `donasi-public-files` (covers) and `donasi-private-files` (proofs of transfer).

## What does not work yet

- No automatic payment: Duitku and QRIS are planned, not built (`docs/donations/SPEC.md`, "Scope"). A donation is paid only after somebody of the team marks it so.
- Every member of the team (CS) sees every donation with the donor's name and number, and may mark it paid. Only an admin can undo that.
- **Pendaftaran publik** must stay off (it is off by default): an account that signs up by itself becomes CS and sees the donors. Say so to whoever installs it.
- The donor's page says to ask CS for a new link when it is lost, but the team has no button that makes one.
- The amount shown on a campaign includes the unique codes; the report counts them apart, so the two can differ by a few rupiah.
- On a laptop, the **Bagikan** menu of a campaign gives WhatsApp, Facebook, and Telegram an address without the site's name (`/k/...`), so the shared message has no working link. **Salin tautan** in the same menu works, and so does the share sheet of a phone.
- The price of gold and the nisab do not update by themselves. The calculator helps to count; it is not a fatwa.
- No accounts for donors, no recurring donation, no automatic messages, no fundraisers or commissions.
- A backup file holds no covers and no proofs of transfer; the app does not say so.

## Tangkapan layar

Taken from the tag with invented data (`donations/contoh-isi.mjs`). The covers are drawings, and the bank account is made of zeros.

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
