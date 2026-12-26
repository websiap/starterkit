# Ruang Tim: draft for its page

Checked against tag `ruangtim/v0.6.6` (`ef73de9f00`) on 2026-12-26. The tags carry no release notes; the ones here are from the tags `ruangtim/v0.1.0` to `v0.6.6` and the commits between them. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Kantor online tim Anda: tugas, obrolan, pengumuman, dan jadwal di satu tempat.
```

Evidence: `src/features/ruangtim/client.ts` (Tugas Saya, Pesan, Jadwal Saya), `app/Room.tsx`.

## Kalimat pembuka

```text
Siapa mengerjakan apa, kapan selesai, dan apa kabarnya, semua terlihat di satu tempat.
```

## Untuk siapa

```text
Usaha kecil dan menengah yang timnya bekerja di beberapa tempat
Studio, kontraktor, dan agensi yang mengerjakan banyak proyek klien
Yayasan dan komunitas yang membagi tugas ke pengurusnya
Pemimpin tim yang ingin tahu pekerjaan mana yang terlambat
```

## Yang bisa dilakukan

```text
Buat ruang untuk tiap tim dan proyek; isinya hanya terlihat anggotanya dan administrator
Catat tugas dengan penanggung jawab, tenggat, ceklis, dan berkas
Geser tugas di papan dari antrean sampai selesai
Mengobrol di ruang atau berdua, dengan berkas dan suara; administrator bisa menjangkau semua obrolan
Kirim pengumuman, lalu tahu siapa yang sudah membacanya
Atur jadwal dan rapat, juga yang berulang
Ajukan pertanyaan rutin, misalnya "Ada kendala hari ini?"
Simpan dokumen dan berkas tiap ruang, sampai 25 MB per berkas
Lihat tugas yang selesai dan terlambat per orang
Undang orang dengan tautan; orang luar tidak bisa mendaftar sendiri
Baca papan dan obrolan terakhir tanpa internet; menulis tetap perlu internet
Belum ada notifikasi di HP: pesan dan tugas baru hanya terlihat saat aplikasi dibuka
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.6.6`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat Anda, untuk mengambil bentuk huruf. | Selalu |
| WhatsApp | Pesan undangan dan tautannya. Anda sendiri yang memilih penerima dan mengirimnya. | Saat tombolnya ditekan |
| Aplikasi kalender pilihan Anda | Judul, waktu, tempat, dan catatan acara yang Anda ikuti, lewat tautan rahasia yang Anda pasang di sana. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Nama, alamat email, dan tautan undangan orang yang Anda undang. | Hanya kalau Anda nyalakan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Tugas dan obrolan tidak ikut. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show ruangtim/v0.6.6:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`. Seen in a browser on the sign-in page and on every page after it: nothing else outside is asked for. |
| WhatsApp | `src/features/ruangtim/app/InviteDialog.tsx:45`: a `wa.me` link with the text filled in |
| Calendar app | `src/features/ruangtim/routes/public/cal/[token].tsx`, `routes/api/ruangtim/calendar-feed.ts`: each person makes their own address, and whoever has it can read those events until it is replaced |
| Email server | `src/features/ruangtim/invitations.ts:82` and `src/features/mail/smtp.ts`; off by default in `src/features/mail/settings.ts`. Invitations are the only mail besides the admin's test. |
| Google sign-in | off by default in `src/features/auth/settings.ts` |
| AI assistants | off by default in `src/features/mcp/settings.ts`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |

Not outside services: files are in the owner's own Cloudflare storage, and live updates go to the app's own address. A link that somebody writes in a task or an event (a video meeting, say) is opened only when a person clicks it. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Who sees what** (`src/features/ruangtim/access.ts`, `scope.ts`, `targets.ts`):

- A room is visible to its members, and to the Super User and every Administrator, also when they are not in it. An item marked secret is visible to the people on it (for an event also its maker), and to those same two roles.
- A direct chat is visible to its two people only; an administrator has no page with it. But an administrator can set a temporary password for anyone except the Super User and so sign in as that person, and a backup file holds every chat. Do not promise that direct chats are out of an administrator's reach.
- A Manager sees the performance report and the activity of the rooms they are in.
- Nobody can sign up alone: the setting is hidden (`src/project/settings.overrides.ts`).

Checked in the copy with seven accounts: a room of others answers 404, direct chats of others were readable by nobody (Super User and Administrator included), member management, settings, and backup answer 403 below Administrator, a file or list without signing in 401, and a signup by a stranger is refused.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `ruangtim-files` (files, pictures, voice notes, and the logo).

## What does not work yet

