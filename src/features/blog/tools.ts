// MCP tools of the blog (docs/blog/SPEC.md §5; pattern of usecase/cms `tools.ts`). Every tool is for admins and calls
// the same RPC methods and parsers as the admin routes, so validation, slug rules, and the stale-write conflict are the
// same. Nothing here deletes, renames or deletes categories and tags, changes the page menu order, or changes settings
// other than the appearance presets: that list of tools is the whole boundary.
import { env } from 'cloudflare:workers'
import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, type ListPage } from '@/features/list/contract'
import { defineTool, toolError, type ToolConsent, type ToolFailure, type ToolSchema } from '@/server/tool'
import { LIMITS, SLUG, parseCategoryInput, parsePostInput, parsePublish, type Category, type FieldErrors, type Post, type PostInput, type PostState, type PostSummary, type Tag } from './contract'
import { APPEARANCE_KEYS, TICKET_TTL_MS, type AppearanceKey } from './agent'
import { cleanAlt, cleanFileName, MEDIA_MAX_BYTES, type MediaItem } from './media/contract'
import { importImage } from './media/import'
import { parsePageInput, type Page, type PageSummary } from './pages/contract'
import { RESERVED_SEGMENTS } from './pages/routes'

const STATES: readonly PostState[] = ['draft', 'scheduled', 'published']
const UPLOAD_PATH = '/api/blog-upload'

// Output schemas name the top-level shape; the records inside are what the admin API returns.
const object = (properties: Record<string, unknown>, required = Object.keys(properties)): ToolSchema => ({ type: 'object', properties, required, additionalProperties: false })
const record = { type: 'object' } as const
const records = { type: 'array', items: record } as const
const nullable = (type: string) => ({ anyOf: [{ type }, { type: 'null' }] })

const id = (what: string) => ({ type: 'integer', minimum: 1, description: `ID ${what}.` }) as const
const updatedAt = { type: 'string', minLength: 1, description: 'Nilai "updated_at" dari bacaan terakhir. Penyimpanan ditolak bila data sudah berubah sejak itu.' } as const
const alt = { type: 'string', maxLength: LIMITS.alt, description: 'Teks alternatif gambar: apa yang tampak, untuk pembaca layar.' } as const

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const inRange = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const notFound = (what: string) => toolError('not_found', `${what} tidak ditemukan.`)
const fieldsMessage = (errors: FieldErrors) => Object.entries(errors).map(([field, message]) => `${field}: ${message}`).join('; ')
const invalid = (errors: FieldErrors) => toolError('invalid_input', `Periksa isian. ${fieldsMessage(errors)}`)

type Written<K extends string, T> = ({ [P in K]: T } | { errors: FieldErrors } | { conflict: { updated_at: string } }) | null
/** A write result as tool data: the saved record, or a tool error with the same meaning as the admin API's 404/400/409. */
function written<K extends string, T>(key: K, what: string, reread: string, raw: unknown): { data: Record<K, T> } | ToolFailure {
  // The RPC stub wraps return types, so the caller names `T` and the result is read as the server returns it.
  const result = raw as Written<K, T>
  if (!result) return notFound(what)
  if ('errors' in result) return invalid(result.errors)
  if ('conflict' in result) return toolError('conflict', `${what} sudah diubah sejak dibaca (updated_at terbaru ${result.conflict.updated_at}). Baca lagi dengan ${reread}, lalu simpan ulang.`)
  return { data: { [key]: (result as Record<K, T>)[key] } as Record<K, T> }
}

const parseId = (args: unknown) => { const { id } = args as Record<string, unknown>; return isId(id) ? { id } : null }
const parseNothing = () => ({})
const parseExpected = (args: unknown) => {
  const { id, updated_at } = args as Record<string, unknown>
  return isId(id) && typeof updated_at === 'string' ? { id, updated_at } : null
}

