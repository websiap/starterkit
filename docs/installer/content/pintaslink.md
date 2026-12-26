# PintasLink: draft for its page

Checked against tag `pintaslink/v0.1.2` (`a98d642869`) on 2026-12-26. The release notes are from the tags `pintaslink/v0.1.0` to `v0.1.2` and the commits between them. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Buat link pendek dan kode QR, lalu lihat berapa kali dibuka.
```

Evidence: `src/features/pintaslink/client.ts` (Link, QR Code, Analytics).

## Kalimat pembuka

```text
Ubah alamat yang panjang menjadi link pendek di domain Anda sendiri. Tujuannya bisa diganti kapan saja, juga setelah QR-nya dicetak.
```

## Untuk siapa

```text
Pemilik usaha yang membagikan katalog, menu, atau lokasi
Guru dan panitia yang sering membagikan formulir
Siapa saja yang mencetak kode QR dan ingin bisa mengganti isinya
Satu orang atau tim kecil yang saling percaya; semua akun melihat link yang sama
```

## Yang bisa dilakukan

```text
Tempel alamat yang panjang, lalu dapatkan link pendeknya
Pilih kode sendiri, misalnya alamat-anda/menu, atau biarkan dibuat otomatis
Ganti tujuan link tanpa mengubah link dan QR yang sudah dibagikan
Unduh kode QR untuk dicetak, dan ubah warnanya
Lihat jumlah klik dan jumlah pindaian QR secara terpisah, per hari
Lihat asal kunjungan, perangkat, negara, dan perkiraan kota
Kelompokkan link dengan tag, lalu cari dan saring
Matikan link yang sudah tidak dipakai; pembukanya melihat pemberitahuan
Kode tidak bisa diubah setelah dibuat, jadi periksa sebelum mencetak
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.1.2`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat Anda, untuk mengambil bentuk huruf. Orang yang membuka link pendek tidak ikut. | Selalu |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Daftar link, tujuannya, dan statistiknya, serta nama dan email akun. Asisten juga bisa membuat dan mengubah link. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show pintaslink/v0.1.2:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, on the app's own pages. Seen in a browser: the app asks for nothing else outside, and the page of a link that is off uses no font from outside. |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts`; off by default in `src/features/auth/settings.ts:22` |
| AI assistants | `src/features/pintaslink/tools.ts` (list, create, update, statistics); off by default in `src/features/mcp/settings.ts` |
| Email server | `src/features/mail/smtp.ts`; off by default in `src/features/mail/settings.ts`. Nothing in this version sends mail except the admin's test. |

Not outside services: a link opens its destination directly (`src/features/pintaslink/routes/public/[code].tsx`), the QR code is drawn in the browser (`qr.ts`), and the country and city come from the owner's own Cloudflare, with the request. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**What is kept of a visitor:** time, country, city, device, browser, and the site they came from; not the IP address (`src/features/pintaslink/visit.ts`). A code that changes every day tells visitors apart. Single visits are dropped after about a week, the daily sums stay (`visits.ts`). Visitors are not told.

**Payment method at Cloudflare:** not needed. `wrangler.jsonc` binds only the database.

## What does not work yet

- Use the final domain before printing a QR code: the address is inside the picture. A code printed with an old domain works only as long as that domain does.
- Every account sees, changes, and deletes every link; there are no roles for links. **Pendaftaran publik** must stay off (it is off by default).
- A deleted link cannot be brought back, its statistics are gone, and its code can never be used again. Turning a link off keeps everything.
- The numbers are close, not exact: previews in chat apps and robots are left out by their name, and the city is a guess from the visitor's network. City and country were never checked on a deployed app (`docs/pintaslink/HANDOFF.md`).
- "Pengunjung harian" counts a person again on another day.
- A QR code has colors but no logo. No password or end date for a link, and no choice of destination by device.

## Tangkapan layar

Taken from the tag with invented links and visits (`pintaslink/contoh-isi.mjs`). Every address and QR code leads to example.com.

| File | Kind | Caption |
|---|---|---|
| `pintaslink/1-beranda-laptop.webp` | laptop | Tempel alamat yang panjang, dan lihat kunjungan 30 hari terakhir |
| `pintaslink/2-daftar-laptop.webp` | laptop | Semua link dengan tujuan, tag, dan jumlah kunjungannya |
| `pintaslink/3-buat-laptop.webp` | laptop | Buat link dengan kode dan judul pilihan Anda |
| `pintaslink/4-qr-laptop.webp` | laptop | Atur warna kode QR, lalu unduh untuk dicetak |
| `pintaslink/5-kunjungan-laptop.webp` | laptop | Klik dan pindaian QR per hari |
| `pintaslink/6-asal-laptop.webp` | laptop | Browser, negara, dan perkiraan kota pengunjung |
| `pintaslink/7-link-hp.webp` | hp | Rincian satu link di HP |
| `pintaslink/8-qr-hp.webp` | hp | Kode QR semua link di HP |

# Catatan rilis

## 0.1.2

```text
- Link pendek tetap ringan walau banyak yang membukanya.
- Admin bisa mengisi nama tampilan untuk akun.
```

## 0.1.1

```text
- Aplikasi bisa dipasang lewat halaman ini. Isinya sama dengan versi 0.1.0.
```

## 0.1.0

```text
Versi pertama.

- Link pendek dengan kode otomatis atau pilihan sendiri.
- Tujuan link bisa diganti kapan saja.
- Kode QR untuk setiap link, dengan warna pilihan Anda.
- Jumlah klik dan pindaian QR per hari, dengan asal, perangkat, dan perkiraan lokasi.
- Tag, pencarian, dan link yang bisa dimatikan.
- Asisten AI bisa disambungkan untuk membuat link dan membaca statistik. Awalnya mati.
```
