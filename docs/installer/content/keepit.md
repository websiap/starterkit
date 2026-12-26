# Keepit: draft for its page

Checked against tag `keepit/v0.3.0` (`9f6f287624`) on 2026-12-26. The tags carry no release notes; the ones here are from the tags `keepit/v0.1.0` to `v0.3.0` and the commits between them. How to enter it: `README.md`.

## Ringkasan satu baris

```text
Simpan tautan, catatan, gambar, dan PDF, lalu cari lagi saat dibutuhkan.
```

Evidence: `src/features/keepit/app/Bookmarks.tsx`, `src/features/keepit/routers/bookmarks.ts`. Notes, pictures, and PDFs are added from the phone app only.

## Kalimat pembuka

```text
Satu tempat untuk semua yang ingin Anda baca atau ingat. Simpan dari HP lewat aplikasi Karakeep, lalu buka dan cari dari HP atau laptop.
```

## Untuk siapa

```text
Siapa saja yang sering menyimpan tautan, lalu lupa di mana
Pelajar dan penulis yang mengumpulkan bacaan dan kutipan
Keluarga atau tim kecil; tiap orang punya simpanannya sendiri
Pengguna aplikasi Karakeep yang ingin datanya di tempat sendiri
```

## Yang bisa dilakukan

```text
Simpan tautan dari laptop, atau bagikan halaman dari HP ke aplikasi Karakeep
Tambah catatan, gambar, dan PDF (sampai 20 MB) lewat aplikasi di HP
Baca isi artikel tanpa iklan dan tandai kalimat penting, di aplikasi HP
Cari dari kata di judul, isi, tag, atau alamatnya
Kelompokkan dengan tag dan daftar
Undang orang lain yang punya akun untuk melihat atau mengisi satu daftar
Pindahkan bookmark dari browser atau dari Karakeep
Nyalakan AI untuk memberi tag dan ringkasan otomatis; awalnya mati
Di laptop Anda hanya bisa menyimpan tautan, mencari, membuka, menghapus, dan mengimpor
Sebagian situs menolak dibaca; yang tersimpan hanya alamat dan judulnya
Aplikasi Karakeep berbahasa Inggris dan dibuat pihak lain
```

## Alamat demo

Leave empty: there is no demo.

## Dikirim ke mana

Tick "Sudah diperiksa, tidak ada layanan lain". Diperiksa pada versi: `0.3.0`.

| Layanan | Data yang dikirim | Kapan |
|---|---|---|
| Google Fonts | Alamat internet (IP) perangkat Anda, untuk mengambil bentuk huruf. | Selalu |
| Situs yang tautannya Anda simpan | Alamat halaman itu, untuk mengambil judul, gambar, dan isinya. Situs itu tidak mendapat nama atau email Anda. | Saat tombolnya ditekan |
| Google (masuk dengan akun Google) | Permintaan masuk. Google mengirim balik nama, email, dan alamat foto profil. | Hanya kalau Anda nyalakan |
| Asisten AI yang disambungkan | Profil akun yang menyambungkan: nama, email, dan perannya. Simpanan Anda tidak ikut. | Hanya kalau Anda nyalakan |
| Server email pilihan Anda | Alamat tujuan dan isi email uji yang dikirim admin. | Hanya kalau Anda nyalakan |

Where each one is in the tag (`git show keepit/v0.3.0:<file>`):

| Service | Evidence |
|---|---|
| Google Fonts | `src/ui/style.css:1`, on every page after signing in. Seen in a browser: those pages ask for nothing else outside, and the front page asks for nothing. |
| Saved sites | `src/features/keepit/page.ts:74`: the owner's Cloudflare opens the address once, and again when a reading failed or the person asks for a refresh. Imported links are read one by one in the background. The phone app may load an article's pictures from their own site when the article is opened (`article.ts` keeps their addresses). |
| Google sign-in | `src/features/auth/routes/api/auth/google/[action].ts:30`; off by default in `src/features/auth/settings.ts` |
| AI assistants | off by default in `src/features/mcp/settings.ts`. The only tool of an enabled plugin is `auth.me` (`src/features/auth/tools.ts`); `notes` is disabled in `src/project/config.ts`. |
| Email server | `src/features/mail/smtp.ts`; off by default in `src/features/mail/settings.ts`. Nothing in this version sends mail except the admin's test: an invitation to a list is not mailed. |

Not outside services: the tags, summaries, and search by meaning run in the owner's own Cloudflare account (Workers AI and Vectorize, `src/features/keepit/model.ts`, `vectors.ts`), off by default. When on, the contents of links, notes, pictures, and PDFs of every user go there; the private note on a bookmark does not (`ai.ts:3`, `vectors.ts:33`). The spare browser for difficult pages is Cloudflare's too and off by default (`render.ts`). The Karakeep app talks to the owner's address; what that app itself sends elsewhere was not checked, because it is made by others. Searched with `grep -rnE "https?://|fetch\("` over `src`.

