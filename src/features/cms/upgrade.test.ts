// Upgrade test from cms/v0.2.1 to 0.2.2: rewinds a fresh database to the schema 0.2.1 built, fills the account,
// settings, MCP grant, and main CMS tables, applies the migrations added since cms/v0.2.1, and proves every row stays.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const ADDED_SINCE_0_2_1 = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mail_0001_outbox',
  'mcp_0003_native_clients',
  'mcp_0004_token_names',
]

const PRESERVED_TABLES = [
  'users',
  'settings',
  'cms_types',
  'cms_schema_revisions',
  'cms_entries',
  'cms_entry_revisions',
  'cms_media',
  'cms_templates',
  'cms_template_revisions',
  'cms_bindings',
  'cms_migrations',
  'cms_migration_revisions',
] as const

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const rows = (sql: SqlStorage, table: string, orderBy = 'rowid') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const snapshot = (sql: SqlStorage) => Object.fromEntries(PRESERVED_TABLES.map(table => [
  table,
  rows(sql, table, table === 'cms_schema_revisions' ? 'type_id, version'
    : table === 'cms_entry_revisions' ? 'entry_id, revision'
      : table === 'cms_template_revisions' ? 'template_id, revision'
        : table === 'cms_migration_revisions' ? 'migration_id, revision'
          : 'rowid'),
]))

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