type PostListArgs = { q?: string; state?: PostState; category?: number; tag?: string; page?: number; size?: number }
function parsePostList(args: unknown): PostListArgs | null {
  const { q, state, category, tag, page, size } = args as Record<string, unknown>
  if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return null
  if (state !== undefined && !STATES.includes(state as PostState)) return null
  if (category !== undefined && !isId(category)) return null
  if (tag !== undefined && (typeof tag !== 'string' || !SLUG.test(tag))) return null
  if (page !== undefined && !inRange(page, 1, MAX_PAGE)) return null
  if (size !== undefined && !inRange(size, 1, MAX_PAGE_SIZE)) return null
  return { q, state, category, tag, page, size } as PostListArgs
}

const POST_FIELDS = ['title', 'slug', 'excerpt', 'body', 'cover_id', 'cover_alt', 'category_id', 'tags'] as const
type PostSaveArgs = { id?: number; updated_at?: string; fields: Partial<Record<(typeof POST_FIELDS)[number], unknown>> }
function parsePostSave(args: unknown): PostSaveArgs | null {
  const { id, updated_at, ...rest } = args as Record<string, unknown>
  if (id !== undefined && (!isId(id) || typeof updated_at !== 'string')) return null
  if (id === undefined && updated_at !== undefined) return null
  return { id: id as number | undefined, updated_at: updated_at as string | undefined, fields: rest }
}

type PageSaveArgs = { id?: number; updated_at?: string; fields: { title?: unknown; slug?: unknown; body?: unknown } }
function parsePageSave(args: unknown): PageSaveArgs | null {
  const { id, updated_at, ...rest } = args as Record<string, unknown>
  if (id !== undefined && (!isId(id) || typeof updated_at !== 'string')) return null
  if (id === undefined && updated_at !== undefined) return null
  return { id: id as number | undefined, updated_at: updated_at as string | undefined, fields: rest }
}

const postProperties = {
  title: { type: 'string', maxLength: LIMITS.title, description: 'Judul artikel.' },
  slug: { type: 'string', maxLength: LIMITS.slug, description: 'Alamat artikel (/p/<slug>): huruf kecil, angka, tanda hubung. Kosongkan untuk dibuat dari judul. Mengubah slug artikel terbit membuat alamat lama 404.' },
  excerpt: { type: 'string', maxLength: LIMITS.excerpt, description: 'Ringkasan. Kosongkan untuk memakai paragraf pertama.' },
  body: { type: 'string', maxLength: LIMITS.body, description: 'Isi dalam Markdown. HTML tidak dirender. Gambar hanya dari pustaka media: ![alt](/media/<id>).' },
  cover_id: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }], description: 'ID gambar sampul dari pustaka media, atau null.' },
  cover_alt: { ...alt, description: 'Teks alternatif sampul.' },
  category_id: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }], description: 'ID kategori (lihat blog.categoriesList), atau null.' },
  tags: { type: 'array', maxItems: LIMITS.tags, items: { type: 'string', maxLength: LIMITS.tag }, description: `Nama tag, paling banyak ${LIMITS.tags}. Tag baru dibuat otomatis.` },
} as const

/** The consent page's words for these tools (`ToolConsent`). Admins only, so members never see them. */
export const consent: ToolConsent = {
  read: 'Membaca isi blog: artikel (termasuk draf), halaman, kategori, tag, media, dan pengaturan blog.',
  write: 'Menulis, menerbitkan, dan menjadwalkan artikel dan halaman, menambah kategori dan gambar, dan mengubah tampilan blog. Tidak bisa menghapus.',
}

