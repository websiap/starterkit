# Ruang CMS

Hono SSR untuk situs publik dan React SPA di `/admin` dengan autentikasi username/password. Nama package dan Worker adalah `ruang-cms`. Artikel, kategori, akun, dan sesi disimpan di SQLite native dalam satu Cloudflare Durable Object `Db` bernama `main`. State lokal persisten berada di `.wrangler/state/v3/do/ruang-cms-Db/`.

## Jalankan lokal

```sh
bun install
bun run dev
```

Tooling memakai Bun 1.4.4 (`bun.lock`); runtime aplikasi tetap Cloudflare Workers/workerd, bukan Bun. Schema SQLite dimigrasi otomatis saat Durable Object dipakai. Buka `/` untuk situs publik dan `/admin` untuk workspace. Saat belum ada akun, `/admin` mengarah ke registrasi admin pertama; setelahnya wajib login. Draf hanya dapat dibaca pengguna yang telah login dan menyelesaikan perubahan password sementara.

Build memfilter warning `MODULE_LEVEL_DIRECTIVE` untuk `"use client"`: admin adalah React SPA, bukan React Server Components. Warning lainnya tetap ditampilkan; tinjau ulang filter di `vite.config.ts` jika beralih ke RSC.

Fitur: dashboard, CRUD artikel/kategori, satu kategori opsional per artikel, slug otomatis yang dapat disunting, pencarian/filter status dan kategori, konfirmasi hapus, serta peringatan perubahan belum tersimpan. Menghapus kategori tidak menghapus artikel; relasinya menjadi tanpa kategori. Nama kategori (maks. 80) dan slug kategori harus unik. Konten artikel berupa teks biasa yang di-escape (bukan HTML/Markdown); paragraf dan baris baru dipertahankan. Batas artikel: judul 200, slug 160, isi 100.000 karakter.

## Struktur routing

```text
src/
  routes/                        # hanya file route
    public/                      # Hono SSR, tanpa JavaScript client
      index.tsx                  # GET /
      posts/[slug].tsx           # GET /posts/:slug
      [...all].tsx               # fallback 404 publik (status HTTP 404)
    admin/                       # React SPA, vite-plugin-pages
      index.tsx                  # /admin (dashboard)
      [...all].tsx               # halaman admin tidak ditemukan
      posts/
        index.tsx                # /admin/posts
        new.tsx                  # /admin/posts/new
        [id]/edit.tsx            # /admin/posts/:id/edit
      categories/
        index.tsx                # /admin/categories
        new.tsx                  # /admin/categories/new
        [id]/edit.tsx            # /admin/categories/:id/edit
    api/                         # Hono; export sesuai metode HTTP
      posts/
        index.ts                 # GET, POST /api/posts
        [id].ts                  # PUT, DELETE /api/posts/:id
      categories/
        index.ts                 # GET, POST /api/categories
        [id].ts                  # PUT, DELETE /api/categories/:id
  features/
    posts/
      contract.ts                # tipe dan validasi input, aman untuk client/server
      server.ts                  # SQL, aturan simpan, hasil domain; tanpa Hono
      admin/
        PostList.tsx             # React + shadcn
        PostEditor.tsx
      public/
        PostList.tsx             # Hono JSX SSR
        PostDetail.tsx
    categories/
      contract.ts
      server.ts
      admin/
        CategoryList.tsx
        CategoryEditor.tsx
  admin/
    Dashboard.tsx                # halaman lintas fitur
    components/                  # shadcn UI dan fallback admin bersama
    shared.ts                    # fetch, context, guard perubahan
    style.css                    # Tailwind dan tema admin
  public/
    layout.tsx                   # header/footer publik bersama
    NotFound.tsx                 # tampilan 404 SSR bersama
  server/
    types.ts                     # binding Cloudflare dan kontrak route server
    db.ts                        # Durable Object, migrasi otomatis, RPC lintas fitur
    migrations.ts                # daftar migrasi SQL berurutan
  admin.tsx                      # shell dan router React
  index.tsx                      # middleware, shell admin, registrasi server routes
```