describe('upgrade from cms/v0.2.1', () => {
  it('applies the migrations added since cms/v0.2.1 without losing or altering existing rows', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
      const storage = state.storage
      const sql = storage.sql

      // Rewind the fresh database back to the schema produced by cms/v0.2.1.
      const placeholders = ADDED_SINCE_0_2_1.map(() => '?').join(', ')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE mail_outbox')
      sql.exec('DROP TABLE mcp_native_clients')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      sql.exec(`DELETE FROM _migrations WHERE name IN (${placeholders})`, ...ADDED_SINCE_0_2_1)

      const beforeMigrations = recorded(sql)
      for (const name of ADDED_SINCE_0_2_1) expect(beforeMigrations).not.toContain(name)

      // Account and app settings.
      const now = '2026-12-06T12:00:00.000Z'
      sql.exec(
        "INSERT INTO users (username, password_hash, role, must_change_password, active, created_at, display_name) VALUES ('owner', 'pbkdf2$hash', 'admin', 0, 1, ?, 'Pemilik Ruang')",
        now,
      )
      const userId = sql.exec<{ id: number }>("SELECT id FROM users WHERE username = 'owner'").one().id
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Ruang Uji\"', ?, ?)",
        now, userId,
      )

      // Existing MCP grant (before mcp_0004_token_names added the `name` column).
      sql.exec(
        `INSERT INTO mcp_grants (user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (?, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://ruang.example/mcp', 'mcp:read', ?, ?, 1000, 2000, 3000, NULL, 1500)`,
        userId, 'a'.repeat(64), 'b'.repeat(64),
      )
      const grantBefore = sql.exec<Record<string, SqlStorageValue>>('SELECT * FROM mcp_grants').toArray()

      // Custom content type + schema revision.
      const produkDef = JSON.stringify({
        formatVersion: 1,
        id: 'produk',
        label: 'Produk',
        titleField: 'nama',
        fields: [{ name: 'nama', type: 'text', label: 'Nama', required: true, public: true }],
      })
      sql.exec('INSERT INTO cms_types (id, schema_version, created_at, updated_at) VALUES (?, 1, ?, ?)', 'produk', now, now)
      sql.exec('INSERT INTO cms_schema_revisions (type_id, version, definition, created_by, created_at) VALUES (?, 1, ?, ?, ?)', 'produk', produkDef, userId, now)

      // Entries across built-in and custom types (published, draft, hierarchical child).
      sql.exec(
        `INSERT INTO cms_entries (type_id, revision, slug, parent_id, published_revision, published_slug, published_parent_id, published_at, created_at, updated_at)
         VALUES ('artikel', 1, 'cerita-pertama', NULL, 1, 'cerita-pertama', NULL, ?, ?, ?)`,
        now, now, now,
      )
      const artikelId = sql.exec<{ id: number }>("SELECT id FROM cms_entries WHERE slug = 'cerita-pertama'").one().id
      sql.exec(
        "INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, parent_id, data, action, created_by, created_at) VALUES (?, 1, 1, 'cerita-pertama', NULL, ?, 'save', ?, ?)",
        artikelId, JSON.stringify({ judul: 'Cerita Pertama', isi: 'Isi artikel.' }), userId, now,
      )

      sql.exec(
        `INSERT INTO cms_entries (type_id, revision, slug, parent_id, published_revision, published_slug, published_parent_id, published_at, created_at, updated_at)
         VALUES ('halaman', 1, 'tentang', NULL, 1, 'tentang', NULL, ?, ?, ?)`,
        now, now, now,
      )
      const parentId = sql.exec<{ id: number }>("SELECT id FROM cms_entries WHERE slug = 'tentang'").one().id
      sql.exec(
        "INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, parent_id, data, action, created_by, created_at) VALUES (?, 1, 1, 'tentang', NULL, ?, 'save', ?, ?)",
        parentId, JSON.stringify({ judul: 'Tentang', isi: 'Tentang kami.' }), userId, now,
      )

      sql.exec(
        `INSERT INTO cms_entries (type_id, revision, slug, parent_id, published_revision, published_slug, published_parent_id, published_at, created_at, updated_at)
         VALUES ('halaman', 1, 'tim', ?, NULL, NULL, NULL, NULL, ?, ?)`,
        parentId, now, now,
      )
      const childId = sql.exec<{ id: number }>("SELECT id FROM cms_entries WHERE slug = 'tim'").one().id
      sql.exec(
        "INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, parent_id, data, action, created_by, created_at) VALUES (?, 1, 1, 'tim', ?, ?, 'migrate', ?, ?)",
        childId, parentId, JSON.stringify({ judul: 'Tim', isi: 'Draf tim.' }), userId, now,
      )

      sql.exec(
        `INSERT INTO cms_entries (type_id, revision, slug, parent_id, published_revision, published_slug, published_parent_id, published_at, created_at, updated_at)
         VALUES ('produk', 1, 'kopi-gayo', NULL, 1, 'kopi-gayo', NULL, ?, ?, ?)`,
        now, now, now,
      )
      const produkEntryId = sql.exec<{ id: number }>("SELECT id FROM cms_entries WHERE slug = 'kopi-gayo'").one().id
      sql.exec(
        "INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, parent_id, data, action, created_by, created_at) VALUES (?, 1, 1, 'kopi-gayo', NULL, ?, 'save', ?, ?)",
        produkEntryId, JSON.stringify({ nama: 'Kopi Gayo' }), userId, now,
      )

      // Media metadata.
      sql.exec(
        "INSERT INTO cms_media (object_key, file_name, content_type, size, created_by, created_at) VALUES ('media/kopi.png', 'kopi.png', 'image/png', 1024, ?, ?)",
        userId, now,
      )

      // Custom template + revision + binding.
      sql.exec(
        "INSERT INTO cms_templates (id, type_id, view, revision, published_revision, published_at, created_at, updated_at) VALUES ('produk-detail', 'produk', 'detail', 1, 1, ?, ?, ?)",
        now, now, now,
      )
      sql.exec(
        "INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES ('produk-detail', 1, ?, 'save', ?, ?)",
        JSON.stringify({ type: 'section', children: [{ type: 'heading', props: { level: 1 }, bind: { text: 'entry.nama' } }] }), userId, now,
      )
      sql.exec(
        "INSERT INTO cms_bindings (pattern, template_id, created_by, created_at) VALUES ('/katalog/:slug', 'produk-detail', ?, ?)",
        userId, now,
      )

      // Schema migration draft + revision.
      sql.exec(
        "INSERT INTO cms_migrations (type_id, revision, base_schema_version, activated_schema_version, activated_at, created_at, updated_at) VALUES ('produk', 1, 1, NULL, NULL, ?, ?)",
        now, now,
      )
      const migrationId = sql.exec<{ id: number }>("SELECT id FROM cms_migrations WHERE type_id = 'produk'").one().id
      sql.exec(
        "INSERT INTO cms_migration_revisions (migration_id, revision, document, created_by, created_at) VALUES (?, 1, ?, ?, ?)",
        migrationId, JSON.stringify({ formatVersion: 1, type: 'produk', baseSchemaVersion: 1 }), userId, now,
      )

      const before = snapshot(sql)

      // Apply the new migrations just like Worker startup does.
      applyMigrations(storage)

      const after = snapshot(sql)
      const grantAfter = sql.exec<Record<string, SqlStorageValue>>('SELECT * FROM mcp_grants').toArray()
      const afterMigrations = recorded(sql)
      const newTables = ['auth_verified_emails', 'auth_google_waiting', 'mail_outbox', 'mcp_native_clients'].map(name => ({
        name,
        exists: hasTable(sql, name),
        count: sql.exec<{ count: number }>(`SELECT count(*) AS count FROM ${name}`).one().count,
      }))

      return { before, after, grantBefore, grantAfter, afterMigrations, newTables }
    })

    expect([...result.afterMigrations].sort()).toEqual(migrations.map(migration => migration.name).sort())
    expect(result.afterMigrations.slice(-ADDED_SINCE_0_2_1.length)).toEqual(ADDED_SINCE_0_2_1)
    expect(result.after).toEqual(result.before)
    expect(result.grantAfter).toEqual(result.grantBefore.map(row => ({ ...row, name: '' })))
    expect(result.newTables).toEqual([
      { name: 'auth_verified_emails', exists: true, count: 0 },
      { name: 'auth_google_waiting', exists: true, count: 0 },
      { name: 'mail_outbox', exists: true, count: 0 },
      { name: 'mcp_native_clients', exists: true, count: 0 },
    ])
  })
})

