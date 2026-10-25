# Ruang — simple CMS

Hono SSR untuk situs publik, React SPA di `/admin`, tanpa akun/login. Artikel dan kategori disimpan di SQLite native dalam satu Cloudflare Durable Object `Db` bernama `main`, mengikuti pola `satpam-report`. State lokal persisten berada di `.wrangler/state/v3/do/cobahono-Db/`.

## Jalankan lokal

```sh
pnpm install
pnpm dev
```

`pnpm dev` menjalankan Vite. Schema SQLite dibuat/dimigrasi otomatis saat Durable Object pertama kali dipakai; tidak perlu perintah D1. Buka `/` untuk situs publik dan `/admin` untuk mengelola artikel. Buat judul, slug unik, isi teks biasa, lalu pilih Draf atau Terbit dan simpan. Draf tidak muncul di halaman publik; API admin tetap dapat membacanya karena tidak ada autentikasi.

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
- `server/db.ts` memiliki SQLite dan mengekspos operasi fitur melalui RPC bertipe; `database(env)` selalu memilih objek `main`. `server/migrations.ts` adalah sumber schema tunggal: tambahkan migrasi di akhir, jangan ubah entri yang sudah digunakan. Constructor menjalankan migrasi tertunda dan pembaruan `_meta.schema_version` dalam `transactionSync`; kegagalan membatalkan seluruh batch. Smoke check lintas fitur tetap di `tests/smoke.mjs`. URL dan kontrak HTTP tetap sama; binding D1 dan perintah migrasi D1 sudah dihapus.

Saat menambah fitur: buat kontrak dan operasi yang diperlukan di `features/<nama>`, ekspos operasi melalui RPC di `server/db.ts`, UI sesuai runtime, lalu entry tipis di `routes`. Tambahkan path `@source` untuk direktori UI admin fitur baru di `src/admin/style.css`. Jangan membuat lapisan controller/service/repository, interface satu implementasi, atau barrel export sebelum ada kebutuhan nyata.

## UI admin: shadcn + Tailwind

Admin memakai Tailwind CSS 4 melalui `@tailwindcss/vite` dan komponen shadcn di `src/admin/components/ui/`. Tema hijau dan token shadcn ada di `src/admin/style.css`; helper `cn` ada di `src/admin/lib/utils.ts`. `components.json` mengarahkan komponen baru ke folder admin.

`src/renderer.tsx` hanya memuat stylesheet Tailwind pada `/admin` dan turunannya. Halaman publik tetap memuat `src/style.css`, tanpa Tailwind/preflight atau bundle React admin. Scan utility dibatasi ke shell, komponen/halaman admin bersama, route admin, dan direktori `features/posts/admin` serta `features/categories/admin`.

Untuk menambah komponen: `pnpm dlx shadcn@latest add nama-komponen`. Karena project mencampur Hono JSX (SSR) dan React, pastikan file komponen admin baru diawali `/** @jsxImportSource react */` dan import helper `cn` memakai `@/admin/lib/utils`. Select dan konfirmasi hapus tetap native; belum memerlukan komponen popup tambahan.

## Verifikasi

Dengan server lokal berjalan:

```sh
pnpm test
pnpm check
pnpm build
```

`pnpm test` menjalankan smoke check tanpa framework terhadap server nyata: CRUD artikel/kategori, relasi dan jumlah artikel per kategori, penghapusan kategori tanpa kehilangan artikel, draft/terbit/unpublish, SSR, escaping, slug unik, input tidak valid, dan penolakan write lintas origin. Data uji memakai slug unik dan dihapus setelah selesai. Untuk port lain: `CMS_URL=http://127.0.0.1:4173 pnpm test`.

```sh
pnpm preview
```

Preview menjalankan hasil build produksi dengan migrasi schema otomatis yang sama. Dev dan preview memakai state lokal yang sama; jalankan bergantian, bukan bersamaan. Jangan hapus `.wrangler/state` jika data lokal masih diperlukan; folder ini tidak masuk Git. Database lokal dan remote terpisah.

## Deploy Cloudflare

Binding `DB` bertipe Durable Object dan migrasi `v1` dengan `new_sqlite_classes: ["Db"]` sudah disiapkan di `wrangler.jsonc`. Worker mengekspor class `Db`; tidak perlu membuat database D1 atau mengisi database ID.

```sh
pnpm deploy
```

Deploy membuat namespace SQLite Durable Object; schema dimigrasi saat objek dipakai. Pertahankan nama class `Db` dan ID objek `main` agar tidak beralih ke database kosong. Tag migrasi Wrangler mengelola lifecycle class, bukan versi tabel. **ponytail:** satu CMS memakai satu objek; pisahkan per situs bila kelak mendukung banyak situs. Tidak ada deploy remote yang dijalankan otomatis.

### Data D1 lama (lokal)

Pergantian binding tidak menyalin data D1. Sebelum memakai CMS baru untuk menulis konten, hentikan dev/preview lalu jalankan dengan Node.js 24:

```sh
pnpm db:import-d1
# Bila ada beberapa database D1 lokal, tentukan file sumber:
pnpm db:import-d1 /path/ke/database-d1.sqlite
pnpm dev
```

Importer hanya lokal: sumber dibuka read-only, target adalah objek `main` di `.wrangler/state`, bukan Cloudflare remote. Target harus belum berisi konten atau riwayat autoincrement. Data disalin dalam transaksi, mempertahankan ID, timestamp, relasi kategori, dan urutan autoincrement; kegagalan tidak menimpa konten target. File D1 lama tidak dihapus. Bridge import sementara hanya berjalan di loopback dan dibersihkan setelah selesai; tidak ada endpoint import pada aplikasi produksi. Seluruh payload ditampung di memori, sesuai CMS kecil ini. Jika proses terputus, periksa target sebelum mengulang. Ini bukan migrator D1 remote; database remote yang sudah berisi data memerlukan ekspor dan cutover tersendiri sebelum deploy.

**Keamanan:** `/admin/*` dan seluruh `/api/*` tidak memakai login sesuai desain. Siapa pun yang dapat mengaksesnya dapat membaca draf dan mengubah/menghapus konten. Pemeriksaan Origin mencegah write lintas situs dari browser, bukan autentikasi. Gunakan lokal/jaringan tepercaya; sebelum publikasi internet, batasi `/admin` beserta turunannya dan `/api/*` di reverse proxy atau Cloudflare Access. Jangan hanya melindungi halaman admin. Tidak ada deploy remote yang dilakukan otomatis.
