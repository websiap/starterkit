// Upgrade check: rewinds a fresh database to the exact schema of memokit/v0.1.7, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters), and every memokit table that keeps data, applies
// the migrations added for 0.1.8, and proves every old row stays intact and old MCP tokens, API keys, and search work.
import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN } from '../../../tests/helpers'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { CLAUDE_CODE_CLIENT_ID, CLIENT_PRESETS, CODEX_CLIENT_ID } from '@/features/mcp/clients'
import { configFingerprint, newToken, sha256Hex, tokenHash, userFingerprint } from '@/features/mcp/tokens'
import { normalize, sha256 } from './contract'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V017_MIGRATIONS = [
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
  'memokit_0001_core',
  'memokit_0002_docs',
  'memokit_0003_edges',
  'memokit_0004_ops',
  '0002_notes',
  '0004_settings',
] as const

// Every table that keeps data across memokit and enabled starter plugins (including mcp_grants/tokens and memokit's
// operational tables that backups omit). Excludes short-lived auth/backup/mcp flow tables, FTS5 virtual/shadow tables
// (checked via queries), and disabled plugins' tables (mail_outbox, notes).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'mcp_access_tokens', orderBy: 'token_hash' },
  { name: 'mcp_refresh_tokens', orderBy: 'token_hash' },
  { name: 'mk_spaces', orderBy: 'id' },
  { name: 'mk_memories', orderBy: 'id' },
  { name: 'mk_tombstones', orderBy: 'id' },
  { name: 'mk_vectors', orderBy: 'vector_id' },
  { name: 'mk_vector_deletes', orderBy: 'vector_id' },
  { name: 'mk_documents', orderBy: 'id' },
  { name: 'mk_doc_chunks', orderBy: 'id' },
  { name: 'mk_doc_links', orderBy: 'memory_id, doc_id' },
  { name: 'mk_edges', orderBy: 'id' },
  { name: 'mk_api_keys', orderBy: 'id' },
  { name: 'mk_maintenance_runs', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const memokitTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'mk_%' AND name NOT LIKE '%_fts%' ORDER BY name",
  ).toArray().map(row => row.name)

const rows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const CLAUDE = CLIENT_PRESETS.find(preset => preset.id === 'claude')!.clientId
const BASE_URL = 'https://app.example.com'

