# PosJaga: draft for its page

Checked against tag `posjaga/v0.2.1` (`422d02a524`) on 2026-12-26. The tags carry no release notes; the ones here are from the tags `posjaga/v0.1.0` to `v0.2.1` and the commits between them. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Satpam mencatat laporan jaga, tamu, dan kejadian lewat HP, juga tanpa internet.
```

Evidence: `docs/posjaga/SPEC.md`, section 6 (offline); `src/features/posjaga/client.ts`; tried in a browser, see "Who sees what".

## Kalimat pembuka

```text
Pengganti buku jaga di pos satpam. Petugas mencatat dari HP saat berjaga, dan Anda membaca laporannya dari mana saja.
```

## Untuk siapa

```text
Pondok pesantren dan sekolah berasrama yang punya pos satpam
Pengurus yang ingin tahu siapa tamu yang masih di dalam
Tempat yang sinyalnya sering hilang
Kantor atau perumahan bisa memakainya, tetapi istilahnya tetap istilah pondok
```

## Yang bisa dilakukan

```text
Mulai dan tutup shift dari HP; laporan langsung sampai ke admin saat ada internet
Cek kondisi gerbang, pagar, lampu, dan pos dengan sekali sentuh
Catat patroli beserta temuannya
Catat tamu masuk, keluar, dan yang menginap, dengan foto
Catat kejadian dengan foto, rekaman suara, dan lokasi
Tetap mencatat tanpa sinyal; catatan terkirim saat aplikasi dibuka dan ada sinyal
Pantau siapa yang berjaga dan kejadian yang belum selesai
Cetak laporan tiap shift, dan atur jadwal satu sampai empat shift
Petugas masuk dengan PIN 6 angka; akunnya hanya dibuat admin
Semua petugas melihat tamu yang masih di dalam dan kejadian yang belum selesai, dengan fotonya
Belum ada pemberitahuan ke HP: admin perlu membuka aplikasi untuk tahu ada kejadian
Istilah "Wali santri" dan "Lingkungan pondok" belum bisa diganti
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.2.1`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat Anda, untuk mengambil bentuk huruf. | Selalu |
| Google Maps | Titik lokasi shift atau kejadian yang ingin Anda lihat di peta. | Saat tombolnya ditekan |
| Pembuat browser di HP (misalnya Google atau Apple) | Suara petugas saat menekan "Ucapkan", untuk diubah menjadi tulisan. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show posjaga/v0.2.1:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`. Seen in a browser on the sign-in page and on every page after it: nothing else outside is asked for. |
| Google Maps | `src/features/posjaga/app/format.ts:39`: a link, opened only by a click |
| Speech to text | `src/features/posjaga/app/device.ts:41`: the browser's own speech recognition. Where the voice goes is up to the browser; Chrome sends it to Google. The button is hidden where the browser has none, and without a connection. Not tried with a real voice. |
| Google sign-in | off by default in `src/features/auth/settings.ts` |
| Email server | `src/features/mail/smtp.ts`; off by default in `src/features/mail/settings.ts`. Nothing in this version sends mail except the admin's test. |

Not outside services: photos and recordings are in the owner's own Cloudflare storage. The recording of an incident is not sent to anybody for transcription. AI connections are disabled (`src/project/config.ts`). Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Who sees what** (`src/features/posjaga/server-files.ts`, `server.ts`):

- An officer reads their own finished reports, not those of others.
- Every officer sees the guests who are still inside and the incidents that are not finished, whoever wrote them, with photos and recordings. When a guest has left or an incident is finished, its files stay open to the admins, to whoever uploaded them, and to the officer who recorded it.
- An admin sees all reports, guests, incidents, photos, recordings, and the location of an officer at the start and the end of a shift and at an incident. There is no tracking in between, and an officer may refuse the location (`docs/posjaga/SPEC.md`, section 3).
- Nobody can sign up alone: the setting is hidden (`src/project/settings.overrides.ts`).

