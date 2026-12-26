# Silsilah: draft for its page

Checked against tag `silsilah/v0.2.1` (`f4683ea821`) on 2026-12-26. The release notes are from the tags `silsilah/v0.1.0` to `v0.2.1`, their spec and handoff. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Susun pohon keluarga bersama, lengkap dengan foto dan sebutan kekerabatan.
```

Evidence: `docs/silsilah/SPEC.md` (one shared tree, photos), `src/features/silsilah/shared/`.

## Kalimat pembuka

```text
Catat siapa orang tua, anak, pasangan, dan saudara di keluarga besar Anda, lengkap dengan fotonya. Kerabat bisa ikut melihat atau mengisi.
```

## Untuk siapa

```text
Keluarga besar yang ingin silsilahnya tidak hilang bersama generasi tua
Panitia arisan atau pertemuan keluarga yang sering ditanya "ini siapanya siapa?"
Keluarga yang ingin mengisi bersama dari HP masing-masing
Satu pemasangan untuk satu keluarga besar
```

## Yang bisa dilakukan

```text
Lihat pohon keluarga, lalu ketuk seseorang untuk melihat orang tua, pasangan, dan anaknya
Tambahkan kerabat langsung dari orang yang dipilih: ayah, ibu, istri, suami, anak, atau saudara
Lihat sebutannya dari sudut pandang Anda, misalnya paman, bibi, atau sepupu
Pilih sebutan Indonesia, Jawa, Cirebon, Sunda, atau Batak
Simpan foto, tanggal lahir dan wafat, alamat, dan cerita tentang setiap orang
Buatkan akun untuk kerabat, lalu tentukan siapa yang boleh ikut mengisi
Lihat siapa mengubah apa, dan batalkan perubahan terakhir Anda
Temukan orang yang tercatat dua kali, lalu gabungkan
Bagikan tautan sementara; nama orang yang masih hidup disembunyikan
Simpan pohonnya sebagai gambar, atau pindahkan data dari dan ke aplikasi silsilah lain
Buka silsilah yang terakhir dilihat saat tidak ada internet; mengubahnya tetap perlu internet
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.2.1`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. Isi silsilah tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show silsilah/v0.2.1:<file>`):

| Service | Evidence |
|---|---|
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30,39,47`; off by default in `src/features/auth/settings.ts:23`. The profile picture is loaded from Google in `src/ui/Shell.tsx:109` and `src/features/auth/Profile.tsx:80`. |
| Email server | `src/features/mail/smtp.ts:141`; off by default in `src/features/mail/settings.ts:12`. Nothing in this version sends mail except the admin's test. |

Not outside services: the letters come from the app itself (`src/ui/style.css:6`), the live updates use the app's own address (`src/features/silsilah/routes/api/silsilah/live.ts`), and files are read and written in the browser. `https://heritg.us/...` in `src/features/silsilah/app/transfer/portability.ts:618` is a name inside a GEDCOM file, never opened. `mcp` is disabled in `src/project/config.ts`. Searched with `grep -rnE "https?://|fetch\(|connect\("` over `src`.

**Payment method at Cloudflare:** not needed. `wrangler.jsonc` binds only the app's own database: no R2, no AI. Since 0.2.0 the photos are in the database; 0.1.x needed R2.

## What does not work yet

- An import holds at most 3,000 people and 6,000 relationships, and cannot be undone. Neither can a merge of two people.
- Never tried on a real phone or on a real Cloudflare account; thousands of photos may be too much for a phone with little memory (`docs/silsilah/HANDOFF.md`).
- Whoever has a shared link sees the shape of the family and the names of the dead. An admin may choose to show the living too.

## Tangkapan layar

Taken from the tag with an invented family (`silsilah/contoh-isi.mjs`). The portraits are drawings, no real person.

| File | Kind | Caption |
|---|---|---|
| `silsilah/1-pohon-laptop.webp` | laptop | Pohon keluarga tiga generasi |
| `silsilah/2-kerabat-hp.webp` | hp | Ketuk seseorang untuk melihat sebutannya dan menambah kerabat |
| `silsilah/3-profil-laptop.webp` | laptop | Profil satu orang: data diri, hubungan, dan ceritanya |
| `silsilah/4-anggota-laptop.webp` | laptop | Tentukan siapa yang boleh ikut mengisi |
| `silsilah/5-orang-laptop.webp` | laptop | Daftar semua orang, dengan pencarian nama |
| `silsilah/6-riwayat-hp.webp` | hp | Riwayat: siapa mengubah apa, dan tombol untuk membatalkannya |
| `silsilah/7-tautan-hp.webp` | hp | Tautan yang dibagikan: nama orang yang masih hidup tidak terlihat |

# Catatan rilis

## 0.2.1

```text
- Pohon keluarga sekarang memenuhi layar, di laptop maupun HP.
- Tombol untuk memilih tampilan pohon tidak lagi keluar dari kotaknya di HP.
- Halaman dari tautan yang dibagikan tampil lebih rapi. Isinya tidak berubah.
- Di HP, menu Lainnya langsung tertutup setelah Anda memilih halaman.
```

## 0.2.0

```text
Kalau Anda memakai versi 0.1, foto orang perlu diunggah lagi setelah memperbarui.

- Memasang aplikasi ini tidak lagi meminta metode pembayaran di Cloudflare. Foto sekarang disimpan bersama data lainnya dan ikut di backup.
- Tautan yang dibagikan menyembunyikan nama orang yang masih hidup, termasuk tautan lama. Anda bisa memilih untuk menampilkannya.
- Lebih mudah dipakai pertama kali dari HP.
- Memindahkan data dibatasi 3.000 orang, dan aplikasi memberi tahu sebelum Anda memilih berkas.
- Pohon besar dengan banyak foto sekarang bisa disimpan dan dimasukkan lagi seluruhnya.
- Perbaikan untuk beberapa masalah yang bisa menghilangkan data.
- Bentuk huruf tidak lagi diambil dari Google.
```

## 0.1.1

```text
- Pasang logo dan ikon keluarga Anda sendiri, dan pasang aplikasinya di layar utama HP.
- Unduh satu backup lengkap, dilindungi kode yang Anda tentukan sendiri.
- Admin yang lupa kata sandi bisa masuk lagi dengan kode sekali pakai.
```

## 0.1.0

```text
Versi pertama.

- Pohon keluarga dengan foto dan sebutan kekerabatan dari beberapa daerah.
- Beberapa kerabat bisa mengisi bersama, dan perubahannya langsung terlihat.
- Riwayat perubahan, pembatalan, dan pencarian orang yang tercatat dua kali.
- Tautan untuk melihat tanpa akun, yang berakhir sendiri.
- Pindahkan data dari dan ke aplikasi silsilah lain (.heritg dan GEDCOM), atau simpan sebagai gambar.
- Silsilah terakhir tetap bisa dibaca tanpa internet.
```
