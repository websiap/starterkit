import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mail_0001_outbox',
  'mcp_0003_native_clients',
  'mcp_0004_token_names',
] as const

const V010_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'backup_0001_export_codes',
  '0002_notes',
  '0004_settings',
  'blog_0001_posts',
  'blog_0002_media',
  'blog_0003_pages',
  'blog_0004_search',
  'brand_0001_assets',
  'mcp_0001_grants',
  'mcp_0002_oauth',
] as const

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const rows = (sql: SqlStorage, table: string, orderBy = 'id') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from blog/v0.1.0', () => {
  it('keeps every blog, account, settings, and MCP grant row when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql

      // Rewind a fresh database to the exact schema created by blog/v0.1.0.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('DROP TABLE mail_outbox')
      sql.exec('DROP TABLE mcp_native_clients')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      expect(beforeMigrations).toEqual(V010_MIGRATIONS)

      // Populate an account, settings, main blog tables, and an existing MCP grant.
      sql.exec(
        "INSERT INTO users (username, password_hash, role, must_change_password, active, created_at, display_name) VALUES ('admin', 'pbkdf2$hash', 'admin', 0, 1, '2026-12-01T00:00:00.000Z', 'Penulis Utama')",
      )
      const userId = sql.exec<{ id: number }>("SELECT id FROM users WHERE username = 'admin'").one().id

      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Catatan Kopi\"', '2026-12-02T00:00:00.000Z', ?)",
        userId,
      )
      sql.exec(
        "INSERT INTO blog_categories (name, slug, description) VALUES ('Resep', 'resep', 'Catatan seduh kopi')",
      )
      const categoryId = sql.exec<{ id: number }>("SELECT id FROM blog_categories WHERE slug = 'resep'").one().id

      sql.exec("INSERT INTO blog_tags (name, slug) VALUES ('Gayo', 'gayo')")
      const tagId = sql.exec<{ id: number }>("SELECT id FROM blog_tags WHERE slug = 'gayo'").one().id

      sql.exec(
        "INSERT INTO blog_media (object_key, file_name, content_type, size, alt, created_by, created_at) VALUES ('media/kopi.png', 'kopi.png', 'image/png', 1024, 'Secangkir kopi', ?, '2026-12-03T00:00:00.000Z')",
        userId,
      )
      const mediaId = sql.exec<{ id: number }>("SELECT id FROM blog_media WHERE object_key = 'media/kopi.png'").one().id

      sql.exec(
        `INSERT INTO blog_posts (title, slug, excerpt, body, summary, reading_minutes, cover_id, cover_alt, category_id, status, published_at, created_at, updated_at)
         VALUES ('Kopi Gayo Pagi', 'kopi-gayo-pagi', 'Seduhan pagi', 'Menyeduh kopi gayo dari Takengon.', 'Menyeduh kopi gayo dari Takengon.', 2, ?, 'Secangkir kopi', ?, 'published', '2026-12-04T08:00:00.000Z', '2026-12-04T07:00:00.000Z', '2026-12-04T08:00:00.000Z')`,
        mediaId,
        categoryId,
      )
      const publishedId = sql.exec<{ id: number }>("SELECT id FROM blog_posts WHERE slug = 'kopi-gayo-pagi'").one().id

      sql.exec(
        `INSERT INTO blog_posts (title, slug, excerpt, body, summary, reading_minutes, status, created_at, updated_at)
         VALUES ('Draf Teh Sore', 'draf-teh-sore', '', 'Catatan teh melati.', 'Catatan teh melati.', 1, 'draft', '2026-12-05T07:00:00.000Z', '2026-12-05T07:00:00.000Z')`,
      )
      sql.exec('INSERT INTO blog_post_tags (post_id, tag_id, position) VALUES (?, ?, 0)', publishedId, tagId)
      sql.exec("INSERT INTO blog_media_uses (media_id, owner, owner_id) VALUES (?, 'post', ?)", mediaId, publishedId)

      sql.exec(
        `INSERT INTO blog_pages (title, slug, body, status, menu_order, published_at, created_at, updated_at)
         VALUES ('Tentang', 'tentang', 'Halaman tentang penulis.', 'published', 1, '2026-12-04T09:00:00.000Z', '2026-12-04T09:00:00.000Z', '2026-12-04T09:00:00.000Z')`,
      )

      const now = Date.now()
      const fp = 'a'.repeat(64)
      sql.exec(
        `INSERT INTO mcp_grants (user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, last_refreshed_at)
         VALUES (?, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://blog.example.com/mcp', 'mcp:read mcp:write', ?, ?, ?, ?, ?, ?)`,
        userId,
        fp,
        fp,
        now,
        now + 60_000,
        now + 120_000,
        now,
      )

      const before = {
        users: rows(sql, 'users'),
        settings: rows(sql, 'settings', 'key'),
        categories: rows(sql, 'blog_categories'),
        tags: rows(sql, 'blog_tags'),
        posts: rows(sql, 'blog_posts'),
        postTags: rows(sql, 'blog_post_tags', 'post_id, tag_id'),
        media: rows(sql, 'blog_media'),
        mediaUses: rows(sql, 'blog_media_uses', 'media_id, owner, owner_id'),
        pages: rows(sql, 'blog_pages'),
        grants: rows(sql, 'mcp_grants'),
      }

      // Apply the new migrations from 0.1.0 -> 0.1.1, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const ftsMatches = sql
        .exec<{ rowid: number }>("SELECT rowid FROM blog_search WHERE blog_search MATCH 'takengon'")
        .toArray()
        .map(row => row.rowid)

      return {
        before,
        after: {
          users: rows(sql, 'users'),
          settings: rows(sql, 'settings', 'key'),
          categories: rows(sql, 'blog_categories'),
          tags: rows(sql, 'blog_tags'),
          posts: rows(sql, 'blog_posts'),
          postTags: rows(sql, 'blog_post_tags', 'post_id, tag_id'),
          media: rows(sql, 'blog_media'),
          mediaUses: rows(sql, 'blog_media_uses', 'media_id, owner, owner_id'),
          pages: rows(sql, 'blog_pages'),
          grants: rows(sql, 'mcp_grants'),
        },
        afterMigrations,
        newTables: {
          auth_verified_emails: hasTable(sql, 'auth_verified_emails'),
          auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
          mail_outbox: hasTable(sql, 'mail_outbox'),
          mcp_native_clients: hasTable(sql, 'mcp_native_clients'),
        },
        publishedId,
        ftsMatches,
      }
    })

    expect([...result.afterMigrations].sort()).toEqual(migrations.map(m => m.name).sort())
    expect(result.afterMigrations.slice(0, V010_MIGRATIONS.length)).toEqual(V010_MIGRATIONS)
    expect(result.afterMigrations.slice(V010_MIGRATIONS.length).sort()).toEqual([...NEW_MIGRATIONS].sort())
    expect(result.after.users).toEqual(result.before.users)
    expect(result.after.settings).toEqual(result.before.settings)
    expect(result.after.categories).toEqual(result.before.categories)
    expect(result.after.tags).toEqual(result.before.tags)
    expect(result.after.posts).toEqual(result.before.posts)
    expect(result.after.postTags).toEqual(result.before.postTags)
    expect(result.after.media).toEqual(result.before.media)
    expect(result.after.mediaUses).toEqual(result.before.mediaUses)
    expect(result.after.pages).toEqual(result.before.pages)
    expect(result.after.grants).toEqual(result.before.grants.map(grant => ({ ...grant, name: '' })))
    expect(result.ftsMatches).toEqual([result.publishedId])
    expect(result.newTables).toEqual({
      auth_verified_emails: true,
      auth_google_waiting: true,
      mail_outbox: true,
      mcp_native_clients: true,
    })
  })
})