Admin memakai URL biasa, navigasi SPA tanpa reload, Back/Forward, serta deep-link/refresh. Route React dibentuk otomatis dari `src/routes/admin`; buat file TSX dengan default export untuk menambah halaman. Komponen bersama tetap di luar folder routes.

API dibentuk dari `import.meta.glob` di Vite: `index.ts` menjadi path folder, `[id].ts` menjadi parameter `:id`, dan named export `GET`, `POST`, `PUT`, `DELETE` menentukan metode. File non-route harus di luar `src/routes/api`. Route statis didaftarkan sebelum route dinamis. **ponytail:** konvensi API dibatasi `index.ts` dan parameter satu segmen `[name]`; tambahkan dukungan catch-all saat memang ada endpoint yang membutuhkannya. Middleware origin, ukuran request, dan error handler tetap terpusat di entry Hono.

Halaman publik di `src/routes/public` memakai named export `GET` dengan Hono JSX (`c.render`), bukan komponen React client. Folder `public` tidak menjadi awalan URL: `index.tsx` → `/`, `posts/[slug].tsx` → `/posts/:slug`. Registrasi otomatis memakai konvensi file yang sama dengan API. `[...all].tsx` khusus fallback 404 melalui `app.notFound`, agar artikel tidak ditemukan tetap mendapat status 404 dan path API yang tidak dikenal tetap mengembalikan JSON. Layout berada di `src/public/layout.tsx`.

Import internal memakai alias `@/` → `src/`, misalnya `import { PublicLayout } from '@/public/layout'`. Alias dikonfigurasi di `tsconfig.json` (type-check/editor) dan `vite.config.ts` (client serta server build). Path URL aset dan pola `import.meta.glob` tetap mengikuti kebutuhan Vite, bukan import modul biasa.

### Batas tanggung jawab

- `routes/api/*` hanya membaca/validasi request dan parameter, memanggil operasi melalui `database(c.env)` (RPC Durable Object), serta memetakan hasil ke JSON/status HTTP. Tidak ada SQL di route. Handler simpan POST/PUT dibagi melalui export antarfile route agar aturan HTTP tidak diduplikasi.
- `routes/admin/*` meneruskan halaman fitur melalui default export; dashboard lintas fitur berada di `admin/Dashboard.tsx`.
- `routes/public/*` mengambil parameter, memanggil query melalui RPC Durable Object, lalu `c.render` tampilan SSR. Markup halaman artikel berada di `features/posts/public`.
- `features/*/contract.ts` bebas React, Hono, dan database. Boleh diimpor client/server; tidak ada barrel gabungan dengan kode server.
- `features/*/server.ts` menerima `SqlStorage` dan input biasa; hanya dijalankan di dalam Durable Object. Mengurus SQL native sinkron, konflik unik, relasi kategori, serta hasil domain (`not_found`, `slug_conflict`, `category_missing`, `conflict`); tidak menerima `Context` atau mengembalikan `Response`. Operasi sinkron tidak menyisipkan `await` antara pemeriksaan relasi dan write. Error tak terduga diteruskan ke global error handler, bukan dijadikan 400.
- Komponen fitur memakai UI/layout bersama, bukan detail internal UI fitur lain. Admin tidak boleh mengimpor `features/*/server.ts` atau tampilan Hono JSX publik. Dashboard/context admin boleh menggabungkan kontrak artikel dan kategori.
- `server/db.ts` memiliki SQLite dan mengekspos operasi fitur melalui RPC bertipe; `database(env)` selalu memilih objek `main`. `server/migrations.ts` adalah sumber schema tunggal berupa daftar migrasi bernama (`{ name, sql }`): tambahkan di akhir, jangan ubah atau ganti nama entri yang sudah dipakai. Constructor menjalankan migrasi yang belum tercatat di tabel `_migrations` dalam satu `transactionSync`; kegagalan membatalkan seluruh batch. **Setelah pembaruan ini, hapus `.wrangler/state` sekali**: database lokal lama (format `_meta`) ditolak. URL dan kontrak HTTP tetap sama; binding D1 dan perintah migrasi D1 sudah dihapus.