export default {
  'blog.postsList': defineTool<PostListArgs, ListPage<PostSummary>>({
    description: 'Daftar artikel, terbaru diubah dulu, tanpa isi. Filter status (draft, scheduled, published), kategori, tag, dan cari judul. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({
      q: { type: 'string', maxLength: MAX_SEARCH_LENGTH, description: 'Hanya artikel yang judulnya memuat teks ini.' },
      state: { type: 'string', enum: STATES, description: '"draft", "scheduled" (terbit nanti), atau "published" (sudah tampil).' },
      category: id('kategori'),
      tag: { type: 'string', pattern: SLUG.source, description: 'Slug tag.' },
      page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Nomor halaman, mulai 1.' },
      size: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, description: `Artikel per halaman (bawaan ${DEFAULT_PAGE_SIZE}).` },
    }, []),
    outputSchema: object({ items: records, total: { type: 'integer', description: 'Semua artikel yang cocok, di semua halaman.' } }),
    parse: parsePostList,
    async run(db, _user, args) {
      const params = new URLSearchParams({ sort: '-updated_at' })
      if (args.q) params.set('q', args.q)
      if (args.state) params.set('state', args.state)
      if (args.category) params.set('category', String(args.category))
      if (args.tag) params.set('tag', args.tag)
      if (args.page) params.set('page', String(args.page))
      if (args.size) params.set('size', String(args.size))
      return { data: await db.blogListPosts(`?${params}`) }
    },
  }),

  'blog.postGet': defineTool<{ id: number }, { post: Post }>({
    description: 'Baca satu artikel: isi Markdown, status, tanggal terbit, tag, dan updated_at (dipakai untuk menyimpan). Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: id('artikel') }),
    outputSchema: object({ post: record }),
    parse: parseId,
    async run(db, _user, args) {
      const post = await db.blogGetPost(args.id)
      return post ? { data: { post } } : notFound('Artikel')
    },
  }),

  'blog.pagesList': defineTool<object, { items: PageSummary[] }>({
    description: 'Daftar halaman tetap (Tentang, Kontak, …) dengan status dan urutan menu, tanpa isi. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ items: records }),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.blogListPages() } } },
  }),

  'blog.pageGet': defineTool<{ id: number }, { page: Page }>({
    description: 'Baca satu halaman: isi Markdown, status, dan updated_at (dipakai untuk menyimpan). Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: id('halaman') }),
    outputSchema: object({ page: record }),
    parse: parseId,
    async run(db, _user, args) {
      const page = await db.blogGetPage(args.id)
      return page ? { data: { page } } : notFound('Halaman')
    },
  }),

  'blog.categoriesList': defineTool<object, { items: Category[] }>({
    description: 'Daftar kategori dengan jumlah artikelnya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ items: records }),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.blogListCategories() } } },
  }),

  'blog.tagsList': defineTool<object, { items: Tag[] }>({
    description: 'Daftar tag dengan jumlah artikelnya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ items: records }),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.blogListTags() } } },
  }),

  'blog.mediaList': defineTool<{ q?: string; page?: number }, ListPage<MediaItem>>({
    description: 'Daftar gambar di pustaka media: id, teks alternatif, ukuran, tipe, dan URL (/media/<id>) untuk dipakai di Markdown atau sebagai sampul. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({
      q: { type: 'string', maxLength: MAX_SEARCH_LENGTH, description: 'Cari nama berkas atau teks alternatif.' },
      page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Nomor halaman, mulai 1.' },
    }, []),
    outputSchema: object({ items: records, total: { type: 'integer' } }),
    parse: (args) => {
      const { q, page } = args as Record<string, unknown>
      if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return null
      if (page !== undefined && !inRange(page, 1, MAX_PAGE)) return null
      return { q: q as string | undefined, page: page as number | undefined }
    },
    async run(db, _user, args) {
      const params = new URLSearchParams()
      if (args.q) params.set('q', args.q)
      if (args.page) params.set('page', String(args.page))
      return { data: await db.blogListMedia(`?${params}`) }
    },
  }),

  'blog.settingsGet': defineTool<object, { siteTitle: string; origin: string | null; settings: Record<string, unknown> }>({
    description: 'Pengaturan blog (tata letak, warna, huruf, skema, slogan, zona waktu, penulis, media sosial), nama situs, dan alamat publik situs untuk membuat tautan artikel (<origin>/p/<slug>). Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: object({ siteTitle: { type: 'string' }, origin: nullable('string'), settings: record }),
    parse: parseNothing,
    async run(db) { return { data: await db.blogAgentSettings() } },
  }),

  'blog.postSave': defineTool<PostSaveArgs, { post: Post }>({
    description: 'Buat artikel baru (tanpa id: tersimpan sebagai draf) atau ubah artikel (dengan id dan updated_at; field yang tidak dikirim tetap). Tidak menerbitkan: pakai blog.postPublish. Mengubah artikel yang sudah terbit langsung tampil di situs.',
    kind: 'write', access: 'admin',
    inputSchema: object({ id: id('artikel yang diubah; kosongkan untuk membuat baru'), updated_at: updatedAt, ...postProperties }, []),
    outputSchema: object({ post: record }),
    parse: parsePostSave,
    async run(db, _user, args) {
      let base: Partial<PostInput> = {}
      if (args.id !== undefined) {
        const current = await db.blogGetPost(args.id)
        if (!current) return notFound('Artikel')
        base = Object.fromEntries(POST_FIELDS.map((field) => [field, current[field]]))
      } else if (args.fields.title === undefined || args.fields.body === undefined) {
        return invalid({ ...(args.fields.title === undefined ? { title: 'Judul wajib diisi.' } : {}), ...(args.fields.body === undefined ? { body: 'Isi artikel wajib diisi.' } : {}) })
      }
      const parsed = parsePostInput({ ...base, ...args.fields })
      if ('errors' in parsed) return invalid(parsed.errors)
      return written<'post', Post>('post', 'Artikel', 'blog.postGet', await db.blogSavePost(parsed.input, args.id ?? null, args.updated_at ?? null))
    },
  }),

  'blog.postPublish': defineTool<{ id: number; updated_at: string; published_at?: string }, { post: Post }>({
    description: 'Terbitkan artikel sekarang, atau pada published_at: waktu di masa depan menjadwalkan, di masa lalu memundurkan tanggal. Artikel yang terbit tampil di situs, feed, dan sitemap untuk siapa saja.',
    kind: 'write', access: 'admin',
    inputSchema: object({
      id: id('artikel'), updated_at: updatedAt,
      published_at: { type: 'string', description: 'Opsional. Waktu ISO 8601 dengan zona, mis. "2026-12-31T08:00:00+07:00". Kosongkan untuk sekarang.' },
    }, ['id', 'updated_at']),
    outputSchema: object({ post: record }),
    parse: (args) => {
      const expected = parseExpected(args)
      const { published_at } = args as Record<string, unknown>
      if (!expected || (published_at !== undefined && typeof published_at !== 'string')) return null
      return { ...expected, published_at: published_at as string | undefined }
    },
    async run(db, _user, args) {
      const parsed = parsePublish(args)
      if ('errors' in parsed) return invalid(parsed.errors)
      return written<'post', Post>('post', 'Artikel', 'blog.postGet', await db.blogPublishPost(args.id, parsed.expected, parsed.publishedAt))
    },
  }),

  'blog.postUnpublish': defineTool<{ id: number; updated_at: string }, { post: Post }>({
    description: 'Jadikan artikel draf lagi (batal terbit atau batal jadwal). Alamatnya lalu menampilkan 404.',
    kind: 'write', access: 'admin',
    inputSchema: object({ id: id('artikel'), updated_at: updatedAt }),
    outputSchema: object({ post: record }),
    parse: parseExpected,
    async run(db, _user, args) {
      return written<'post', Post>('post', 'Artikel', 'blog.postGet', await db.blogUnpublishPost(args.id, args.updated_at))
    },
  }),

  'blog.pageSave': defineTool<PageSaveArgs, { page: Page }>({
    description: `Buat halaman tetap baru (draf) atau ubah halaman (dengan id dan updated_at; field yang tidak dikirim tetap). Halaman ada di /<slug>; slug yang dipakai situs (${RESERVED_SEGMENTS.slice(0, 6).join(', ')}, …) ditolak. Urutan menu hanya diatur dari admin.`,
    kind: 'write', access: 'admin',
    inputSchema: object({
      id: id('halaman yang diubah; kosongkan untuk membuat baru'), updated_at: updatedAt,
      title: { type: 'string', maxLength: LIMITS.title, description: 'Judul halaman.' },
      slug: { type: 'string', maxLength: LIMITS.slug, description: 'Alamat halaman (/<slug>). Kosongkan untuk dibuat dari judul.' },
      body: { type: 'string', maxLength: LIMITS.body, description: 'Isi dalam Markdown. Gambar hanya dari pustaka media: ![alt](/media/<id>).' },
    }, []),
    outputSchema: object({ page: record }),
    parse: parsePageSave,
    async run(db, _user, args) {
      let base: Record<string, unknown> = { menu_order: null }
      if (args.id !== undefined) {
        const current = await db.blogGetPage(args.id)
        if (!current) return notFound('Halaman')
        base = { title: current.title, slug: current.slug, body: current.body, menu_order: current.menu_order }
      }
      const parsed = parsePageInput({ ...base, ...args.fields })
      if ('errors' in parsed) return invalid(parsed.errors)
      return written<'page', Page>('page', 'Halaman', 'blog.pageGet', await db.blogSavePage(parsed.input, args.id ?? null, args.updated_at ?? null, RESERVED_SEGMENTS))
    },
  }),

  'blog.pagePublish': defineTool<{ id: number; updated_at: string }, { page: Page }>({
    description: 'Terbitkan halaman sekarang. Halaman yang terbit tampil di situs untuk siapa saja (dan di menu bila punya urutan menu).',
    kind: 'write', access: 'admin',
    inputSchema: object({ id: id('halaman'), updated_at: updatedAt }),
    outputSchema: object({ page: record }),
    parse: parseExpected,
    async run(db, _user, args) {
      return written<'page', Page>('page', 'Halaman', 'blog.pageGet', await db.blogSetPageStatus(args.id, args.updated_at, 'published'))
    },
  }),

  'blog.pageUnpublish': defineTool<{ id: number; updated_at: string }, { page: Page }>({
    description: 'Jadikan halaman draf lagi. Alamatnya lalu menampilkan 404.',
    kind: 'write', access: 'admin',
    inputSchema: object({ id: id('halaman'), updated_at: updatedAt }),
    outputSchema: object({ page: record }),
    parse: parseExpected,
    async run(db, _user, args) {
      return written<'page', Page>('page', 'Halaman', 'blog.pageGet', await db.blogSetPageStatus(args.id, args.updated_at, 'draft'))
    },
  }),

  'blog.categoryCreate': defineTool<{ name: string; slug?: string; description?: string }, { category: Category }>({
    description: 'Buat kategori baru. Mengganti nama atau menghapus kategori hanya dari admin.',
    kind: 'write', access: 'admin',
    inputSchema: object({
      name: { type: 'string', maxLength: LIMITS.category, description: 'Nama kategori.' },
      slug: { type: 'string', maxLength: LIMITS.slug, description: 'Alamat (/kategori/<slug>). Kosongkan untuk dibuat dari nama.' },
      description: { type: 'string', maxLength: LIMITS.description, description: 'Keterangan singkat, tampil di halaman kategori.' },
    }, ['name']),
    outputSchema: object({ category: record }),
    parse: (args) => (typeof (args as Record<string, unknown>).name === 'string' ? args as { name: string } : null),
    async run(db, _user, args) {
      const parsed = parseCategoryInput(args)
      if ('errors' in parsed) return invalid(parsed.errors)
      return written<'category', Category>('category', 'Kategori', 'blog.categoriesList', await db.blogSaveCategory(parsed.input, null))
    },
  }),

  'blog.mediaUploadTicket': defineTool<{ alt: string; file_name?: string }, { upload_url: string; ticket: string; expires_at: string; curl: string }>({
    description: `Minta tiket sekali pakai untuk mengunggah satu gambar (JPEG, PNG, WebP, GIF, AVIF, paling besar ${MEDIA_MAX_BYTES / 1024 / 1024} MB), berlaku ${TICKET_TTL_MS / 60_000} menit. Kirim byte gambar sebagai body POST ke upload_url dengan header "Authorization: Bearer <ticket>"; jawabannya { id, url }. Lalu sisipkan ![alt](/media/<id>) atau pakai id sebagai cover_id.`,
    kind: 'write', access: 'admin',
    inputSchema: object({
      alt,
      file_name: { type: 'string', maxLength: 200, description: 'Opsional. Nama berkas, mis. "kebun-teh.jpg".' },
    }, ['alt']),
    outputSchema: object({ upload_url: { type: 'string' }, ticket: { type: 'string' }, expires_at: { type: 'string' }, curl: { type: 'string' } }),
    parse: (args) => {
      const { alt: value, file_name } = args as Record<string, unknown>
      const cleaned = cleanAlt(value)
      if (cleaned === null || (file_name !== undefined && typeof file_name !== 'string')) return null
      return { alt: cleaned, file_name: file_name as string | undefined }
    },
    async run(db, user, args) {
      const result = await db.blogMediaUploadTicket(user.id, args.alt, cleanFileName(args.file_name ?? 'gambar'))
      if ('error' in result) {
        return result.error === 'too_many'
          ? toolError('too_many_tickets', 'Sudah ada 10 tiket unggah yang belum dipakai. Pakai salah satunya, atau tunggu sampai kedaluwarsa (10 menit).')
          : toolError('forbidden', 'Hanya admin aktif yang boleh mengunggah gambar.')
      }
      if (!result.origin) return toolError('no_origin', 'URL dasar aplikasi (pengaturan MCP) belum diisi, jadi alamat unggah tidak bisa dibuat.')
      const url = `${result.origin}${UPLOAD_PATH}`
      return { data: { upload_url: url, ticket: result.ticket, expires_at: result.expiresAt, curl: `curl -X POST -H "Authorization: Bearer ${result.ticket}" --data-binary @foto.jpg ${url}` } }
    },
  }),

  'blog.mediaImport': defineTool<{ url: string; alt: string }, { item: MediaItem }>({
    description: `Unduh satu gambar dari alamat https ke pustaka media (paling besar ${MEDIA_MAX_BYTES / 1024 / 1024} MB, paling banyak 3 pengalihan, 10 detik). Jawabannya gambar baru dengan id dan url (/media/<id>).`,
    kind: 'write', access: 'admin',
    inputSchema: object({ url: { type: 'string', maxLength: 2000, description: 'Alamat gambar, diawali https://.' }, alt }),
    outputSchema: object({ item: record }),
    parse: (args) => {
      const { url, alt: value } = args as Record<string, unknown>
      const cleaned = cleanAlt(value)
      return typeof url === 'string' && cleaned !== null ? { url, alt: cleaned } : null
    },
    async run(db, user, args) {
      // Tools get no env; the Worker's own bindings (R2 MEDIA) come from the runtime module.
      const result = await importImage(env, args.url, args.alt, user.id)
      return 'error' in result ? toolError('import_failed', result.error) : { data: { item: result.item } }
    },
  }),

  'blog.appearanceSet': defineTool<Partial<Record<AppearanceKey, unknown>>, { settings: Partial<Record<AppearanceKey, unknown>> }>({
    description: 'Ubah tampilan blog: tata letak (minimal, majalah, sidebar), warna aksen (biru, hijau, ungu, merah, oranye, abu), huruf (sans, serif, mono), skema warna (auto, terang, gelap), dan slogan. Langsung berlaku di semua halaman publik.',
    kind: 'write', access: 'admin', hints: { idempotent: true },
    inputSchema: object({
      'blog.layout': { type: 'string', enum: ['minimal', 'majalah', 'sidebar'] },
      'blog.accent': { type: 'string', enum: ['biru', 'hijau', 'ungu', 'merah', 'oranye', 'abu'] },
      'blog.font': { type: 'string', enum: ['sans', 'serif', 'mono'] },
      'blog.colorScheme': { type: 'string', enum: ['auto', 'terang', 'gelap'] },
      'blog.tagline': { type: 'string', maxLength: 160, description: 'Slogan di bawah nama situs; kosong untuk menyembunyikan.' },
    }, []),
    outputSchema: object({ settings: record }),
    parse: (args) => {
      const changes = args as Record<string, unknown>
      return Object.keys(changes).length && Object.keys(changes).every((key) => (APPEARANCE_KEYS as readonly string[]).includes(key)) ? changes as Partial<Record<AppearanceKey, unknown>> : null
    },
    async run(db, user, args) {
      const result = await db.blogSetAppearance(user.id, args)
      return 'error' in result ? toolError('invalid_input', result.error) : { data: result }
    },
  }),
}