- No notification on the phone or by email while the app is closed: new messages, tasks, and reminders show inside the app only. This matters for a team that expects it to replace a chat app.
- No voice or video calls. A meeting takes a link of another service.
- Without internet the app only reads: the last 3 boards and 10 chats that were opened. Nothing written then is kept for sending. Those copies stay on the device until the person signs out; an administrator can switch this off.
- It can be put on the home screen, but there is no app in the Play Store or App Store.
- Clients cannot look in without an account: there is no public link to a room.
- The rating in the performance report comes only from finished and late tasks. It says nothing about how hard or how good the work was.
- A forgotten password is reset by an administrator; there is no reset by email.
- A backup file holds no files, pictures, or voice notes, and the backup page does not say so.
- The version was tried by its makers on local copies, not on a real installation (`docs/ruangtim/HANDOFF.md`: "No Worker deployment").

## Tangkapan layar

Taken from the tag with the app's own sample company, with invented names (`ruangtim/contoh-isi.mjs`). The mark "Data contoh" that the app puts on that company was taken off for the pictures.

| File | Kind | Caption |
|---|---|---|
| `ruangtim/1-beranda-laptop.webp` | laptop | Beranda mengumpulkan yang perlu perhatian Anda hari ini |
| `ruangtim/2-tugas-saya-hp.webp` | hp | Semua tugas Anda dari semua ruang; yang terlambat di atas |
| `ruangtim/3-papan-laptop.webp` | laptop | Papan tugas satu proyek, dari antrean sampai selesai |
| `ruangtim/4-tugas-laptop.webp` | laptop | Satu tugas: penanggung jawab, tenggat, catatan, dan ceklis |
| `ruangtim/5-chat-hp.webp` | hp | Obrolan ruang, dibuka dari HP |
| `ruangtim/6-jadwal-laptop.webp` | laptop | Jadwal Anda dari semua ruang |
| `ruangtim/7-laporan-laptop.webp` | laptop | Tugas selesai dan terlambat per orang dalam sebulan |
| `ruangtim/8-anggota-laptop.webp` | laptop | Atur siapa anggota tim dan apa perannya |

# Catatan rilis

## 0.6.6

```text
- Batalkan perubahan terakhir dengan Ctrl+Z (Cmd+Z di Mac), selama pesan "Urungkan" masih tampil.
- Pesan "Urungkan" pindah ke bawah layar, jadi tidak lagi menutupi tombol tugas.
```

## 0.6.5

```text
Tombol "Tambah list" disembunyikan selama sebuah tugas terbuka, supaya papan tidak bergeser.
```

## 0.6.4

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Tombol "Tambah list" tidak lagi berpindah saat sebuah tugas dibuka.
- Kotak pencarian di tabel tidak lagi mengubah yang sedang Anda ketik.
- Lebih banyak aplikasi AI bisa disambungkan. Sambungan AI tetap mati sampai Anda nyalakan.
```

## 0.6.3

```text
Daftar "Terakhir dibuka" tetap pada urutannya saat Anda mengeklik salah satu ruang.
```

## 0.6.2

```text
Label tugas bisa ditambah, diubah, dan dihapus dari pengaturan ruang.
```

## 0.6.1

```text
- Label baru langsung tampil di tugas.
- Tanda "sedang disimpan" kini kecil dan tidak menggeser isi halaman.
```

## 0.6.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Yang Anda buat langsung tampil, tanpa menunggu tersimpan: tugas, ceklis, dokumen, jadwal, dan lainnya.
- Kalau gagal tersimpan, tulisan Anda tidak hilang dan bisa dikirim ulang tanpa menjadi ganda.
```

## 0.5.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Perubahan tugas, pesan, dan pindah halaman terasa langsung.
- Tampilan di HP lebih nyaman disentuh.
```

## 0.4.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Aplikasi yang masih kosong bisa diisi data contoh untuk dicoba, lalu dihapus sekaligus. Selama data contoh ada, Anda belum bisa mengundang orang.
```

## 0.3.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Undangan bisa dikirim lewat email, kalau Anda mengisi server email di Pengaturan.
- Tampilan dirapikan: Beranda lebih tenang, pemilih tanggal baru, dan istilah laporan lebih jelas.
- Salah memasukkan kata sandi oleh orang lain tidak lagi mengunci akun Anda.
```

## 0.2.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Masuk dengan akun Google bisa dinyalakan. Awalnya mati.
- Akun admin bisa dipulihkan dengan kode sekali pakai.
- Aplikasi AI bisa disambungkan ke akun. Awalnya mati, dan hanya membaca profil.
- Menu bawah di HP, dan petunjuk kekuatan saat membuat kata sandi.
```

## 0.1.0

```text
Versi pertama.

- Ruang untuk seluruh perusahaan, tim, dan proyek.
- Tugas di papan, daftar, tabel, dan kalender, dengan ceklis, komentar, dan berkas.
- Obrolan ruang dan pesan pribadi, dengan pesan suara.
- Pengumuman, dokumen, jadwal, pertanyaan rutin, dan tugas berulang.
- Laporan kinerja, catatan aktivitas, dan pencarian.
- Undangan lewat tautan, dengan lima tingkat peran.
- Bisa dipasang di layar HP, dan papan terakhir bisa dibaca tanpa internet.
```
