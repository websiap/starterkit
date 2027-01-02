// Schema migrations (Phase 5, CMS-10): the contract, the dry run, activation in the browser admin, a reverse migration,
// stale activations, and the entry limit. The draft and dry run also go through MCP, which cannot activate.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DryRun } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import { CONVERTERS, MIGRATION_LIMITS, convert, planMigration, type Migration, type MigrationDryRun } from '@/features/cms/migrations/contract'
import { mcpWorld, issue, authenticate } from '@/features/mcp/testing'
import { database } from '@/server/db'
import { callTool, tools } from '@/server/tools'
import { call } from '../../../tests/helpers'

let admin = ''
let adminId = 0
beforeEach(async () => { ({ admin, adminId } = await mcpWorld()) })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}

const produk = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'harga', type: 'text', label: 'Harga', public: true },
  ],
}
const produkV2 = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'judul',
  fields: [
    { name: 'judul', type: 'text', label: 'Judul', required: true, public: true },
    { name: 'harga', type: 'integer', label: 'Harga', public: true, min: 0 },
  ],
}
const detail = (title: string, format?: string) => ({ type: 'section', children: [
  { type: 'heading', props: { level: 1 }, bind: { text: `entry.${title}` } },
  { type: 'text', ...(format ? { props: { format } } : {}), bind: { text: 'entry.harga' }, when: 'entry.harga' },
] })

async function setup() {
  const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', produk))
  await json(await api('types', 'POST', { definition: produk, expectedSchemaVersion: dryRun.baseVersion }), 201)
  const template = await json<{ revision: number }>(await api('templates', 'POST', { formatVersion: 1, id: 'produk-detail', source: { type: 'produk', view: 'detail' }, layout: detail('nama') }), 201)
  await json(await api('templates/produk-detail/publish', 'POST', { expectedRevision: template.revision }))
  await json(await api('bindings', 'POST', { pattern: '/produk/:slug', template: 'produk-detail' }), 201)
  const entry = async (slug: string, data: Record<string, unknown>, publish = true) => {
    const created = await json<Entry>(await api('types/produk/entries', 'POST', { slug, parent: null, data }), 201)
    return publish ? json<Entry>(await api(`entries/${created.id}/publish`, 'POST', { expectedRevision: created.revision })) : created
  }
  const toraja = await entry('toraja', { nama: 'Toraja', harga: 'Rp 85.000' })
  const gayo = await entry('gayo', { nama: 'Gayo', harga: 'hubungi kami' })
  // Published at 90.000, with a later draft at 92.000.
  const kintamani = await entry('kintamani', { nama: 'Kintamani', harga: '90.000' })
  const later = await json<Entry>(await api(`entries/${kintamani.id}`, 'PUT', { expectedRevision: kintamani.revision, slug: 'kintamani', parent: null, data: { nama: 'Kintamani', harga: '92.000' } }))
  const flores = await entry('flores', { nama: 'Flores' }, false)
  return { toraja, gayo, kintamani: later, flores }
}

const forward = (values: Record<string, unknown> = {}) => ({
  formatVersion: 1, type: 'produk', baseSchemaVersion: 1, definition: produkV2,
  operations: [{ op: 'rename', from: 'nama', to: 'judul' }, { op: 'changeType', field: 'harga', to: 'integer', convert: 'digits' }],
  values,
  templates: { 'produk-detail': detail('judul', 'rupiah') },
})
const dryRun = async (id: number) => json<MigrationDryRun>(await api(`migrations/${id}/dry-run`, 'POST'))
const activate = (id: number, run: MigrationDryRun) => api(`migrations/${id}/activate`, 'POST', { revision: run.revision, expectedSchemaVersion: run.baseVersion, token: run.token })

describe('migration contract', () => {
  it('reads prices with the digits converter and refuses text it cannot read', () => {
    const field = { name: 'harga', type: 'integer', label: 'Harga' } as const
    for (const [text, value] of [['85000', 85000], ['85.000', 85000], ['Rp 85.000', 85000], ['Rp. 1.250.000', 1250000], ['85,000', 85000]] as const) {
      expect(convert('digits', text, field)).toEqual({ value })
    }
    for (const text of ['hubungi kami', '85 ribu', '85,5', '', '8.50']) expect(convert('digits', text, field)).toHaveProperty('error')
    expect(convert('markdown', '*bukan* tebal', { name: 'x', type: 'markdown', label: 'X' })).toEqual({ value: '\\*bukan\\* tebal' })
    expect(convert('date', '29/11/2026', { name: 'x', type: 'date', label: 'X' })).toEqual({ value: '2026-11-29' })
    expect(Object.keys(CONVERTERS).sort()).toEqual(['boolean', 'date', 'digits', 'email', 'gallery', 'link', 'markdown', 'relations', 'select', 'text', 'textarea'])
  })

  it('needs an operation for every difference that touches data', () => {
    const before = produk as never
    const errors = (operations: unknown[], after = produkV2) => {
      const result = planMigration(before, after as never, operations as never)
      return 'errors' in result ? result.errors.map(error => error.message) : []
    }
    expect(errors([])).toEqual(expect.arrayContaining([expect.stringContaining('“nama” tidak ada di definisi baru'), expect.stringContaining('Field baru “judul” wajib')]))
    expect(errors([{ op: 'rename', from: 'nama', to: 'judul' }])).toEqual([expect.stringContaining('Jenis field “harga” berubah')])
    expect(errors([{ op: 'rename', from: 'nama', to: 'judul' }, { op: 'changeType', field: 'harga', to: 'integer', convert: 'digits' }])).toEqual([])
    expect(errors([{ op: 'rename', from: 'nama', to: 'judul' }, { op: 'changeType', field: 'harga', to: 'boolean', convert: 'boolean' }])).toContainEqual(expect.stringContaining('harus berjenis boolean'))
    expect(errors([{ op: 'remove', field: 'harga' }, { op: 'rename', from: 'nama', to: 'judul' }])).toContainEqual(expect.stringContaining('masih ada di definisi baru'))
  })
})

