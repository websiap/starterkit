// MCP tools of the CMS (SPEC §4). Every tool is for administrators and calls the same RPC methods and parsers as the
// admin routes. Write tools only save drafts (entries, templates, migrations): nothing here publishes, unpublishes,
// restores, deletes, activates a schema or a migration, changes a binding, or touches media, accounts, or settings. That list of tools is the whole boundary.
import { DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE, MAX_SEARCH_LENGTH, type ListPage } from '@/features/list/contract'
import { defineTool, toolError, type ToolConsent, type ToolFailure, type ToolSchema } from '@/server/tool'
import { LIMITS, TYPE_ID, type ContentType, type ContentTypeSummary, type DefinitionError, type DryRun } from './content-types/contract'
import { SLUG_MAX, isRevision, parseEntryInput, type Entry, type EntryInput, type EntryStatus, type EntrySummary, type FieldErrors } from './entries/contract'
import { TEMPLATE_ID, type Binding, type Template, type TemplateError, type TemplateSummary } from './templates/contract'
import type { WriteResult } from './entries/server'
import type { TemplateWrite } from './templates/server'
import { MIGRATION_LIMITS, type Migration, type MigrationDryRun, type MigrationSummary } from './migrations/contract'
import type { MigrationWrite } from './migrations/server'

const STATUSES: readonly EntryStatus[] = ['draft', 'published', 'changed']

// Output schemas name the top-level shape; the records inside are what the admin API returns.
const object = (properties: Record<string, unknown>, required = Object.keys(properties)): ToolSchema => ({ type: 'object', properties, required, additionalProperties: false })
const record = { type: 'object' } as const
/** A nullable value as anyOf: clients that map schemas onto a single-type dialect (Gemini) keep it. */
const nullable = (type: string) => ({ anyOf: [{ type }, { type: 'null' }] })
const records = { type: 'array', items: record } as const
const itemsOf = (description: string) => object({ items: { ...records, description } })

const typeId = { type: 'string', pattern: TYPE_ID.source, description: 'ID tipe konten, misalnya "artikel".' } as const
const templateId = { type: 'string', pattern: TEMPLATE_ID.source, description: 'ID template, misalnya "artikel-detail".' } as const
const entryId = { type: 'integer', minimum: 1, description: 'ID entri.' } as const
const expected = { type: 'integer', minimum: 1, description: 'Revisi draf yang terakhir dibaca (field "revision"). Penyimpanan ditolak bila draf sudah berubah sejak itu.' } as const
const entryFields = {
  slug: { type: 'string', maxLength: SLUG_MAX, description: 'Slug entri. Kosongkan untuk memakai saran dari judul.' },
  parent: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'null' }], description: 'ID entri induk (hanya tipe berjenjang), atau null.' },
  data: { type: 'object', description: 'Nilai field menurut definisi tipe aktif (lihat cms.types_get). Gambar dan relasi berupa ID; galeri dan relations (beberapa relasi) daftar ID; link berupa alamat https:// atau path “/”; email berupa alamat email; kelompok (group) objek sub-field; daftar berbaris (repeater) daftar objek, paling banyak 100 baris.' },
} as const

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const inRange = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const notFound = (what: string) => toolError('not_found', `${what} tidak ditemukan.`)
const fieldsMessage = (errors: FieldErrors) => Object.entries(errors).map(([field, message]) => `${field}: ${message}`).join('; ')
const listMessage = (errors: (DefinitionError | TemplateError)[]) => errors.map(error => `${error.path}: ${error.message}`).join('; ')

