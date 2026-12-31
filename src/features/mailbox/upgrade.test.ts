// Upgrade check: rewinds a fresh database to the exact schema of mailbox/v0.1.3, fills accounts, settings (including
// mailbox and mailbox-telegram settings), starter data tables (including mcp_grants, which mcp_0004_token_names alters),
// and every mailbox and mailbox-rules data table, applies the migration added for 0.1.4, and proves every old row stays
// intact and all three plugins still read their old data.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { listRules } from '@/features/mailbox-rules/server'
import { status as telegramStatus, target as telegramTarget } from '@/features/mailbox-telegram/server'
import { encryptSecret } from '@/features/settings/crypto'
import { applyMigrations, migrations } from '@/server/migrations'
import { listAliases, listEmails, listLabels } from './server'

const NEW_MIGRATIONS = [
  'mcp_0004_token_names',
] as const

const V013_MIGRATIONS = [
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
  '0002_notes',
  '0004_settings',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  'mailbox_0001_mailbox',
  'mailbox_0002_shared_inbox',
  'mailbox-rules_0001_rules',
  'mailbox-rules_0002_telegram',
] as const

// Every table that keeps data in mailbox (starter + all three project plugins; mailbox-telegram stores its settings in
// `settings` and has no table of its own), plus mcp_grants which mcp_0004_token_names alters.
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'mailbox_aliases', orderBy: 'id' },
  { name: 'mailbox_emails', orderBy: 'id' },
  { name: 'mailbox_attachments', orderBy: 'id' },
  { name: 'mailbox_labels', orderBy: 'id' },
  { name: 'mailbox_email_labels', orderBy: 'email_id, label_id' },
  { name: 'mailbox_rules', orderBy: 'id' },
]

const EXCLUDED_TABLES = new Set([
  '_migrations',
  'notes',
  'auth_sessions',
  'auth_attempts',
  'auth_google_flows',
  'backup_export_codes',
  'mail_outbox',
  'mcp_access_tokens',
  'mcp_refresh_tokens',
  'mcp_consents',
  'mcp_codes',
  'mcp_native_clients',
  // FTS virtual table and its shadow tables (checked separately below).
  'mailbox_emails_fts',
  'mailbox_emails_fts_data',
  'mailbox_emails_fts_idx',
  'mailbox_emails_fts_content',
  'mailbox_emails_fts_docsize',
  'mailbox_emails_fts_config',
])

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const rows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const userTables = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
    .toArray().map(row => row.name)

function rewindToV013(storage: DurableObjectStorage) {
  const sql = storage.sql
  for (const table of ['mcp_codes', 'mcp_consents', 'mcp_refresh_tokens', 'mcp_access_tokens', 'mcp_native_clients', 'mcp_grants']) {
    sql.exec(`DROP TABLE IF EXISTS ${table}`)
  }
  sql.exec("DELETE FROM _migrations WHERE name LIKE 'mcp\\_%' ESCAPE '\\'")
  applyMigrations(storage, migrations.filter(migration => !NEW_MIGRATIONS.includes(migration.name as typeof NEW_MIGRATIONS[number])))
}