describe('the product migration', () => {
  it('renames a field and converts prices, with values for what the converter cannot read, then undoes it', async () => {
    const { toraja, gayo, kintamani, flores } = await setup()

    // Drafted and dry-run through MCP: every failure is listed, and nothing changes.
    const agent = await authenticate((await issue(adminId, ['mcp:read', 'mcp:write'])).accessToken)
    if (!agent.ok) throw new Error('authenticate failed')
    const caller = { user: agent.user, grantId: agent.grantId, scopes: agent.scopes }
    const saved = await callTool(tools, database(env), caller, 'cms.migrations_save_draft', { document: forward() })
    expect(saved).toMatchObject({ ok: true, data: { status: 'draft', revision: 1 } })
    const id = (saved as { data: { id: number } }).data.id
    const first = await callTool(tools, database(env), caller, 'cms.migrations_dry_run', { id }) as { ok: true; data: MigrationDryRun }
    expect(first.data.failures).toEqual([{ entry: gayo.id, which: 'draft', field: 'harga', value: 'hubungi kami', message: expect.stringContaining('bukan angka') }])
    expect(first.data.entries.map(entry => entry.id)).toEqual([toraja.id, gayo.id, kintamani.id, flores.id])
    expect(first.data.entries.find(entry => entry.id === kintamani.id)!.revisions).toEqual([
      { which: 'published', changes: [{ field: 'harga', before: '90.000', after: 90000 }] },
      { which: 'draft', changes: [{ field: 'harga', before: '92.000', after: 92000 }] },
    ])
    expect(first.data.templates).toEqual([{ id: 'produk-detail', source: 'document' }])
    expect((await callTool(tools, database(env), caller, 'cms.migrations_activate', { id })).ok).toBe(false)
    expect((await json<{ schemaVersion: number }>(await api('types/produk'))).schemaVersion).toBe(1)
    const failed = await activate(id, first.data)
    expect(failed.status).toBe(409)
    expect((await failed.json<{ dryRun: MigrationDryRun }>()).dryRun.failures).toHaveLength(1)

    // The administrator supplies Gayo's price and dry-runs again; an entry saved after that dry run makes it stale.
    const migration = await json<Migration>(await api(`migrations/${id}`))
    await json(await api(`migrations/${id}`, 'PUT', { expectedRevision: migration.revision, document: forward({ [gayo.id]: { both: { harga: 70000 } } }) }))
    const ready = await dryRun(id)
    expect(ready.failures).toEqual([])
    const touched = await json<Entry>(await api(`entries/${flores.id}`, 'PUT', { expectedRevision: flores.revision, slug: 'flores', parent: null, data: { nama: 'Flores Bajawa' } }))
    const stale = await activate(id, ready)
    expect(stale.status).toBe(409)
    expect((await stale.json<{ error: string }>()).error).toContain('berubah sejak uji coba')
    expect((await json<Entry>(await api(`entries/${toraja.id}`))).revision).toBe(toraja.revision)

    // Activated at the fresh dry run: one write for the schema, entries, and template.
    const fresh = await dryRun(id)
    const done = await json<{ schemaVersion: number; migration: Migration }>(await activate(id, fresh))
    expect(done).toMatchObject({ schemaVersion: 2, migration: { status: 'activated', activatedSchemaVersion: 2 } })
    expect((await activate(id, fresh)).status).toBe(409)
    const page = await (await call('/produk/toraja')).text()
    expect(page).toContain('<h1 class="cms-heading level-1">Toraja</h1>')
    expect(page).toContain('Rp 85.000')
    expect(await (await call('/produk/gayo')).text()).toContain('Rp 70.000')
    expect(await (await call('/produk/kintamani')).text()).toContain('Rp 90.000')
    const migrated = await json<Entry>(await api(`entries/${kintamani.id}`))
    expect(migrated).toMatchObject({ status: 'changed', revision: kintamani.revision + 2, publishedRevision: kintamani.revision + 1, draft: { action: 'migrate', schemaVersion: 2, data: { judul: 'Kintamani', harga: 92000 } } })
    expect(migrated.history.find(revision => revision.revision === kintamani.revision)).toMatchObject({ schemaVersion: 1 })
    expect((await json<Entry>(await api(`entries/${flores.id}`)))).toMatchObject({ status: 'draft', revision: touched.revision + 1, draft: { data: { judul: 'Flores Bajawa' } } })

    // Undo with a reverse migration: names and text prices come back, and the template binding follows the rename.
    const reverse = {
      formatVersion: 1, type: 'produk', baseSchemaVersion: 2, definition: { ...produk, fields: produk.fields.map(field => ({ ...field })) },
      operations: [{ op: 'rename', from: 'judul', to: 'nama' }, { op: 'changeType', field: 'harga', to: 'text', convert: 'text' }],
    }
    const back = await json<Migration>(await api('migrations', 'POST', reverse), 201)
    const backRun = await dryRun(back.id)
    expect(backRun.failures).toEqual([])
    expect(backRun.templates).toEqual([{ id: 'produk-detail', source: 'renamed' }])
    await json(await activate(back.id, backRun))
    const restored = await (await call('/produk/toraja')).text()
    expect(restored).toContain('<h1 class="cms-heading level-1">Toraja</h1>')
    expect(restored).toContain('85000')
    expect((await json<{ schemaVersion: number }>(await api('types/produk'))).schemaVersion).toBe(3)
  })

  it('refuses a migration whose base version is stale, and one over the entry limit', async () => {
    await setup()
    const old = await json<Migration>(await api('migrations', 'POST', { ...forward(), baseSchemaVersion: 1 }), 201)
    // The schema moves on (a compatible change) after the draft was written.
    const v2 = { ...produk, label: 'Produk kopi' }
    await json(await api('types', 'POST', { definition: v2, expectedSchemaVersion: 1 }))
    const run = await dryRun(old.id)
    expect(run.failures).toContainEqual(expect.objectContaining({ entry: null, message: expect.stringContaining('sekarang v2') }))
    expect((await api(`migrations/${old.id}/activate`, 'POST', { revision: 1, expectedSchemaVersion: 1, token: run.token })).status).toBe(409)

    // Past the limit, the dry run says so; at the limit, activation fits in one write.
    await seed(MIGRATION_LIMITS.entries + 1 - 4)
    const big = await json<Migration>(await api('migrations', 'POST', { ...forward({}), baseSchemaVersion: 2, definition: { ...produkV2, label: 'Produk kopi' } }), 201)
    const over = await dryRun(big.id)
    expect(over.failures.map(failure => failure.message)).toContainEqual(expect.stringContaining(`batasnya ${MIGRATION_LIMITS.entries}`))
  })

  it(`activates a migration of ${MIGRATION_LIMITS.entries} entries in one write`, async () => {
    const { dryRun: report } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', produk))
    await json(await api('types', 'POST', { definition: produk, expectedSchemaVersion: report.baseVersion }), 201)
    await seed(MIGRATION_LIMITS.entries)
    const big = await json<Migration>(await api('migrations', 'POST', { ...forward(), templates: {} }), 201)
    const run = await dryRun(big.id)
    expect(run.failures).toEqual([])
    expect(run.entries).toHaveLength(MIGRATION_LIMITS.entries)
    const started = performance.now()
    await json(await activate(big.id, run))
    console.info(`migration of ${MIGRATION_LIMITS.entries} entries: ${Math.round(performance.now() - started)} ms (local workerd)`)
    expect((await json<{ total: number }>(await api('types/produk/entries?status=published'))).total).toBe(MIGRATION_LIMITS.entries)
  })
})

/** Published produk entries with readable prices, written straight into the tables (fast setup for the limit). */
function seed(count: number) {
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const sql = state.storage.sql
    const now = new Date().toISOString()
    const version = sql.exec<{ v: number }>("SELECT schema_version AS v FROM cms_types WHERE id = 'produk'").one().v
    for (let i = 0; i < count; i++) {
      const slug = `seed-${i}`
      const { id } = sql.exec<{ id: number }>(
        `INSERT INTO cms_entries (type_id, revision, slug, published_revision, published_slug, published_at, created_at, updated_at)
         VALUES ('produk', 1, ?, 1, ?, ?, ?, ?) RETURNING id`, slug, slug, now, now, now).one()
      sql.exec(`INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at) VALUES (?, 1, ?, ?, ?, 'save', ?)`,
        id, version, slug, JSON.stringify({ nama: `Seed ${i}`, harga: `${10 + (i % 900)}.000` }), now)
    }
  })
}