Saat menambah fitur: buat kontrak dan operasi yang diperlukan di `features/<nama>`, ekspos operasi melalui RPC di `server/db.ts`, UI sesuai runtime, lalu entry tipis di `routes`. Tambahkan path `@source` untuk direktori UI admin fitur baru di `src/admin/style.css`. Jangan membuat lapisan controller/service/repository, interface satu implementasi, atau barrel export sebelum ada kebutuhan nyata.

## UI admin: shadcn + Tailwind

Admin memakai Tailwind CSS 4 melalui `@tailwindcss/vite` dan komponen shadcn di `src/admin/components/ui/`. Tema hijau dan token shadcn ada di `src/admin/style.css`; helper `cn` ada di `src/admin/lib/utils.ts`. `components.json` mengarahkan komponen baru ke folder admin.

`src/renderer.tsx` hanya memuat stylesheet Tailwind pada `/admin` dan turunannya. Halaman publik tetap memuat `src/style.css`, tanpa Tailwind/preflight atau bundle React admin. Scan utility dibatasi ke shell, komponen/halaman admin bersama, route admin, dan direktori `features/posts/admin` serta `features/categories/admin`.

Untuk menambah komponen: `bunx shadcn@latest add nama-komponen`. Karena project mencampur Hono JSX (SSR) dan React, pastikan file komponen admin baru diawali `/** @jsxImportSource react */` dan import helper `cn` memakai `@/admin/lib/utils`. Select dan konfirmasi hapus tetap native; belum memerlukan komponen popup tambahan.

## Verifikasi

Dengan server lokal berjalan:

```sh
CMS_USERNAME=admin CMS_PASSWORD='password-anda' bun run test
bun run check
bun run build
```

`bun run test` menjalankan smoke check tanpa framework terhadap server nyata: CRUD artikel/kategori, relasi dan jumlah artikel per kategori, penghapusan kategori tanpa kehilangan artikel, draft/terbit/unpublish, SSR, escaping, slug unik, input tidak valid, dan penolakan write lintas origin. Data uji memakai slug unik dan dihapus setelah selesai. Untuk port lain: `CMS_URL=http://127.0.0.1:4173 bun run test`. Gunakan `bun run test`, bukan test runner bawaan `bun test`. Install reproducible: `bun install --frozen-lockfile`; lifecycle script yang diizinkan hanya `esbuild` dan `workerd` melalui `trustedDependencies`.

```sh
bun run preview
```

Preview menjalankan hasil build produksi dengan migrasi schema otomatis yang sama. Dev dan preview memakai state lokal yang sama; jalankan bergantian, bukan bersamaan. Jangan hapus `.wrangler/state` jika data lokal masih diperlukan; folder ini tidak masuk Git. Database lokal dan remote terpisah.

## Deploy Cloudflare

Binding `DB` bertipe Durable Object dan migrasi `v1` dengan `new_sqlite_classes: ["Db"]` sudah disiapkan di `wrangler.jsonc`. Worker mengekspor class `Db`; tidak perlu membuat database D1 atau mengisi database ID.

```sh
bun run deploy
```

Deploy membuat namespace SQLite Durable Object; schema dimigrasi saat objek dipakai. Pertahankan nama class `Db` dan ID objek `main` agar tidak beralih ke database kosong. Tag migrasi Wrangler mengelola lifecycle class, bukan versi tabel. **ponytail:** satu CMS memakai satu objek; pisahkan per situs bila kelak mendukung banyak situs. Tidak ada deploy remote yang dijalankan otomatis.

## Autentikasi