describe('upgrade from memokit/v0.1.7 to 0.1.8', () => {
  it('keeps every row, MCP connection, API key, and search working across migrations', async () => {
    const now = Date.now()
    const iso = '2026-12-20T08:00:00.000Z'
    const oauthAccess = newToken('at')
    const oauthRefresh = newToken('rt')
    const manualAccess = newToken('at')
    const claudeCodeAccess = newToken('at')
    const codexAccess = newToken('at')
    const apiKey = `mk_live_${'a'.repeat(64)}`
    const memberHash = 'pbkdf2-member-placeholder'
    const binding = JSON.stringify([BASE_URL, ['claude', 'coding-agent']])

    const [
      oauthAccessHash,
      oauthRefreshHash,
      manualAccessHash,
      claudeCodeAccessHash,
      codexAccessHash,
      apiKeyHash,
      configFp,
      memberFp,
      recoveryHash,
      memOldHash,
      memNewHash,
      tombHash,
      vecHash,
    ] = await Promise.all([
      tokenHash(oauthAccess, 'at'),
      tokenHash(oauthRefresh, 'rt'),
      tokenHash(manualAccess, 'at'),
      tokenHash(claudeCodeAccess, 'at'),
      tokenHash(codexAccess, 'at'),
      sha256(apiKey),
      configFingerprint(binding),
      userFingerprint(memberHash, 'member'),
      sha256Hex('used-recovery-code'),
      sha256(normalize('Rapat mingguan hari Senin pukul 09.00')),
      sha256(normalize('Rapat mingguan pindah ke Selasa [[panduan-tim]]')),
      sha256(normalize('Catatan keliru lama')),
      sha256('chunk-content'),
    ])

    const result = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      const { storage } = state
      const { sql } = storage

      // Rewind a fresh database to the exact schema of memokit/v0.1.7.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      sql.exec("DELETE FROM _migrations WHERE name = 'mcp_0004_token_names'")

      const beforeMigrations = recorded(sql)
      const beforeGrantColumns = columnNames(sql, 'mcp_grants')
      const memokitTables = memokitTablesIn(sql)

      // Accounts (admin, active member with password, Google-only member, waiting Google member).
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'owner', 'pbkdf2-admin-placeholder', 'admin', 0, 1, ?, 'Pemilik', '', 1, 'owner@example.test'),
                (2, 'alice', ?, 'member', 0, 1, ?, 'Alice', 'https://lh3.googleusercontent.com/a/alice', 0, 'alice@example.test'),
                (3, 'budi', 'google-only', 'member', 0, 1, ?, 'Budi', '', 0, 'budi@example.test')`,
        iso, memberHash, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-budi', 3)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', recoveryHash, now - 60_000)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('budi@example.test', 3, 1)")
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (4, 'waiting-citra', 'google-only', 'member', 0, 1, ?, 'Citra', '', 0, 'citra@example.test')`,
        iso,
      )
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('citra@example.test', 4)")

      // Settings (site, memokit, and MCP enabled so old tokens authenticate after upgrade).
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
          ('site.title', '"Memokit Uji"', ?, 1),
          ('memokit.privacyMode', '"mask"', ?, 1),
          ('memokit.semanticSearch', 'false', ?, 1),
          ('mcp.enabled', 'true', ?, 1),
          ('mcp.baseUrl', ?, ?, 1),
          ('mcp.allowedClients', '["claude","coding-agent"]', ?, 1)`,
        iso, iso, iso, iso, JSON.stringify(BASE_URL), iso, iso,
      )

      // Brand asset.
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo', 'image/png', X'89504E470D0A1A0A', 1)",
      )

      // MCP grants in the exact v0.1.7 schema (no `name` column): OAuth Claude, manual token, Claude Code, Codex.
      const expires = now + 10 * 86_400_000
      const idle = now + 5 * 86_400_000
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 2, ?, ?, 'mcp:read mcp:write', ?, ?, ?, ?, ?, NULL, ?),
                (2, 2, 'mcp-manual', ?, 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (3, 2, ?, ?, 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (4, 2, ?, ?, 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        CLAUDE, `${BASE_URL}/mcp`, configFp, memberFp, now - 86_400_000, idle, expires, now - 3600_000,
        `${BASE_URL}/mcp`, configFp, memberFp, now - 86_400_000, expires, expires, now - 86_400_000,
        CLAUDE_CODE_CLIENT_ID, `${BASE_URL}/mcp`, configFp, memberFp, now - 86_400_000, idle, expires, now - 3600_000,
        CODEX_CLIENT_ID, `${BASE_URL}/mcp`, configFp, memberFp, now - 86_400_000, idle, expires, now - 3600_000,
      )
      sql.exec(
        `INSERT INTO mcp_access_tokens (token_hash, grant_id, expires_at) VALUES (?, 1, ?), (?, 2, ?), (?, 3, ?), (?, 4, ?)`,
        oauthAccessHash!, now + 600_000,
        manualAccessHash!, expires,
        claudeCodeAccessHash!, now + 600_000,
        codexAccessHash!, now + 600_000,
      )
      sql.exec(
        'INSERT INTO mcp_refresh_tokens (token_hash, grant_id, consumed_at, expires_at) VALUES (?, 1, NULL, ?)',
        oauthRefreshHash!, idle,
      )

      // Every Memokit table that keeps data.
      sql.exec(
        "INSERT INTO mk_spaces (id, user_id, slug, title, description, created_at, updated_at) VALUES (1, 2, 'kerja', 'Kerja', 'Catatan pekerjaan', ?, ?)",
        iso, iso,
      )
      sql.exec(
        `INSERT INTO mk_documents (id, user_id, space_id, slug, title, content, created_at, updated_at)
         VALUES (1, 2, 1, 'panduan-tim', 'Panduan Tim', '# Jadwal\nRapat mingguan diadakan hari Selasa pagi.', ?, ?)`,
        iso, iso,
      )
      sql.exec(
        `INSERT INTO mk_doc_chunks (id, doc_id, user_id, seq, heading, content, created_at)
         VALUES (1, 1, 2, 0, 'Jadwal', 'Rapat mingguan diadakan hari Selasa pagi.', ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO mk_memories (id, user_id, space_id, content, normalized_hash, memory_type, tags_json, entities_json, source, author, author_kind, importance, decay_score, pinned, access_count, last_accessed_at, valid_from, valid_to, superseded_by, created_at, updated_at)
         VALUES (1, 2, 1, 'Rapat mingguan hari Senin pukul 09.00', ?, 'fact', '["rapat"]', '["Tim"]', 'catatan', 'Alice', 'human', 0.6, 0.5, 0, 1, ?, ?, ?, 2, ?, ?),
                (2, 2, 1, 'Rapat mingguan pindah ke Selasa [[panduan-tim]]', ?, 'decision', '["rapat","jadwal"]', '["Tim"]', 'web', 'Alice', 'human', 0.9, 0.8, 1, 2, ?, ?, NULL, NULL, ?, ?)`,
        memOldHash, iso, iso, '2026-12-21T08:00:00.000Z', iso, iso,
        memNewHash, iso, '2026-12-21T08:00:00.000Z', iso, iso,
      )
      sql.exec('INSERT INTO mk_doc_links (user_id, memory_id, doc_id) VALUES (2, 2, 1)')
      sql.exec(
        `INSERT INTO mk_edges (id, user_id, from_id, to_id, relation, weight, created_at)
         VALUES (1, 2, 2, 1, 'supersedes', 1.0, ?)`,
        iso,
      )
      sql.exec(
        `INSERT INTO mk_tombstones (id, user_id, normalized_hash, preview, reason, created_at)
         VALUES (1, 2, ?, 'Catatan keliru lama', 'wrong', ?)`,
        tombHash, iso,
      )
      sql.exec(
        `INSERT INTO mk_vectors (vector_id, user_id, space_id, entity_type, entity_id, content_hash, indexed_at)
         VALUES ('c:1', 2, 1, 'chunk', 1, ?, ?)`,
        vecHash, now - 3600_000,
      )
      sql.exec('INSERT INTO mk_vector_deletes (vector_id, queued_at, user_id) VALUES (?, ?, 2)', 'm:99', now - 3600_000)
      sql.exec(
        `INSERT INTO mk_api_keys (id, user_id, name, key_prefix, key_hash, scope, last_used_at, revoked_at, created_at)
         VALUES (1, 2, 'Skrip lama', 'mk_live_aaaa', ?, 'read', NULL, NULL, ?)`,
        apiKeyHash, iso,
      )
      sql.exec(
        `INSERT INTO mk_maintenance_runs (id, user_id, kind, status, summary_json, started_at, finished_at)
         VALUES (1, 2, 'vector_sync', 'ok', '{"upserted":1,"deleted":0,"pending":0}', ?, ?)`,
        iso, iso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const ftsBefore = {
        memories: sql.exec<{ rowid: number }>("SELECT rowid FROM mk_memories_fts WHERE mk_memories_fts MATCH '\"Selasa\"' ORDER BY rowid").toArray(),
        chunks: sql.exec<{ rowid: number }>("SELECT rowid FROM mk_doc_chunks_fts WHERE mk_doc_chunks_fts MATCH '\"Selasa\"' ORDER BY rowid").toArray(),
      }

      // Apply the new migrations from 0.1.7 -> 0.1.8, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const afterGrantColumns = columnNames(sql, 'mcp_grants')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const ftsAfter = {
        memories: sql.exec<{ rowid: number }>("SELECT rowid FROM mk_memories_fts WHERE mk_memories_fts MATCH '\"Selasa\"' ORDER BY rowid").toArray(),
        chunks: sql.exec<{ rowid: number }>("SELECT rowid FROM mk_doc_chunks_fts WHERE mk_doc_chunks_fts MATCH '\"Selasa\"' ORDER BY rowid").toArray(),
      }

      return { beforeMigrations, afterMigrations, beforeGrantColumns, afterGrantColumns, memokitTables, before, after, ftsBefore, ftsAfter }
    })

    // Ensure SEEDED_TABLES covers every non-FTS mk_* table in the database.
    expect(result.memokitTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('mk_')).sort(),
    )

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V017_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V017_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    expect(result.beforeGrantColumns).not.toContain('name')
    expect(result.afterGrantColumns).toContain('name')

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.ftsAfter).toEqual(result.ftsBefore)
    expect(result.ftsAfter.memories).toEqual([{ rowid: 2 }])
    expect(result.ftsAfter.chunks).toEqual([{ rowid: 1 }])

    // Real RPC and Worker checks after upgrade: old OAuth, manual, Claude Code, and Codex tokens still authenticate.
    const db = database(env)
    for (const token of [oauthAccess, manualAccess, claudeCodeAccess, codexAccess]) {
      expect(await db.mcpAuthenticate(token)).toMatchObject({ ok: true, user: { id: 2, username: 'alice' } })
    }
    const connections = await db.mcpListConnections(2)
    expect(connections.map(item => ({ id: item.id, client: item.client, manual: item.manual }))).toEqual([
      { id: 4, client: 'Codex', manual: false },
      { id: 3, client: 'Claude Code', manual: false },
      { id: 2, client: 'Token akses', manual: true },
      { id: 1, client: 'Claude', manual: false },
    ])

    // Old MCP OAuth token can still call memokit.search over the real Worker transport.
    const mcpReply = await exports.default.fetch(new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-11-25',
        Authorization: `Bearer ${oauthAccess}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'memokit.search', arguments: { query: 'Selasa' } } }),
    }))
    expect(mcpReply.status).toBe(200)
    const body = await mcpReply.json<{ result?: { isError?: boolean; structuredContent?: { result: string } } }>()
    expect(body.result?.isError).not.toBe(true)
    expect(body.result?.structuredContent?.result).toContain('Rapat mingguan pindah ke Selasa [[panduan-tim]]')
    expect(body.result?.structuredContent?.result).toContain('Rapat mingguan diadakan hari Selasa pagi.')

    // Old API key still works on /api/v1/memokit/memories and /api/v1/memokit/search.
    const apiList = await exports.default.fetch(new Request(`${ORIGIN}/api/v1/memokit/memories`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    }))
    expect(apiList.status).toBe(200)
    expect(await apiList.json<{ total: number; items: { id: number }[] }>()).toMatchObject({ total: 1, items: [{ id: 2 }] })

    const apiSearch = await exports.default.fetch(new Request(`${ORIGIN}/api/v1/memokit/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query: 'Selasa' }),
    }))
    expect(apiSearch.status).toBe(200)
    expect(await apiSearch.json<{ total: number }>()).toMatchObject({ total: 2 })
  })
})
