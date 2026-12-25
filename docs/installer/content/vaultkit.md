# VaultKit: draft for its page

Checked against tag `vaultkit/v0.6.0` (`d5ddc2d99e`) on 2026-12-26. The release notes are from the tags `vaultkit/v0.1.0` to `v0.6.0`, their plan and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Brankas kata sandi, kartu, dan catatan rahasia di akun Cloudflare Anda.
```

## Kalimat pembuka

```text
Simpan kata sandi, kartu, dan catatan rahasia di satu brankas. Isinya dikunci di perangkat Anda dan hanya terbuka dengan kata sandi utama Anda.
```

## Untuk siapa

```text
Keluarga atau pemilik toko yang kata sandinya masih tersebar di buku, chat, dan browser
Tim kecil yang percaya pada pengelola akun Cloudflare-nya; setiap orang punya brankas sendiri
Anda yang siap menjaga kata sandi utama (master password): kalau lupa, isinya tidak bisa dibuka lagi
Anda yang belum perlu lampiran berkas, Send, atau masuk dua langkah, karena belum tersedia
```

## Yang bisa dilakukan

```text
Buka brankas di browser HP atau laptop, tanpa memasang aplikasi lain
Simpan kata sandi, kartu, data diri, dan catatan rahasia
Lihat kode masuk sekali pakai di bawah kata sandinya, lalu salin
Buat kata sandi acak, panjangnya bisa Anda atur
Cari dengan cepat, susun dalam folder, dan tandai yang sering dipakai
Pindahkan isi dari Bitwarden, atau dari berkas kata sandi browser seperti Chrome
Unduh salinan isi brankas, dan lindungi berkasnya dengan kata sandi
Brankas terkunci sendiri setelah 5 menit tidak dipakai; lamanya bisa diubah
Yang terhapus masih bisa dipulihkan dari Sampah selama 30 hari
Cetak lembar darurat untuk menulis kata sandi utama dan menyimpannya di tempat aman
Bisa disambungkan ke aplikasi Bitwarden; yang sudah dicoba: Firefox, Android, dan bw CLI
VaultKit bukan buatan Bitwarden dan tidak terkait dengan perusahaannya
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.6.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. Isi brankas tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. Isi brankas tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show vaultkit/v0.6.0:<file>`):

| Service | Evidence |
|---|---|
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test (`src/features/mail/server.ts:216`). |

Not outside services:

- The font is part of the app (`src/ui/style.css:10,17`), unlike Bimbel 0.5.0.
- Items show a built-in icon per kind (`ICONS` in `src/features/vaultkit/app/VaultContent.tsx`), never the site's own. Bitwarden apps are told to ask this server for icons (`src/features/vaultkit/http.ts:141`), which has none.
- The pages of the built app may only make requests to their own address (`connect-src`, `img-src`, and `font-src` in `src/project/filters.ts:10-13`).
- AI assistants are left out: `mcp` is disabled in `src/project/config.ts`. No push service (`http.ts:142`). `wrangler.jsonc` binds only the app's own database.

Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src` and `public`. A browser that turned the vault on, imported, and opened the pages of the pictures made no request to another address (dev server, 2026-12-26). What an official Bitwarden app contacts by itself is not in this code and was not checked.

Where the other claims are:

| Claim | Evidence |
|---|---|
| A forgotten master password cannot be recovered | `src/features/vaultkit/app/VaultPage.tsx:120,134`, `src/features/vaultkit/app/Unlock.tsx:58`, SPEC "People and accounts" |
| Locked on the device | SPEC "Unlock and lock"; `src/features/vaultkit/app/crypto.ts`. Limit: whoever controls the Cloudflare account can change the page that asks for the master password (SPEC "Limit of a web vault"), hence the line about trust for teams |
| Locks after 5 minutes; 1 to 60 can be chosen | `src/features/vaultkit/app/session.ts:23,24` |
| Trash of 30 days | `src/features/vaultkit/app/VaultContent.tsx:151` |
| Bitwarden apps that were tried | SPEC "Compatibility": Firefox extension and Android on the 0.1.0 and 0.2.x deploys, `bw` CLI also on 0.6.0. iPhone, desktop, and Chrome extension: not tried |