- Registrasi awal terbuka: siapa yang pertama mendaftar menjadi admin. Selesaikan setup sebelum membagikan URL. Pemeriksaan dan insert atomik; registrasi tertutup setelah ada satu akun, termasuk bila akun dinonaktifkan.
- Username 3–40 karakter ASCII huruf/angka/underscore/hyphen, dinormalisasi lowercase; password 12–128 karakter. Password di-hash dengan PBKDF2-SHA256 100.000 iterasi (batas maksimum Workers produksi), salt acak, dan pepper dari secret `AUTH_PEPPER`; format tersimpan `pbkdf2-sha256$<iterasi>$<salt>$<hash>`. Salin `.dev.vars.example` ke `.dev.vars` untuk lokal dan jalankan `bunx wrangler secret put AUTH_PEPPER` sebelum deploy. Simpan cadangan pepper produksi: kehilangannya membuat semua password tidak valid. Tidak ada email atau reset publik.
- Admin mengelola akun dan konten; editor mengelola seluruh artikel/kategori termasuk publikasi dan hapus. Backend memeriksa izin, bukan hanya tombol UI.
- Admin membuat akun dengan password sementara yang wajib diganti sebelum mengakses konten. Akun dinonaktifkan, bukan dihapus; admin aktif terakhir tidak boleh dinonaktifkan atau diturunkan role-nya.
- Sesi cookie HttpOnly, SameSite=Lax, Secure pada HTTPS, berlaku tetap 7 hari. Token disimpan sebagai hash. Logout mencabut sesi saat ini; perubahan/reset password, perubahan role, dan penonaktifan mencabut seluruh sesi akun.
- API konten termasuk GET dilindungi. Write wajib same-origin JSON. Percobaan login/registrasi dibatasi di database; situs publik tetap terbuka. Gunakan HTTPS di produksi.

### Pemulihan admin

Hentikan dev/preview sebelum pemulihan lokal. Pemulihan hanya untuk akun admin yang sudah ada; tidak membuka registrasi kembali. Password baru bersifat sementara dan seluruh sesi dicabut.

```sh
CMS_USERNAME=admin CMS_PASSWORD='password-sementara-baru' bun run auth:recover
# Remote: memerlukan kredensial Cloudflare dan Worker yang sudah dideploy:
CMS_USERNAME=admin CMS_PASSWORD='password-sementara-baru' bun run auth:recover --remote
```

Perintah memakai bridge sementara di loopback; aplikasi produksi tidak memiliki endpoint reset publik. Jangan menyimpan password di Git atau membagikan environment/shell history. Tidak ada deploy/pemulihan remote yang dijalankan otomatis.

`bun run test:auth` membutuhkan database lokal **kosong dan terisolasi**, membuat akun pengujian permanen, serta menguji bootstrap bersamaan, izin, pencabutan sesi, dan pembatasan login. Jangan jalankan terhadap data pengguna sebenarnya. Smoke konten biasa menggunakan kredensial akun aktif dengan password permanen melalui `CMS_USERNAME` dan `CMS_PASSWORD`.

## Page hierarkis

Menu **Page** tersedia untuk admin dan editor. Isi berupa judul dan teks biasa; pilih induk opsional untuk menghasilkan URL seperti `/about/history`. Daftar admin menampilkan hierarki, form menampilkan pratinjau URL dan mengecualikan diri sendiri/turunan dari pilihan induk.

- Slug unik di bawah induk yang sama, termasuk akar. Siklus dan induk yang tidak ada ditolak di backend. Akar `admin`, `api`, `posts`, `assets`, dan `src` dicadangkan; format slug menolak titik, slash, dan karakter jalur aset internal.
- Page hanya dapat dibaca publik jika dirinya dan seluruh induknya terbit. Menjadikan induk draf tidak mengubah status anak; anak kembali tampil ketika rantai induknya terbit.
- Mengganti slug atau induk mengubah URL seluruh turunannya. Form meminta konfirmasi; URL lama menjadi 404, tanpa redirect. Induk yang masih punya anak tidak dapat dihapus.
- Halaman publik dirender SSR, teks di-escape, dan tidak otomatis masuk navigasi publik. `/` tetap beranda artikel; `/posts/:slug` tetap untuk artikel.
- Breadcrumb SSR memakai judul asli: Beranda → leluhur → halaman saat ini. Leluhur ditautkan ke URL terkini, halaman saat ini ditandai `aria-current="page"`; perubahan hierarki otomatis tercermin pada breadcrumb.
- Implementasi berada di `features/pages` dengan route tipis, RPC `Db`, dan migrasi SQLite tambahan. API `/api/pages` serta `/api/pages/:id` mengikuti perlindungan sesi konten yang sama.

Jalankan `CMS_USERNAME=admin CMS_PASSWORD='password-anda' bun run test:pages` terhadap server lokal (`CMS_URL` opsional). Check ini membuat data unik dan membersihkannya, mencakup hierarki, konflik slug, siklus, larangan hapus induk, publikasi diwariskan, perpindahan URL, dan escaping SSR.
