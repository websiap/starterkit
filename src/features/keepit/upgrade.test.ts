// Upgrade check: rewinds a fresh database to the exact schema of keepit/v0.3.1, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters), and every keepit data table, applies the migration
// added for 0.3.2, and proves every old row and existing access check stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { listConnections } from '@/features/mcp/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { createApiKey, keyUser } from './keys'
import { collaboratorsOf, pendingInvitations } from './sharing'

const NEW_MIGRATIONS = ['mcp_0004_token_names'] as const

const V031_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'keepit_0001_accounts',
  'keepit_0002_bookmarks',
  'keepit_0003_tags',
  'keepit_0004_lists',
  'keepit_0005_user_settings',
  'keepit_0006_jobs',
  'keepit_0007_assets',
  'keepit_0008_search',
  'keepit_0009_articles',
  'keepit_0010_reading_progress',
  'keepit_0011_highlights',
  'keepit_0012_smart_lists',
  'keepit_0013_import',
  'keepit_0014_render',
  'keepit_0015_sharing',
  'keepit_0016_ai',
  'keepit_0017_files_and_vectors',
] as const

// Every table that keeps data in keepit (plus mcp_grants, altered by mcp_0004_token_names).
// Excludes other short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string; select?: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'kp_api_keys', orderBy: 'id' },
  { name: 'kp_bookmarks', orderBy: 'id' },
  { name: 'kp_links', orderBy: 'bookmark_id' },
  { name: 'kp_texts', orderBy: 'bookmark_id' },
  { name: 'kp_tags', orderBy: 'id' },
  { name: 'kp_bookmark_tags', orderBy: 'bookmark_id, tag_id' },
  { name: 'kp_lists', orderBy: 'id' },
  { name: 'kp_list_items', orderBy: 'list_id, bookmark_id' },
  { name: 'kp_user_settings', orderBy: 'user_id' },
  { name: 'kp_jobs', orderBy: 'kind, ref' },
  { name: 'kp_assets', orderBy: 'id' },
  { name: 'kp_search_docs', orderBy: 'id' },
  { name: 'kp_search', orderBy: 'rowid', select: 'rowid, *' },
  { name: 'kp_articles', orderBy: 'bookmark_id' },
  { name: 'kp_reading_progress', orderBy: 'bookmark_id, user_id' },
  { name: 'kp_highlights', orderBy: 'id' },
  { name: 'kp_render_days', orderBy: 'day' },
  { name: 'kp_list_members', orderBy: 'list_id, user_id' },
  { name: 'kp_list_invites', orderBy: 'id' },
  { name: 'kp_prompts', orderBy: 'id' },
  { name: 'kp_ai_days', orderBy: 'day' },
  { name: 'kp_asset_texts', orderBy: 'bookmark_id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const keepitTablesIn = (sql: SqlStorage) => {
  const shadows = new Set(sql.exec<{ name: string }>("SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'shadow'").toArray().map(row => row.name))
  return sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kp_%' ORDER BY name")
    .toArray().map(row => row.name).filter(name => !shadows.has(name))
}

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string, select = '*') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT ${select} FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from keepit/v0.3.1 to 0.3.2', () => {
  it('keeps every account, setting, starter row, and keepit row intact when applying the new migration', async () => {
    const result = await inFreshDb(async storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000
      const iso = '2026-12-30T10:00:00.000Z'
      const day = '2026-12-30'
      const hash = (ch: string) => ch.repeat(64)

      // Rewind a fresh database to the exact schema created by keepit/v0.3.1.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const keepitTables = keepitTablesIn(sql)

      // Starter accounts (login by email), settings, Google identity, recovery code, verified email,
      // waiting Google member (added in 0.3.1), brand asset, and older MCP grants (OAuth + manual).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email, email)
         VALUES (1, 'admin_user', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin Keepit', '', 1, '', 'admin@contoh.id'),
                (2, 'siti_user', 'pbkdf2$siti', 'member', 0, 1, ?, 'Siti Pembaca', '', 1, 'siti@contoh.id', 'siti@contoh.id'),
                (3, 'budi_user', 'pbkdf2$budi', 'member', 0, 1, ?, 'Budi Menunggu', '', 1, '', 'budi@contoh.id')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"Keepit Contoh"', ?, 1),
         ('keepit.ai', 'true', ?, 1),
         ('mcp.enabled', 'true', ?, 1)`,
        iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-siti', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('siti@contoh.id', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('budi@contoh.id', 3)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://keepit.contoh.id/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (2, 1, 'mcp-manual', 'https://keepit.contoh.id/mcp', 'mcp:read mcp:write', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), now, now + 86_400_000, now + 604_800_000, now,
        hash('d'), hash('e'), now, now + 604_800_000, now + 604_800_000, now,
      )

      // Real API key (signed with AUTH_PEPPER) so we can prove phone app auth still works after upgrade.
      const apiKey = await createApiKey(sql, env.AUTH_PEPPER, 1, 'HP pribadi')

      // Bookmarks (link, text, asset), link details, note text, tags, bookmark tags.
      sql.exec(
        `INSERT INTO kp_bookmarks (id, user_id, type, title, note, summary, archived, favourited, source, tagging_status, summarization_status, embedding_status, created_at, modified_at, has_vector)
         VALUES ('bm-link', 1, 'link', 'Artikel Bagus', 'Catatan pribadi', 'Ringkasan singkat.', 0, 1, 'mobile', 'success', 'success', 'success', ?, ?, 1),
                ('bm-text', 1, 'text', 'Catatan Harian', NULL, NULL, 0, 0, 'web', 'success', NULL, NULL, ?, NULL, 0),
                ('bm-asset', 2, 'asset', 'Dokumen PDF', NULL, NULL, 1, 0, 'mobile', 'success', NULL, NULL, ?, NULL, 0)`,
        iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO kp_links (bookmark_id, user_id, url, url_key, title, description, author, publisher, date_published, date_modified, crawl_status, crawled_at, image_url, favicon)
         VALUES ('bm-link', 1, 'https://contoh.id/artikel?ref=1', 'https://contoh.id/artikel', 'Judul Artikel', 'Deskripsi singkat', 'Penulis', 'Contoh', ?, ?, 'success', ?, 'https://contoh.id/gambar.jpg', 'https://contoh.id/favicon.ico')`,
        iso, iso, iso,
      )
      sql.exec(
        "INSERT INTO kp_texts (bookmark_id, text, source_url) VALUES ('bm-text', 'Isi catatan penting untuk nanti.', 'https://contoh.id/catatan')",
      )
      sql.exec(
        `INSERT INTO kp_tags (id, user_id, name) VALUES
         ('tag-1', 1, 'bacaan'),
         ('tag-2', 1, 'penting')`,
      )
      sql.exec(
        `INSERT INTO kp_bookmark_tags (bookmark_id, tag_id, attached_by) VALUES
         ('bm-link', 'tag-1', 'ai'),
         ('bm-link', 'tag-2', 'human')`,
      )

      // Lists (manual + smart), list items, sharing (members + invites).
      sql.exec(
        `INSERT INTO kp_lists (id, user_id, parent_id, name, description, icon, created_at, query) VALUES
         ('list-1', 1, NULL, 'Bacaan Bersama', 'Daftar artikel pilihan', '📚', ?, NULL),
         ('list-2', 1, 'list-1', 'Favorit Cepat', NULL, '⭐', ?, 'is:fav')`,
        iso, iso,
      )
      sql.exec("INSERT INTO kp_list_items (list_id, bookmark_id) VALUES ('list-1', 'bm-link')")
      sql.exec(
        "INSERT INTO kp_list_members (list_id, user_id, role, added_at) VALUES ('list-1', 2, 'editor', ?)",
        iso,
      )
      sql.exec(
        "INSERT INTO kp_list_invites (id, list_id, user_id, role, status, invited_at) VALUES ('inv-1', 'list-1', 3, 'viewer', 'pending', ?)",
        iso,
      )

      // User settings, background job, asset, search index, article, reading progress, highlights.
      sql.exec(
        `INSERT INTO kp_user_settings (user_id, data) VALUES
         (1, '{"timezone":"Asia/Jakarta","autoTaggingEnabled":true}')`,
      )
      sql.exec(
        "INSERT INTO kp_jobs (kind, ref, run_at, attempts) VALUES ('crawl', 'bm-link', ?, 1)",
        now + 60_000,
      )
      sql.exec(
        `INSERT INTO kp_assets (id, user_id, bookmark_id, type, content_type, size, file_name, source_url, created_at)
         VALUES ('asset-1', 2, 'bm-asset', 'bookmarkAsset', 'application/pdf', 2048, 'dokumen.pdf', NULL, ?)`,
        iso,
      )
      sql.exec("INSERT INTO kp_search_docs (id, bookmark_id) VALUES (1, 'bm-link'), (2, 'bm-text')")
      sql.exec(
        `INSERT INTO kp_search (rowid, title, tags, url, body) VALUES
         (1, 'Artikel Bagus Judul Artikel', 'bacaan penting', 'https://contoh.id/artikel?ref=1', 'Catatan pribadi Ringkasan singkat. Deskripsi singkat'),
         (2, 'Catatan Harian', NULL, 'https://contoh.id/catatan', 'Isi catatan penting untuk nanti.')`,
      )
      sql.exec(
        "INSERT INTO kp_articles (bookmark_id, html, text) VALUES ('bm-link', '<p>Isi artikel lengkap.</p>', 'Isi artikel lengkap.')",
      )
      sql.exec(
        "INSERT INTO kp_reading_progress (bookmark_id, user_id, position, anchor, percent, modified_at) VALUES ('bm-link', 1, 120, 'p-2', 45, ?)",
        iso,
      )
      sql.exec(
        `INSERT INTO kp_highlights (id, user_id, bookmark_id, start_offset, end_offset, color, text, prefix, suffix, note, created_at)
         VALUES ('hl-1', 1, 'bm-link', 0, 11, 'yellow', 'Isi artikel', NULL, ' lengkap.', 'Menarik', ?)`,
        iso,
      )

      // Render/AI counters, prompts, extracted asset text.
      sql.exec('INSERT INTO kp_render_days (day, used) VALUES (?, 3)', day)
      sql.exec(
        "INSERT INTO kp_prompts (id, user_id, text, applies_to, enabled) VALUES ('pr-1', 1, 'Gunakan bahasa Indonesia.', 'all_tagging', 1)",
      )
      sql.exec(
        "INSERT INTO kp_ai_days (day, used, exhausted, error) VALUES (?, 12, 0, NULL)",
        day,
      )
      sql.exec(
        "INSERT INTO kp_asset_texts (bookmark_id, text) VALUES ('bm-asset', 'Teks dari dokumen PDF.')",
      )

      const before = Object.fromEntries(
        SEEDED_TABLES.map(({ name, orderBy, select }) => [name, readRows(sql, name, orderBy, select)]),
      )

      // Apply the new migration from 0.3.1 -> 0.3.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(
        SEEDED_TABLES.map(({ name, orderBy, select }) => [name, readRows(sql, name, orderBy, select)]),
      )

      // Verify existing API key, shared list access, pending invitation, and MCP grants keep working.
      const keyOwner = await keyUser(sql, env.AUTH_PEPPER, apiKey.key)
      const collaborators = collaboratorsOf(sql, 1, 'list-1')
      const invites = pendingInvitations(sql, 3)
      const connections = listConnections(sql, 1, now + 1000)

      return {
        beforeMigrations,
        afterMigrations,
        beforeMcpGrantHasName,
        afterMcpGrantHasName,
        keepitTables,
        before,
        after,
        keyOwnerId: keyOwner?.user.id ?? null,
        collaborators,
        invites,
        connections,
      }
    })

    // Ensure every kp_* table (excluding FTS5 shadow tables) is seeded and checked.
    expect(result.keepitTables).toEqual(
      SEEDED_TABLES.filter(table => table.name.startsWith('kp_')).map(table => table.name).sort(),
    )

    expect(result.beforeMcpGrantHasName).toBe(false)
    expect(result.afterMcpGrantHasName).toBe(true)

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V031_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V031_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }

    expect(result.keyOwnerId).toBe(1)
    expect('collaborators' in result.collaborators && result.collaborators.collaborators.map(item => [item.userId, item.role, item.status])).toEqual([
      ['2', 'editor', 'accepted'],
      ['3', 'viewer', 'pending'],
    ])
    expect(result.invites.map(item => [item.id, item.listId, item.role])).toEqual([['inv-1', 'list-1', 'viewer']])
    expect(result.connections.map(item => [item.id, item.client, item.manual])).toEqual([
      [2, 'Token akses', true],
      [1, 'Claude', false],
    ])
  })
})