Checked in the copy: another officer gets 404 for a colleague's report and 403 for every admin page's data; without signing in everything answers 401; a signup by a stranger is refused.

Checked in a production build, with a browser set offline: the app opened again after a reload, a patrol and a guest were kept with "2 catatan belum terkirim", and both arrived by themselves when the connection came back.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `posjaga-files` (photos and recordings).

## What does not work yet

- The words are those of an Islamic boarding school ("Wali santri", "Lingkungan pondok", "Keliling pondok") and cannot be changed; neither can the list of things to check. Told on the page.
- No notification to the admin about an incident: the front page refreshes every 20 seconds while it is open, nothing else. It is not an alarm or an emergency button. Told on the page.
- Without internet: the officer must have signed in on that phone before, with a connection. Notes stay on that phone until they are sent, so a lost or wiped phone loses what was not sent yet. They are sent only while the app is open. The admin's pages always need internet.
- The times in a report come from the officer's phone, and patrols are typed in by hand: no scan of a point on the route proves that a round was made.
- Not tried on real phones by its makers, only in a browser on a computer with made-up sound (`docs/posjaga/HANDOFF.md`, "Not checked: real phones").
- No download as a spreadsheet; a report can be printed, one at a time.
- Photos of guests are kept until an admin deletes the report. Guests should be told that they are recorded; the app does not do that.
- An incident cannot be corrected after it is sent; add another note instead.
- Somebody who knows an officer's user name can lock it for 15 minutes with ten wrong PINs (`docs/posjaga/SPEC.md`, section 11).
- A backup file holds no photos and recordings; the backup page says so.

## Tangkapan layar

Taken from the tag with invented guards and guests (`posjaga/contoh-isi.mjs`). The photo is a drawing, the recording a tone, and the location a point in the sea. `2-tanpa-sinyal-hp` is from a production build with the connection really cut, because only that build opens offline.

| File | Kind | Caption |
|---|---|---|
| `posjaga/1-shift-hp.webp` | hp | Layar petugas selama berjaga: semua catatan dari satu tempat |
| `posjaga/2-tanpa-sinyal-hp.webp` | hp | Tanpa sinyal, catatan tersimpan di HP dan menunggu dikirim |
| `posjaga/3-tamu-hp.webp` | hp | Tamu yang masih di dalam, juga yang menginap |
| `posjaga/4-kejadian-hp.webp` | hp | Catat kejadian dengan tulisan, suara, dan foto |
| `posjaga/5-pantauan-laptop.webp` | laptop | Admin melihat siapa yang berjaga dan apa yang belum selesai |
| `posjaga/6-laporan-laptop.webp` | laptop | Laporan satu shift, siap dicetak |
| `posjaga/7-kejadian-laptop.webp` | laptop | Rincian kejadian: rekaman, foto, dan perkembangannya |
| `posjaga/8-jadwal-laptop.webp` | laptop | Bagi hari menjadi satu sampai empat shift |

# Catatan rilis

## 0.2.1

```text
Aplikasi lebih hemat jatah gratis Cloudflare. Cara memakainya tidak berubah.
```

## 0.2.0

```text
- Petugas bisa mencatat beberapa kegiatan patroli sekaligus.
- Jadwal terbagi otomatis: pilih jumlah shift dan jam mulainya, lalu jamnya terisi dan selalu menyambung 24 jam.
- Menu admin dikelompokkan: Pantauan, Petugas, dan Sistem.
```

## 0.1.0

```text
Versi pertama.

- Petugas masuk dengan PIN, lalu memulai dan menutup shift dari HP.
- Cek kondisi pos, patroli, tamu masuk dan keluar, tamu menginap, dan kejadian.
- Foto, rekaman suara, dan lokasi.
- Tetap bisa mencatat tanpa sinyal; catatan terkirim saat tersambung lagi.
- Admin membaca, menyaring, dan mencetak laporan, serta mengatur jadwal dan akun.
```