describe('upgrade from mailbox/v0.1.3 to 0.1.4', () => {
  it('keeps accounts, settings, and every mailbox, rules, and Telegram row intact', async () => {
    const token = '123456789:ABCDEFghijklmnopQRSTuvwxyz0123456789'
    const encryptedToken = await encryptSecret(env.SETTINGS_KEY, 'telegram.botToken', token)
    const stub = env.DB.get(env.DB.idFromName('main'))

    const result = await runInDurableObject(stub, async (_, state) => {
      rewindToV013(state.storage)
      const sql = state.storage.sql
      const beforeMigrations = recorded(sql)
      const hadNameColumn = columnNames(sql, 'mcp_grants').includes('name')
      const iso = '2026-12-27T10:00:00.000Z'
      const nowMs = Date.UTC(2026, 11, 27, 10, 0, 0)
      const h = (ch: string) => ch.repeat(64)

      // Starter accounts and auth tables.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'owner', 'hash-owner', 'admin', 0, 1, ?, 'Admin Utama', '', 1, 'admin@contoh.id'),
                (2, 'sari', 'hash-sari', 'member', 0, 1, ?, 'Sari', 'https://lh3.googleusercontent.com/sari', 1, 'sari@example.com'),
                (3, 'budi', 'no-password', 'member', 0, 1, ?, 'Budi', '', 0, '')`,
        iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-sari', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, 1766829600)', h('a'))
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('sari@example.com', 2, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('budi@example.com', 3)")

      // Starter brand asset.
      sql.exec("INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo', 'image/png', X'89504E47', 1)")

      // Starter settings + mailbox settings + all mailbox-telegram settings.
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
          ('site.title', '"Mailbox Kantor"', ?, 1),
          ('mailbox.domain', '"contoh.id"', ?, 1),
          ('mailbox.catchAll', 'true', ?, 1),
          ('mailbox.autoAliasDailyLimit', '50', ?, 1),
          ('mailbox.trashRetentionDays', '30', ?, 1),
          ('telegram.enabled', 'true', ?, 1),
          ('telegram.botToken', ?, ?, 1),
          ('telegram.chatId', '"-1001234567890"', ?, 1),
          ('telegram.appUrl', '"https://mail.contoh.id"', ?, 1)`,
        iso, iso, iso, iso, iso, iso, JSON.stringify(encryptedToken), iso, iso, iso,
      )

      // Existing MCP grants before `name` column existed (one OAuth, one manual coding-agent token).
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://mail.contoh.id/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?),
                (2, 2, 'coding-agent-manual', 'https://mail.contoh.id/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        h('1'), h('2'), nowMs, nowMs + 604_800_000, nowMs + 2_592_000_000, nowMs,
        h('3'), h('4'), nowMs, nowMs + 2_592_000_000, nowMs + 2_592_000_000, nowMs,
      )

      // mailbox plugin: aliases (manual + auto), emails (legacy R2 key + new mail/ key), attachments, labels, links.
      sql.exec(
        `INSERT INTO mailbox_aliases (id, created_by, local_part, domain, label, note, is_enabled, is_auto, created_at)
         VALUES ('00000000-0000-4000-8000-0000000000a1', 1, 'cs', 'contoh.id', 'CS', 'Pesan pelanggan', 1, 0, 1766820000),
                ('00000000-0000-4000-8000-0000000000a2', NULL, 'info', 'contoh.id', '', '', 1, 1, 1766820100)`,
      )
      sql.exec(
        `INSERT INTO mailbox_emails (id, alias_id, message_id, from_address, from_name, to_address, subject, body_text, snippet,
           raw_key, html_key, is_read, is_starred, is_archived, is_trashed, trashed_at, has_attachments, size_bytes, received_at, blocked_images)
         VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1', '<m1@x.example>',
                 'pelanggan@x.example', 'Dewi', 'cs@contoh.id', 'Pesanan 101', 'Mohon cek pesanan barang kami', 'Mohon cek pesanan',
                 '1/00000000-0000-4000-8000-0000000000e1/raw.eml', '1/00000000-0000-4000-8000-0000000000e1/body.html',
                 1, 1, 0, 0, NULL, 1, 4096, 1766821000, 2),
                ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a2', '<m2@y.example>',
                 'tagihan@y.example', 'Keuangan', 'info@contoh.id', 'Faktur Desember', 'Terlampir faktur bulan ini', 'Terlampir faktur',
                 'mail/00000000-0000-4000-8000-0000000000e2/raw.eml', NULL,
                 0, 0, 0, 0, NULL, 1, 2048, 1766822000, 0)`,
      )
      sql.exec(
        `INSERT INTO mailbox_attachments (id, email_id, filename, content_type, size_bytes, r2_key, content_id)
         VALUES ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', 'pesanan.pdf', 'application/pdf', 1024, '1/00000000-0000-4000-8000-0000000000e1/att/00000000-0000-4000-8000-0000000000f1', ''),
                ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e2', 'faktur.pdf', 'application/pdf', 512, 'mail/00000000-0000-4000-8000-0000000000e2/att/00000000-0000-4000-8000-0000000000f2', '')`,
      )
      sql.exec(
        `INSERT INTO mailbox_labels (id, name, color, created_at)
         VALUES ('00000000-0000-4000-8000-0000000000l1', 'Penting', '#dc2626', 1766820000),
                ('00000000-0000-4000-8000-0000000000l2', 'Keuangan', '#2563eb', 1766820100)`,
      )
      sql.exec(
        `INSERT INTO mailbox_email_labels (email_id, label_id)
         VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000l1'),
                ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000l2')`,
      )

      // mailbox-rules plugin: rules with Telegram options and hit counts.
      sql.exec(
        `INSERT INTO mailbox_rules (id, position, name, field, match, value, action, forward_to, keep_copy, telegram, telegram_format, telegram_rich, is_enabled, hits, last_hit_at, created_at)
         VALUES ('00000000-0000-4000-8000-0000000000r1', 1, 'Blokir promo', 'from', 'ends', '@promo.example', 'drop', '', 0, 0, 'full', 0, 1, 7, 1766823000, 1766820000),
                ('00000000-0000-4000-8000-0000000000r2', 2, 'Semua email ke Telegram', 'any', 'contains', '', 'store', '', 0, 1, 'short', 1, 1, 2, 1766822000, 1766820000)`,
      )

      // Ensure our list covers every data table in the database.
      const uncoveredTables = userTables(sql).filter(name => !EXCLUDED_TABLES.has(name) && !SEEDED_TABLES.some(entry => entry.name === name))
      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const beforeFts = sql.exec<{ email_id: string }>("SELECT email_id FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH 'faktur'").toArray()

      // Upgrade from 0.1.3 -> 0.1.4 and verify a second run is a no-op.
      applyMigrations(state.storage)
      applyMigrations(state.storage)

      const afterMigrations = recorded(sql)
      const hasNameColumn = columnNames(sql, 'mcp_grants').includes('name')
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const afterFts = sql.exec<{ email_id: string }>("SELECT email_id FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH 'faktur'").toArray()

      // Read data through all three plugins' own server code.
      const emails = listEmails(sql, { folder: 'inbox', alias: null, label: null, search: null, cursor: null })
      const aliases = listAliases(sql)
      const labels = listLabels(sql)
      const rules = listRules(sql)
      const tgStatus = await telegramStatus(state.storage, env)
      const tgTarget = await telegramTarget(state.storage, env, true)

      return {
        beforeMigrations,
        afterMigrations,
        hadNameColumn,
        hasNameColumn,
        uncoveredTables,
        before,
        after,
        beforeFts,
        afterFts,
        emails,
        aliases,
        labels,
        rules,
        tgStatus,
        tgTargetOk: tgTarget?.token === token && tgTarget.chatId === '-1001234567890' && tgTarget.appUrl === 'https://mail.contoh.id',
      }
    })

    expect(result.uncoveredTables).toEqual([])
    expect(result.hadNameColumn).toBe(false)
    expect(result.hasNameColumn).toBe(true)
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V013_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V013_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(migration => migration.name)))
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
    expect(result.afterFts).toEqual(result.beforeFts)
    expect(result.afterFts).toEqual([{ email_id: '00000000-0000-4000-8000-0000000000e2' }])

    expect(result.emails.items.map(item => item.id)).toEqual([
      '00000000-0000-4000-8000-0000000000e2',
      '00000000-0000-4000-8000-0000000000e1',
    ])
    expect(result.aliases.items.length).toBe(2)
    expect(result.labels.length).toBe(2)
    expect(result.rules.items.length).toBe(2)
    expect(result.tgStatus).toMatchObject({
      enabled: true,
      tokenSaved: true,
      tokenUsable: true,
      settingsKeyMissing: false,
      chatId: '-1001234567890',
      rules: 1,
      appUrl: 'https://mail.contoh.id',
    })
    expect(result.tgTargetOk).toBe(true)
  })
})