// Upgrade from cms/v0.2.3, whose CMS schema ends at cms_0011: rewinds a fresh database to it, fills entries the way
// that version wrote them, applies the later migrations, and checks what they derive from the old rows.
describe('upgrade from cms/v0.2.3', () => {
  const ADDED = ['cms_0012_publication_date', 'cms_0013_references', 'cms_0014_media_library', 'cms_0016_site', 'cms_0017_seo', 'cms_0018_category_pages', 'cms_0019_redirects', 'cms_0020_standard_pages']
  const published = '2026-05-01T03:00:00.000Z'

  const rewind = (sql: SqlStorage) => {
    sql.exec('DROP TABLE cms_standard_templates')
    sql.exec('DROP TABLE cms_page_redirects')
    sql.exec('DROP TABLE cms_site')
    sql.exec('DROP TABLE cms_redirects')
    sql.exec("DELETE FROM cms_bindings WHERE template_id = 'kategori-detail'")
    sql.exec("DELETE FROM cms_template_revisions WHERE template_id = 'kategori-detail'")
    sql.exec("DELETE FROM cms_templates WHERE id = 'kategori-detail'")
    sql.exec('ALTER TABLE cms_entry_revisions DROP COLUMN seo')
    sql.exec('DROP TRIGGER cms_media_added')
    sql.exec('DROP TRIGGER cms_media_removed')
    sql.exec('DROP TABLE cms_media_total')
    sql.exec('DROP INDEX cms_media_created')
    sql.exec('DROP TABLE cms_references')
    sql.exec('DROP INDEX cms_entries_public_date')
    sql.exec('ALTER TABLE cms_entries DROP COLUMN first_published_at')
    sql.exec(`DELETE FROM _migrations WHERE name IN (${ADDED.map(() => '?').join(', ')})`, ...ADDED)
  }

  /** An entry as 0.2.3 stored it: `live` is the published data, `draft` a newer draft on top of it. */
  const addEntry = (sql: SqlStorage, type: string, slug: string, draft: object, live: object | null) => {
    const revision = live ? 2 : 1
    const { id } = sql.exec<{ id: number }>(
      `INSERT INTO cms_entries (type_id, revision, slug, published_revision, published_slug, published_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      type, revision, slug, live ? 1 : null, live ? slug : null, live ? published : null, published, published,
    ).one()
    const add = (number: number, data: object) => sql.exec(
      "INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at) VALUES (?, ?, 1, ?, ?, 'save', ?)",
      id, number, slug, JSON.stringify(data), published)
    if (live) add(1, live)
    add(revision, draft)
    return id
  }

  const upgrade = (seed: (sql: SqlStorage) => void) => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
    const sql = state.storage.sql
    rewind(sql)
    seed(sql)
    applyMigrations(state.storage)
    return {
      entries: sql.exec('SELECT slug, published_at, first_published_at FROM cms_entries ORDER BY id').toArray(),
      migrations: recorded(sql),
      references: sql.exec<{ row: string }>(
        `SELECT printf('%d %s %s %s %d %d', entry_id, side, field, target_kind, target_id, public) AS row FROM cms_references ORDER BY row`,
      ).toArray().map(found => found.row),
    }
  })

  it('dates published entries by their publication and leaves drafts undated', async () => {
    const result = await upgrade((sql) => {
      addEntry(sql, 'artikel', 'terbit', { judul: 'Terbit', isi: 'x' }, { judul: 'Terbit', isi: 'x' })
      addEntry(sql, 'artikel', 'draf', { judul: 'Draf', isi: 'x' }, null)
    })
    expect(result.entries).toEqual([
      { slug: 'terbit', published_at: published, first_published_at: published },
      { slug: 'draf', published_at: null, first_published_at: null },
    ])
    expect([...result.migrations].sort()).toEqual(migrations.map(migration => migration.name).sort())
  })

  it('backfills the references of draft and published revisions, public by the active definition', async () => {
    const ids: Record<string, number> = {}
    const result = await upgrade((sql) => {
      // A custom type with a private image, and values that are not references.
      sql.exec("INSERT INTO cms_types (id, schema_version, created_at, updated_at) VALUES ('produk', 2, ?, ?)", published, published)
      const definition = (scanPublic: boolean) => JSON.stringify({
        formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama', fields: [
          { name: 'nama', type: 'text', label: 'Nama' },
          { name: 'harga', type: 'integer', label: 'Harga', public: true },
          { name: 'foto', type: 'image', label: 'Foto', public: true },
          { name: 'scan', type: 'image', label: 'Scan', ...(scanPublic ? { public: true } : {}) },
        ],
      })
      // Version 1 showed the scan; the active version 2 does not.
      for (const version of [1, 2]) sql.exec('INSERT INTO cms_schema_revisions (type_id, version, definition, created_at) VALUES (?, ?, ?, ?)', 'produk', version, definition(version === 1), published)
      ids.kopi = addEntry(sql, 'produk', 'kopi', { nama: 'Kopi', harga: 5, foto: 2, scan: 3 }, { nama: 'Kopi', foto: 1, scan: 3 })
      ids.artikel = addEntry(sql, 'artikel', 'cerita', { judul: 'Cerita', isi: 'x', kategori: 7, sampul: 4 }, null)
    })
    expect(result.references).toEqual([
      `${ids.kopi} draft foto media 2 1`,
      `${ids.kopi} draft scan media 3 0`,
      `${ids.kopi} published foto media 1 1`,
      `${ids.kopi} published scan media 3 0`,
      `${ids.artikel} draft kategori entry 7 1`,
      `${ids.artikel} draft sampul media 4 1`,
    ].sort())
  })

  it('counts the media records it finds, and keeps counting', async () => {
    const totals = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
      const sql = state.storage.sql
      const add = (key: string) => sql.exec(
        "INSERT INTO cms_media (object_key, file_name, content_type, size, created_at) VALUES (?, 'a.png', 'image/png', 1, ?)", key, published)
      const total = () => sql.exec<{ total: number }>('SELECT total FROM cms_media_total').one().total
      rewind(sql)
      add('media/a')
      add('media/b')
      applyMigrations(state.storage)
      const upgraded = total()
      add('media/c')
      sql.exec("DELETE FROM cms_media WHERE object_key = 'media/a'")
      sql.exec("DELETE FROM cms_media WHERE object_key = 'media/b'")
      return [upgraded, total()]
    })
    expect(totals).toEqual([2, 1])
  })
})

// Upgrade from cms/v0.5.0, whose CMS schema ends at cms_0019.
describe('upgrade from cms/v0.5.0', () => {
  it('marks only the shipped templates nobody changed as Ruang’s, and changes no template or route', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
      const sql = state.storage.sql
      sql.exec('DROP TABLE cms_standard_templates')
      sql.exec('DROP TABLE cms_page_redirects')
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0020_standard_pages'")
      // The article page the owner changed and published, and a detail draft changed but not published.
      sql.exec(`INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_at) VALUES ('artikel-detail', 2, '{"type":"section"}', 'save', '2026-05-01')`)
      sql.exec("UPDATE cms_templates SET revision = 2, published_revision = 2 WHERE id = 'artikel-detail'")
      sql.exec(`INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_at) VALUES ('halaman-detail', 2, '{"type":"section"}', 'save', '2026-05-01')`)
      sql.exec("UPDATE cms_templates SET revision = 2 WHERE id = 'halaman-detail'")
      const state_ = () => JSON.stringify([
        sql.exec('SELECT id, revision, published_revision FROM cms_templates ORDER BY id').toArray(),
        sql.exec('SELECT pattern, template_id FROM cms_bindings ORDER BY pattern').toArray(),
        sql.exec('SELECT id, schema_version FROM cms_types ORDER BY id').toArray(),
      ])
      const before = state_()
      applyMigrations(state.storage)
      return {
        same: state_() === before,
        marked: sql.exec<{ template_id: string }>('SELECT template_id FROM cms_standard_templates ORDER BY template_id').toArray().map(row => row.template_id),
      }
    })
    expect(result).toEqual({ same: true, marked: ['artikel-daftar', 'kategori-detail'] })
  })
})
