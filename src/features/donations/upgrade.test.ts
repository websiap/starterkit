// Upgrade check: rewinds a fresh database to the exact schema of donations/v0.2.3, fills accounts, settings, starter
// data tables (including mcp_grants, which mcp_0004_token_names alters), and every donations data table, applies the
// migrations added for 0.2.4, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V023_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'donations_0001_jobs',
  'donations_0002_parties',
  'donations_0003_staff',
  'donations_0004_assets_verification',
  'donations_0005_codes_resets',
  'donations_0006_region',
  'donations_0007_campaigns',
  'donations_0008_story_cs',
  'donations_0009_page_options',
  'donations_0010_asset_lifecycle',
  'donations_0011_form',
  'donations_0012_checkout',
  'donations_0013_invoice_proofs',
  'donations_0014_settlement',
  'donations_0015_contacts',
  'donations_0016_tasks',
  'donations_0017_followup',
  'donations_0018_utm',
  'donations_0019_imports',
  'donations_0020_listings',
  'donations_0021_distribution',
  'donations_0022_tracking',
  'donations_0023_access',
  'donations_0024_display_names',
  'donations_0025_scope',
  'donations_0026_featured',
  'donations_0027_close_signup',
] as const

// Every table that keeps data in RuangDerma, plus mcp_grants (altered by mcp_0004_token_names).
// Excludes short-lived rowless tables (auth_sessions, auth_attempts, auth_google_flows, backup_export_codes,
// mail_outbox, mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients) and disabled notes.
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'donations_jobs', orderBy: 'id' },
  { name: 'donations_dispatch', orderBy: 'id' },
  { name: 'donations_parties', orderBy: 'id' },
  { name: 'donations_assets', orderBy: 'id' },
  { name: 'donations_categories', orderBy: 'id' },
  { name: 'donations_campaigns', orderBy: 'id' },
  { name: 'donations_campaign_slugs', orderBy: 'slug' },
  { name: 'donations_campaign_updates', orderBy: 'id' },
  { name: 'donations_form_versions', orderBy: 'id' },
  { name: 'donations_payment_accounts', orderBy: 'id' },
  { name: 'donations_donations', orderBy: 'id' },
  { name: 'donations_donation_items', orderBy: 'id' },
  { name: 'donations_donation_answers', orderBy: 'donation_id, key' },
  { name: 'donations_donation_beneficiaries', orderBy: 'id' },
  { name: 'donations_unique_allocations', orderBy: 'id' },
  { name: 'donations_invoice_capabilities', orderBy: 'id' },
  { name: 'donations_donation_proofs', orderBy: 'id' },
  { name: 'donations_money_events', orderBy: 'id' },
  { name: 'donations_audit', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const donationsTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'donations_%' ORDER BY name")
    .toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const hex = (char: string) => char.repeat(64)

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from donations/v0.2.3 to 0.2.4', () => {
  it('keeps every account, setting, starter row, and donations row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_139_200_000 // 2025-12-31T00:00:00.000Z
      const later = now + 3_600_000
      const iso = '2026-12-30T10:00:00.000Z'

      // Rewind a fresh database to the exact schema created by donations/v0.2.3.
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeNewState = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }
      const donationsTables = donationsTablesIn(sql)

      // Accounts (admin and two CS accounts using WhatsApp digits), settings, Google identity, recovery code, verified email.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, '6281100000001', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Admin RuangDerma', '', 1, 'admin@example.test'),
                (2, '6281200000002', 'pbkdf2$cs1', 'member', 0, 1, ?, 'CS Sari', '', 1, ''),
                (3, '6281200000003', 'pbkdf2$cs2', 'member', 1, 1, ?, 'CS Budi', '', 1, '')`,
        iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"RuangDerma Test"', ?, 1),
                ('donations.csWhatsapp', '"6281100000001"', ?, 1),
                ('donations.defaultCurrency', '"IDR"', ?, 1),
                ('donations.timezone', '"Asia/Jakarta"', ?, 1),
                ('auth.loginMode', '"password"', ?, 1)`,
        iso, iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-0001', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hex('r'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('sari@gmail.com', 2, 1)")

      // Brand asset and an older MCP grant row (without the new `name` column).
      sql.exec(
        "INSERT INTO brand_assets (name, content_type, bytes, version) VALUES ('logo-light', 'image/png', ?, 1)",
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'mcp-manual', 'https://donasi.example.test/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hex('c'), hex('u'), now, now + 604_800_000, now + 2_592_000_000, now,
      )

      // Jobs and dispatch switch (row id=1 is seeded by donations_0001_jobs).
      sql.exec(
        'UPDATE donations_dispatch SET paused = 1, changed_at = ?, changed_by = 1 WHERE id = 1',
        now,
      )
      sql.exec(
        `INSERT INTO donations_jobs (id, kind, dedupe_key, effect, repeatable, entity, entity_version, payload, state, due_at, attempts, max_attempts, lease_token, lease_until, last_error, provider_ref, created_at, updated_at, finished_at)
         VALUES (1, 'unique-allocation.release', 'alloc:1', 'internal', 1, 'allocation', 1, '{"allocationId":1}', 'pending', ?, 0, 5, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
        later, now, now,
      )

      // Retained party and assets (public cover image + private transfer proof).
      sql.exec(
        `INSERT INTO donations_parties (id, user_id, kind, name, salutation, whatsapp, whatsapp_verified_at, email, bio, address, bank_name, bank_account, bank_holder, bank_changed_at, consent_at, created_at, updated_at, region, photo_asset_id)
         VALUES (1, 1, 'organization', 'Yayasan RuangDerma', '', '6281100000001', ?, 'info@example.test', 'Lembaga sosial', 'Jl. Merdeka 1', 'BSI', '7001234567', 'Yayasan RuangDerma', NULL, ?, ?, ?, NULL, NULL)`,
        now, now, now, now,
      )
      sql.exec(
        `INSERT INTO donations_assets (id, bucket, object_key, purpose, content_type, size, sha256, state, party_id, uploaded_by, created_at, attached_at, deletion_claimed_at, deleted_at)
         VALUES (1, 'public', 'covers/kampanye-1.webp', 'campaign.cover', 'image/webp', 12345, ?, 'attached', 1, 1, ?, ?, NULL, NULL),
                (2, 'private', 'proofs/donasi-1.png', 'donation.proof', 'image/png', 54321, ?, 'attached', 1, 2, ?, ?, NULL, NULL)`,
        hex('1'), now, now, hex('2'), now, now,
      )

      // Category (id=1 'Umum' is seeded by donations_0007_campaigns), campaign, old slug alias, update, form version.
      sql.exec(
        `INSERT INTO donations_categories (id, name, slug, private, position, created_at, updated_at)
         VALUES (2, 'Pendidikan', 'pendidikan', 0, 1, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO donations_campaigns (id, slug, title, category_id, status, listed, currency, target, deadline, location, location_url, published_at, archived_at, created_at, created_by, updated_at, updated_by, story, menu_type, readmore, cover_asset_id, form_type, form_config, form_version, form_since, unique_code_mode, unique_code_fixed, unique_code_min, unique_code_max, featured)
         VALUES (1, 'beasiswa-yatim', 'Beasiswa Anak Yatim', 2, 'published', 1, 'IDR', 50000000, '2027-06-30', 'Bandung', '', ?, NULL, ?, 1, ?, 1, '<p>Membantu biaya sekolah.</p>', 'tab', 1, 1, 'preset-card', '{"presets":[50000,100000]}', 1, ?, 'random', NULL, 100, 999, 1)`,
        now, now, now, now,
      )
      sql.exec(
        "INSERT INTO donations_campaign_slugs (slug, campaign_id, created_at) VALUES ('beasiswa-lama', 1, ?)",
        now,
      )
      sql.exec(
        `INSERT INTO donations_campaign_updates (id, campaign_id, title, body, shown_at, created_at, created_by, updated_at, updated_by)
         VALUES (1, 1, 'Penyaluran tahap 1', '<p>Sudah disalurkan ke 10 siswa.</p>', '2026-12-20', ?, 1, ?, 1)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO donations_form_versions (id, campaign_id, version, type, config, created_at)
         VALUES (1, 1, 1, 'preset-card', '{"presets":[50000,100000]}', ?)`,
        now,
      )

      // Payment account, donation, items, answers, beneficiaries, unique allocation, invoice capability, proof, money event, audit.
      sql.exec(
        `INSERT INTO donations_payment_accounts (id, label, number, holder, active, created_at, updated_at)
         VALUES (1, 'BSI', '7001234567', 'Yayasan RuangDerma', 1, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO donations_donations (id, invoice, campaign_id, form_type, form_version, party_id, user_id, salutation, name, whatsapp, email, anonim, prayer, currency, principal, unique_code, fee, payable, bank_label, bank_number, bank_holder, method, status, assigned_cs, device_ip, device_os, device_browser, device_kind, referral_code, idempotency_key, intent, created_at, paid_at, trashed_at, utm_source, utm_medium, utm_campaign, utm_term, utm_content, utm_id, event_id)
         VALUES (1, 'INV-20261230-0001', 1, 'preset-card', 1, 1, NULL, 'Kak', 'Ahmad Fauzi', '6281300000099', 'ahmad@example.test', 0, 'Semoga berkah', 'IDR', '100000', 237, '0', '100237', 'BSI', '7001234567', 'Yayasan RuangDerma', 'manual-transfer', 'paid', 2, '203.0.113.10', 'Android', 'Chrome', 'mobile', '', 'idem-0001', 'donation', ?, ?, NULL, 'wa', 'chat', 'beasiswa', '', '', '', 'evt-0001')`,
        now, now + 600_000,
      )
      sql.exec(
        "INSERT INTO donations_donation_items (id, donation_id, label, qty, unit, total) VALUES (1, 1, 'Paket Beasiswa', 1, '100000', '100000')",
      )
      sql.exec(
        "INSERT INTO donations_donation_answers (donation_id, key, value) VALUES (1, 'pesan_khusus', 'Untuk kelas 6')",
      )
      sql.exec(
        "INSERT INTO donations_donation_beneficiaries (id, donation_id, name, share) VALUES (1, 1, 'Siti Aminah', NULL)",
      )
      sql.exec(
        `INSERT INTO donations_unique_allocations (id, donation_id, bank_account_id, currency, code, payable, expires_at, released_at)
         VALUES (1, 1, 1, 'IDR', 237, '100237', ?, ?)`,
        later, now + 600_000,
      )
      sql.exec(
        `INSERT INTO donations_invoice_capabilities (id, donation_id, token_hash, expires_at, revoked_at, created_at)
         VALUES (1, 1, ?, NULL, NULL, ?)`,
        hex('t'), now,
      )
      sql.exec(
        `INSERT INTO donations_donation_proofs (id, donation_id, asset_id, note, source, reported_by, created_at)
         VALUES (1, 1, 2, 'Sudah transfer via mobile banking', 'donor', NULL, ?)`,
        now + 300_000,
      )
      sql.exec(
        `INSERT INTO donations_money_events (id, donation_id, kind, currency, amount, reference, reason, source, actor_user_id, actor_name, created_at)
         VALUES (1, 1, 'receipt', 'IDR', '100237', 'MUTASI-001', '', 'manual', 2, 'CS Sari', ?)`,
        now + 600_000,
      )
      sql.exec(
        `INSERT INTO donations_audit (id, at, actor_user_id, actor_name, action, subject, note)
         VALUES (1, ?, 2, 'CS Sari', 'donation.confirm', 'INV-20261230-0001', 'Cocok dengan mutasi BSI')`,
        now + 600_000,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.2.3 -> 0.2.4, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }

      return { beforeMigrations, beforeNewState, afterMigrations, donationsTables, before, after, newTables }
    })

    // Guard against forgetting a donations data table when a future migration adds one.
    expect(result.donationsTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('donations_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V023_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V023_MIGRATIONS.length)
    expect(result.beforeNewState).toEqual({
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.newTables).toEqual({ auth_google_waiting: 0 })
  })
})