function entryResult(result: WriteResult | null): { data: Entry } | ToolFailure {
  if (!result) return notFound('Entri atau tipe konten')
  if ('errors' in result) return toolError('invalid_entry', `Periksa isian. ${fieldsMessage(result.errors)}${result.clash ? ` (entri #${result.clash})` : ''}`)
  if ('conflict' in result) return toolError('conflict', `Entri sudah diubah sejak dibaca. Draf terbaru: revisi ${result.conflict.revision}. Baca lagi dengan cms.entries_get, lalu simpan ulang.`)
  return { data: result.entry }
}

function templateResult(result: TemplateWrite | null): { data: Template } | ToolFailure {
  if (!result) return notFound('Template')
  if ('errors' in result) return toolError('invalid_template', `Template tidak valid. ${listMessage(result.errors)}`)
  if ('conflict' in result) return toolError('conflict', `Template sudah diubah sejak dibaca. Draf terbaru: revisi ${result.conflict.revision}. Baca lagi dengan cms.templates_get, lalu simpan ulang.`)
  return { data: result.template }
}

type EntryListArgs = { type: string; q?: string; status?: EntryStatus; page?: number; size?: number }
function parseEntryList(args: unknown): EntryListArgs | null {
  const { type, q, status, page, size } = args as Record<string, unknown>
  if (typeof type !== 'string' || !TYPE_ID.test(type)) return null
  if (q !== undefined && (typeof q !== 'string' || q.length > MAX_SEARCH_LENGTH)) return null
  if (status !== undefined && !STATUSES.includes(status as EntryStatus)) return null
  if (page !== undefined && !inRange(page, 1, MAX_PAGE)) return null
  if (size !== undefined && !inRange(size, 1, MAX_PAGE_SIZE)) return null
  return { type, q, status, page, size } as EntryListArgs
}

const parseTypeId = (args: unknown) => { const { id } = args as Record<string, unknown>; return typeof id === 'string' && TYPE_ID.test(id) ? { id } : null }
const parseTemplateId = (args: unknown) => { const { id } = args as Record<string, unknown>; return typeof id === 'string' && TEMPLATE_ID.test(id) ? { id } : null }
const parseEntryId = (args: unknown) => { const { id } = args as Record<string, unknown>; return isId(id) ? { id } : null }
const parseNothing = () => ({})

/** The consent page's words for these tools (`ToolConsent`). Admins only, so members never see them. */
export const consent: ToolConsent = {
  read: 'Membaca isi situs: tipe konten, entri (termasuk draf), template, binding, dan migrasi skema.',
  write: 'Membuat entri dan menyimpan draf entri, template, dan migrasi skema. Menerbitkan dan mengaktifkan tetap hanya lewat admin.',
}

export default {
  'cms.types_list': defineTool<object, { items: ContentTypeSummary[] }>({
    description: 'Daftar tipe konten beserta versi skema aktifnya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: itemsOf('Tipe konten: id, label, schemaVersion, hierarchical, fieldCount, updatedAt.'),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.cmsListContentTypes() } } },
  }),

  'cms.types_get': defineTool<{ id: string }, ContentType>({
    description: 'Baca satu tipe konten: definisi aktif (field, tipe, wajib, publik) dan riwayat versi skemanya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: typeId }),
    outputSchema: object({ id: { type: 'string' }, schemaVersion: { type: 'integer' }, definition: record, history: records }),
    parse: parseTypeId,
    async run(db, _user, args) {
      const type = await db.cmsGetContentType(args.id)
      return type ? { data: type } : notFound('Tipe konten')
    },
  }),

  'cms.types_dry_run': defineTool<{ definition: Record<string, unknown> }, { definition: unknown; dryRun: DryRun }>({
    description: `Uji coba definisi tipe konten tanpa menyimpan apa pun: perubahan dari skema aktif dan bentrokan dengan entri atau template. Mengaktifkan skema hanya bisa dari admin di browser. Definisi paling besar ${LIMITS.fileBytes / 1024} KB.`,
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ definition: { type: 'object', description: 'Isi berkas definisi tipe konten (formatVersion 1).' } }),
    outputSchema: object({ definition: record, dryRun: object({ isNew: { type: 'boolean' }, baseVersion: { type: 'integer' }, changes: records, conflicts: records }) }),
    parse: args => (isObject((args as Record<string, unknown>).definition) ? args as { definition: Record<string, unknown> } : null),
    async run(db, _user, args) {
      const result = await db.cmsDryRunContentType(args.definition)
      return 'errors' in result ? toolError('invalid_definition', `Definisi tidak valid. ${listMessage(result.errors)}`) : { data: result }
    },
  }),

  'cms.entries_list': defineTool<EntryListArgs, ListPage<EntrySummary>>({
    description: 'Daftar entri satu tipe konten, terbaru diubah dulu, tanpa isi field. Pencarian judul atau slug, filter status, dan halaman. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({
      type: typeId,
      q: { type: 'string', maxLength: MAX_SEARCH_LENGTH, description: 'Hanya entri yang judul atau slug-nya memuat teks ini.' },
      status: { type: 'string', enum: STATUSES, description: '"draft" belum terbit, "published" terbit tanpa perubahan, "changed" terbit dengan draf yang lebih baru.' },
      page: { type: 'integer', minimum: 1, maximum: MAX_PAGE, description: 'Nomor halaman, mulai 1.' },
      size: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, description: `Entri per halaman (bawaan ${DEFAULT_PAGE_SIZE}).` },
    }, ['type']),
    outputSchema: object({ items: records, total: { type: 'integer', description: 'Semua entri yang cocok, di semua halaman.' } }),
    parse: parseEntryList,
    async run(db, _user, args) {
      const params = new URLSearchParams({ sort: 'updated_at' })
      if (args.q) params.set('q', args.q)
      if (args.status) params.set('status', args.status)
      if (args.page) params.set('page', String(args.page))
      if (args.size) params.set('size', String(args.size))
      const page = await db.cmsListEntries(args.type, params.toString())
      return page ? { data: page } : notFound('Tipe konten')
    },
  }),

  'cms.entries_get': defineTool<{ id: number }, Entry>({
    description: 'Baca satu entri: draf terbaru, revisi yang terbit (bila ada), dan riwayat revisi. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: entryId }),
    outputSchema: object({
      id: { type: 'integer' }, type: { type: 'string' }, status: { type: 'string', enum: STATUSES }, revision: { type: 'integer' },
      publishedRevision: nullable('integer'), publishedAt: nullable('string'), createdAt: { type: 'string' }, updatedAt: { type: 'string' },
      draft: record, published: nullable('object'), history: records,
    }),
    parse: parseEntryId,
    async run(db, _user, args) {
      const entry = await db.cmsGetEntry(args.id)
      return entry ? { data: entry } : notFound('Entri')
    },
  }),

  'cms.templates_list': defineTool<object, { items: TemplateSummary[] }>({
    description: 'Daftar template beserta status draf dan revisi terbitnya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: itemsOf('Template: id, type, view, status, revision, publishedRevision, updatedAt.'),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.cmsListTemplates() } } },
  }),

  'cms.templates_get': defineTool<{ id: string }, Template>({
    description: 'Baca satu template: layout draf, layout terbit, dan riwayat revisi. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: templateId }),
    outputSchema: object({
      id: { type: 'string' }, type: { type: 'string' }, view: { type: 'string' }, status: { type: 'string' }, revision: { type: 'integer' },
      publishedRevision: nullable('integer'), publishedAt: nullable('string'), updatedAt: { type: 'string' },
      draft: record, published: nullable('object'), history: records,
    }),
    parse: parseTemplateId,
    async run(db, _user, args) {
      const template = await db.cmsGetTemplate(args.id)
      return template ? { data: template } : notFound('Template')
    },
  }),

  'cms.bindings_list': defineTool<object, { items: Binding[] }>({
    description: 'Daftar route publik: pola path dan template terbit yang ditampilkannya. Hanya baca; route diubah dari admin di browser.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: itemsOf('Binding: id, pattern, template, type, view, createdAt, createdBy.'),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.cmsListBindings() } } },
  }),

  'cms.migrations_list': defineTool<object, { items: MigrationSummary[] }>({
    description: 'Daftar migrasi skema: draf dan yang sudah diaktifkan. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({}),
    outputSchema: itemsOf('Migrasi: id, type, status, revision, baseSchemaVersion, activatedSchemaVersion, updatedAt.'),
    parse: parseNothing,
    async run(db) { return { data: { items: await db.cmsListMigrations() } } },
  }),

  'cms.migrations_get': defineTool<{ id: number }, Migration>({
    description: 'Baca satu migrasi skema: dokumen draf terbaru dan riwayat revisinya. Hanya baca.',
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: { type: 'integer', minimum: 1, description: 'ID migrasi.' } }),
    outputSchema: object({
      id: { type: 'integer' }, type: { type: 'string' }, status: { type: 'string' }, revision: { type: 'integer' }, baseSchemaVersion: { type: 'integer' },
      activatedSchemaVersion: nullable('integer'), activatedAt: nullable('string'), updatedAt: { type: 'string' }, document: record, history: records,
    }),
    parse: parseEntryId,
    async run(db, _user, args) {
      const migration = await db.cmsGetMigration(args.id)
      return migration ? { data: migration } : notFound('Migrasi')
    },
  }),

  'cms.migrations_dry_run': defineTool<{ id: number }, MigrationDryRun>({
    description: `Uji coba draf migrasi tanpa menyimpan apa pun: entri yang berubah dengan nilai sebelum dan sesudah, setiap nilai yang gagal dikonversi atau divalidasi, dan template yang berubah. Paling banyak ${MIGRATION_LIMITS.entries} entri per migrasi. Mengaktifkan migrasi hanya bisa dari admin di browser.`,
    kind: 'read', access: 'admin', hints: { idempotent: true },
    inputSchema: object({ id: { type: 'integer', minimum: 1, description: 'ID migrasi.' } }),
    outputSchema: object({
      migration: { type: 'integer' }, revision: { type: 'integer' }, baseVersion: { type: 'integer' }, token: { type: 'string' },
      changes: records, entries: records, templates: records, failures: records, limit: { type: 'integer' },
    }),
    parse: parseEntryId,
    async run(db, _user, args) {
      const result = await db.cmsDryRunMigration(args.id) as MigrationDryRun | { error: string } | null
      if (!result) return notFound('Migrasi')
      return 'error' in result ? toolError('activated', result.error) : { data: result }
    },
  }),

  'cms.entries_create': defineTool<EntryInput & { type: string }, Entry>({
    description: 'Buat entri baru sebagai draf. Situs publik tidak berubah: menerbitkan hanya bisa dari admin di browser. Tidak idempoten: dua panggilan membuat dua entri.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({ type: typeId, ...entryFields }, ['type', 'data']),
    outputSchema: object({ id: { type: 'integer' }, type: { type: 'string' }, status: { type: 'string', enum: STATUSES }, revision: { type: 'integer' } }, ['id', 'type', 'status', 'revision']),
    parse: args => {
      const { type, ...rest } = args as Record<string, unknown>
      const input = parseEntryInput(rest)
      return typeof type === 'string' && TYPE_ID.test(type) && input ? { ...input, type } : null
    },
    async run(db, user, args) {
      const { type, ...input } = args
      const result = entryResult(await db.cmsCreateEntry(type, input, user.id))
      return 'data' in result ? { data: summary(result.data) } : result
    },
  }),

  'cms.entries_save_draft': defineTool<EntryInput & { id: number; expectedRevision: number }, Entry>({
    description: 'Simpan draf baru sebuah entri (menimpa slug, induk, dan semua nilai field). Situs publik tetap menampilkan revisi yang terbit. Butuh expectedRevision dari pembacaan terakhir.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({ id: entryId, expectedRevision: expected, ...entryFields }, ['id', 'expectedRevision', 'data']),
    outputSchema: object({ id: { type: 'integer' }, type: { type: 'string' }, status: { type: 'string', enum: STATUSES }, revision: { type: 'integer' } }, ['id', 'type', 'status', 'revision']),
    parse: args => {
      const { id, expectedRevision, ...rest } = args as Record<string, unknown>
      const input = parseEntryInput(rest)
      return isId(id) && isRevision(expectedRevision) && input ? { ...input, id, expectedRevision: expectedRevision as number } : null
    },
    async run(db, user, args) {
      const { id, expectedRevision, ...input } = args
      const result = entryResult(await db.cmsSaveEntryDraft(id, input, expectedRevision, user.id))
      return 'data' in result ? { data: summary(result.data) } : result
    },
  }),

  'cms.migrations_save_draft': defineTool<{ id?: number; expectedRevision?: number; document: Record<string, unknown> }, Migration>({
    description: 'Simpan draf migrasi skema: tanpa id membuat migrasi baru, dengan id dan expectedRevision menyimpan revisi baru. Dokumen: formatVersion, type, baseSchemaVersion, definition (lengkap), operations (rename, remove, changeType, require), values per entri, dan templates. Skema dan entri tidak berubah sampai administrator mengaktifkannya di browser.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({
      id: { type: 'integer', minimum: 1, description: 'ID migrasi yang disimpan ulang. Kosongkan untuk migrasi baru.' },
      expectedRevision: expected,
      document: { type: 'object', description: 'Dokumen migrasi (formatVersion 1).' },
    }, ['document']),
    outputSchema: object({ id: { type: 'integer' }, type: { type: 'string' }, status: { type: 'string' }, revision: { type: 'integer' } }),
    parse: args => {
      const { id, expectedRevision, document } = args as Record<string, unknown>
      if (!isObject(document)) return null
      if (id === undefined) return expectedRevision === undefined ? { document } : null
      return isId(id) && isRevision(expectedRevision) ? { id, expectedRevision: expectedRevision as number, document } : null
    },
    async run(db, user, args) {
      const result = migrationResult(args.id === undefined
        ? await db.cmsCreateMigration(args.document, user.id)
        : await db.cmsSaveMigrationDraft(args.id, args.document, args.expectedRevision!, user.id))
      if (!('data' in result)) return result
      const { id, type, status, revision } = result.data
      return { data: { id, type, status, revision } as Migration }
    },
  }),

  'cms.templates_save_draft': defineTool<{ id: string; expectedRevision: number; document: Record<string, unknown> }, Template>({
    description: 'Simpan draf baru sebuah template (dokumen lengkap: formatVersion, id, source, layout). Halaman publik tetap memakai revisi yang terbit. Butuh expectedRevision dari pembacaan terakhir.',
    kind: 'write', access: 'admin', hints: { destructive: false, idempotent: false },
    inputSchema: object({ id: templateId, expectedRevision: expected, document: { type: 'object', description: 'Dokumen template. id dan source tidak bisa diubah.' } }),
    outputSchema: object({ id: { type: 'string' }, status: { type: 'string' }, revision: { type: 'integer' }, publishedRevision: nullable('integer') }),
    parse: args => {
      const { id, expectedRevision, document } = args as Record<string, unknown>
      return typeof id === 'string' && TEMPLATE_ID.test(id) && isRevision(expectedRevision) && isObject(document) ? { id, expectedRevision: expectedRevision as number, document } : null
    },
    async run(db, user, args) {
      const result = templateResult(await db.cmsSaveTemplateDraft(args.id, args.document, args.expectedRevision, user.id))
      if (!('data' in result)) return result
      const { id, status, revision, publishedRevision } = result.data
      return { data: { id, status, revision, publishedRevision } as Template }
    },
  }),
}

function migrationResult(result: MigrationWrite | null): { data: Migration } | ToolFailure {
  if (!result) return notFound('Migrasi')
  if ('errors' in result) return toolError('invalid_migration', `Dokumen migrasi tidak valid. ${listMessage(result.errors)}`)
  if ('conflict' in result) return toolError('conflict', `Migrasi sudah diubah sejak dibaca. Draf terbaru: revisi ${result.conflict.revision}. Baca lagi dengan cms.migrations_get, lalu simpan ulang.`)
  if ('error' in result) return toolError('activated', result.error)
  return { data: result.migration }
}

/** What a draft save returns: enough to save again, without echoing the whole entry. */
const summary = (entry: Entry) => ({ id: entry.id, type: entry.type, status: entry.status, revision: entry.revision }) as Entry