## Tangkapan layar

Taken from the tag in a throwaway copy, filled with `vaultkit/contoh-isi.json` through the app's own import page.

| File | Kind | Caption |
|---|---|---|
| `vaultkit/1-daftar-laptop.webp` | laptop | Isi brankas: kata sandi, kartu, data diri, dan catatan |
| `vaultkit/2-kode-hp.webp` | hp | Kata sandi tetap tertutup, kode masuk sekali pakai di bawahnya |
| `vaultkit/3-pembuat-hp.webp` | hp | Membuat kata sandi acak untuk akun baru |
| `vaultkit/4-impor-laptop.webp` | laptop | Ringkasan sebelum isi dari aplikasi lain dimasukkan |
| `vaultkit/5-folder-hp.webp` | hp | Folder khusus untuk urusan toko |
| `vaultkit/6-kartu-laptop.webp` | laptop | Nomor kartu dan kode keamanan tertutup sampai Anda membukanya |
| `vaultkit/7-terkunci-hp.webp` | hp | Brankas terkunci, dibuka dengan kata sandi utama |

# Catatan rilis

## 0.6.0

```text
Sebelum memperbarui, buka Sampah dan pulihkan yang masih Anda perlukan. Setelah diperbarui, isi Sampah yang lebih dari 30 hari dihapus selamanya.

- Pindahkan kata sandi dari Chrome atau Bitwarden ke brankas Anda.
- Unduh salinan isi brankas. Pilih yang dilindungi kata sandi kalau salinannya akan disimpan lama.
- Kata sandi utama bisa diganti dari halaman web.
- Satu brankas menampung paling banyak 10.000 catatan.
- Kalau halaman brankas masih terbuka saat memperbarui, muat ulang lalu buka brankasnya lagi.
- Belum tersedia: lampiran berkas, Send, dan masuk dua langkah.
```

## 0.5.0

```text
- Buka dan kelola brankas langsung di browser, tanpa memasang aplikasi lain.
- Cari catatan, susun dalam folder, dan tandai yang sering dipakai.
- Buat kata sandi acak yang kuat dan lihat kode masuk sekali pakai.
- Brankas terkunci sendiri setelah tidak dipakai.
- Percobaan masuk dibatasi, supaya kata sandi lebih sulit ditebak.
- Perubahan lama tidak bisa lagi menimpa yang lebih baru dari perangkat lain.
```

## 0.4.0

```text
- Nyalakan brankas Anda sendiri dari halaman Brankas.
- Masuk ke aplikasi Bitwarden dengan alamat email Anda.
- Cetak lembar darurat untuk disimpan di tempat aman.
- Ada petunjuk menyambungkan setiap aplikasi Bitwarden.
- Akun yang dinonaktifkan langsung kehilangan akses. Menghapus akun juga menghapus brankasnya.
```

## 0.3.0

```text
- Persiapan supaya ekstensi Bitwarden di Chrome bisa tersambung.
```

## 0.2.1

```text
- Menambah catatan dari aplikasi Android sekarang berhasil.
- Kalau ada isian yang ditolak, pesannya menyebut isian yang mana.
```

## 0.2.0

```text
- Ekstensi Firefox dan aplikasi Android bisa masuk dan menyamakan isi brankas.
- Alamat server cukup alamat aplikasi Anda, tanpa tambahan apa pun.
```

## 0.1.0

```text
Versi percobaan pertama, hanya untuk alat baris perintah Bitwarden.

- Masuk, menyamakan isi brankas, serta menambah dan mengubah catatan.
```

## Not proved

- 0.3.0: the Chrome extension was prepared for, not tried on a deployed installation in that version.
- 0.6.0: changing the master password from an official Bitwarden app is not proved, so the note names only the web page.
- A real export file from Chrome: the import was tried with a file that has Chrome's columns (VaultKit's handoff).