**Who sees what:** each person sees only their own bookmarks, and the lists they accepted an invitation to. In a shared list others do not see the private note (`src/features/keepit/access.ts`, `sharing.ts`). Checked: a second account gets "tidak ditemukan" for somebody else's bookmark and file, and without signing in a file is refused. An admin has no page with other people's bookmarks, but a backup file holds everybody's.

**Payment method at Cloudflare:** needed. `wrangler.jsonc` binds an R2 bucket, `keepit-files` (pictures and PDFs). The AI has a free amount per day; on a paid plan Cloudflare bills what goes beyond it (`src/features/keepit/settings.ts`).

## What does not work yet

- The web page is small: save a link, search, open, delete, import. Notes, pictures, PDFs, editing, tags, lists, sharing, reading, and highlights are in the Karakeep app only. That app is in English, is made by others, and may change without us.
- Tags and summaries of links and notes were tried on a real installation; AI for pictures and PDFs and the search by meaning (new in 0.3.0) were not (`docs/keepit/HANDOFF.md`). The page does not promise them.
- The app was tried on Android only by the maker, not on an iPhone (`docs/keepit/HANDOFF.md`).
- Some sites refuse to be read, or show their text only to people who sign in: then only the address and the title are kept. It is not a full copy of the page.
- An invitation to a list sends no email: tell the person yourself. The person needs an account in the same app.
- With **Pendaftaran publik** on (off by default), somebody can sign up with an email address that is not theirs, because it is not checked. Then an invitation to that address reaches the wrong person. Keep it off and make the accounts yourself.
- A shared list can be opened by members only: there is no public link.
- A deleted bookmark cannot be brought back.
- A backup file holds no pictures and PDFs; the backup page says so.
- Large imports are slow: the contents of about 1,900 links are read per day.

## Tangkapan layar

Taken from the tag with invented bookmarks (`keepit/contoh-isi.mjs`). The links lead to names below example.com that do not exist. In `5-hubungkan-laptop` the address of the app was replaced by one at example.com, because the copy ran on a local address. The reading view and the lists are in the Karakeep app, whose screens are not ours to show.

| File | Kind | Caption |
|---|---|---|
| `keepit/1-bookmark-laptop.webp` | laptop | Tautan, catatan, dan gambar yang Anda simpan, yang terbaru di atas |
| `keepit/2-bookmark-hp.webp` | hp | Daftar yang sama, dibuka dari HP |
| `keepit/3-cari-laptop.webp` | laptop | Cari dari kata atau tag |
| `keepit/4-catatan-hp.webp` | hp | Catatan yang disimpan dari HP, dibuka lagi |
| `keepit/5-hubungkan-laptop.webp` | laptop | Cara menghubungkan aplikasi Karakeep di HP Anda |
| `keepit/6-impor-laptop.webp` | laptop | Pindahkan bookmark dari browser; folder menjadi daftar |
| `keepit/7-ai-laptop.webp` | laptop | Tag dan ringkasan otomatis baru berjalan kalau Anda nyalakan |

# Catatan rilis

## 0.3.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

Sebelum memperbarui: token Cloudflare Anda perlu izin Vectorize, karena versi ini memakai tempat baru untuk pencarian menurut makna.

Semua yang baru di sini hanya berjalan kalau AI dinyalakan:

- Gambar mendapat tag dan keterangan, termasuk tulisan yang terbaca di dalamnya.
- Isi PDF ikut dicari, dan PDF mendapat tag dan ringkasan.
- Aplikasi di HP bisa mencari menurut makna, bukan hanya kata yang sama.
- Batas awal pemakaian AI menjadi 1.000 panggilan per hari.
```

## 0.2.1

```text
- Bookmark dan pengaturan admin sekarang ada di satu menu.
```

## 0.2.0

```text
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu.

- Tag dan ringkasan otomatis dari AI. Awalnya mati; admin menyalakannya di Pengaturan.
- Halaman AI untuk melihat pemakaian hari ini dan memproses bookmark lama.
- Anda bisa menulis aturan sendiri untuk tag dan ringkasan, lewat aplikasi di HP.
```

## 0.1.0

```text
Versi pertama.

- Simpan tautan, catatan, gambar, dan PDF lewat aplikasi Karakeep di HP.
- Simpan tautan, cari, dan buka simpanan dari browser.
- Baca artikel tanpa iklan dan tandai kalimat penting, di aplikasi HP.
- Tag, daftar, dan daftar yang dibagikan ke akun lain.
- Impor bookmark dari browser atau dari Karakeep.
```
