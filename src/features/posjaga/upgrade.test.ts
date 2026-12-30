// Upgrade check: rewinds a fresh database to the exact schema of posjaga/v0.2.1, fills the account, settings, MCP grant,
// and every main PosJaga table, applies the migrations added for 0.2.2, and proves every old row stays intact.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0003_native_clients',
  'mcp_0004_token_names',
] as const

const V021_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'backup_0001_export_codes',
  '0002_notes',
  'posjaga_0001_reports',
  '0004_settings',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
] as const

const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'pj_schedule', orderBy: 'position' },
  { name: 'pj_shifts', orderBy: 'id' },
  { name: 'pj_applied_ops', orderBy: 'user_id, op_id' },
  { name: 'pj_visits', orderBy: 'id' },
  { name: 'pj_visit_exits', orderBy: 'id' },
  { name: 'pj_visit_stays', orderBy: 'id' },
  { name: 'pj_incidents', orderBy: 'id' },
  { name: 'pj_incident_updates', orderBy: 'id' },
  { name: 'pj_files', orderBy: 'id' },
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

describe('upgrade from posjaga/v0.2.1 to 0.2.2', () => {
  it('keeps every account, settings, MCP grant, and PosJaga row intact when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_766_000_000_000
      const fp = 'a'.repeat(64)

      // Rewind a fresh database to the exact schema created by posjaga/v0.2.1.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('DROP TABLE mcp_native_clients')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)

      // Accounts (admin and Petugas) and settings.
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (1, 'admin', 'pbkdf2$admin', 'admin', 0, 1, '2026-12-01T00:00:00.000Z', 'Admin Pos')",
      )
      sql.exec(
        "INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (2, 'budi', 'pbkdf2$budi', 'member', 0, 1, '2026-12-01T01:00:00.000Z', 'Budi Santoso')",
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"PosJaga Utama\"', '2026-12-02T00:00:00.000Z', 1)",
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://example.com/client', 'https://posjaga.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 60_000, now + 120_000, now,
      )

      // PosJaga schedule, shifts, applied op, guest visit/exit/stay, incident/update, and file metadata.
      sql.exec(
        "INSERT INTO pj_schedule (position, slot_id, name, starts, ends) VALUES (0, 'slot-pagi', 'Pagi', '07:00', '15:00')",
      )
      sql.exec(
        `INSERT INTO pj_shifts (id, user_id, slot_id, slot_name, starts, ends, started_at, status, submitted_at, received_at, data, start_lat, start_lng, submit_lat, submit_lng, updated_at)
         VALUES ('shift-1', 2, 'slot-pagi', 'Pagi', '07:00', '15:00', ?, 'submitted', ?, ?, '{"conditions":{"gate":"good"}}', -6.2, 106.8, -6.2, 106.8, ?)`,
        now - 28_800_000, now, now + 1_000, now,
      )
      sql.exec(
        `INSERT INTO pj_shifts (id, user_id, slot_id, slot_name, starts, ends, started_at, status, submitted_at, received_at, data, updated_at)
         VALUES ('shift-2', 2, 'slot-pagi', 'Pagi', '07:00', '15:00', ?, 'draft', NULL, NULL, '{}', ?)`,
        now + 86_400_000, now + 86_400_000,
      )
      sql.exec(
        "INSERT INTO pj_applied_ops (user_id, op_id, applied_at) VALUES (2, 'op-1', ?)",
        now,
      )
      sql.exec(
        `INSERT INTO pj_visits (id, user_id, shift_id, type, name, people, overnight, arrived_at, note, created_at, updated_at)
         VALUES ('visit-1', 2, 'shift-1', 'external', 'Pak Slamet', 2, 1, ?, 'Antar barang', ?, ?)`,
        now - 10_000_000, now - 10_000_000, now - 10_000_000,
      )
      sql.exec(
        `INSERT INTO pj_visit_exits (id, visit_id, user_id, shift_id, people, exited_at, note, created_at)
         VALUES ('exit-1', 'visit-1', 1, NULL, 1, ?, 'Satu orang pulang dulu', ?)`,
        now - 5_000_000, now - 5_000_000,
      )
      sql.exec(
        `INSERT INTO pj_visit_stays (id, visit_id, user_id, shift_id, overnight, changed_at, created_at)
         VALUES ('stay-1', 'visit-1', 2, 'shift-1', 0, ?, ?)`,
        now - 4_000_000, now - 4_000_000,
      )
      sql.exec(
        `INSERT INTO pj_incidents (id, user_id, shift_id, occurred_at, place, description, status, lat, lng, created_at, updated_at)
         VALUES ('inc-1', 2, 'shift-1', ?, 'Gerbang Timur', 'Lampu taman padam', 'handled', -6.2, 106.8, ?, ?)`,
        now - 7_000_000, now - 7_000_000, now - 6_000_000,
      )
      sql.exec(
        `INSERT INTO pj_incident_updates (id, incident_id, user_id, shift_id, status, note, changed_at, created_at)
         VALUES ('upd-1', 'inc-1', 1, NULL, 'handled', 'Teknisi sudah dipanggil', ?, ?)`,
        now - 6_000_000, now - 6_000_000,
      )
      sql.exec(
        `INSERT INTO pj_files (id, user_id, shift_id, kind, owner_type, owner_id, r2_key, thumb_key, mime, size, created_at)
         VALUES ('file-1', 2, 'shift-1', 'photo', 'incident', 'inc-1', 'photos/file-1.webp', 'thumbs/file-1.webp', 'image/webp', 24576, ?)`,
        now - 6_900_000,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))

      // Apply the new migrations from 0.2.1 -> 0.2.2, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, rows(sql, name, orderBy)]))
      const newTables = {
        auth_verified_emails: hasTable(sql, 'auth_verified_emails'),
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcp_native_clients: hasTable(sql, 'mcp_native_clients'),
      }

      return { beforeMigrations, afterMigrations, before, after, newTables }
    })

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V021_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V021_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name]).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.newTables).toEqual({
      auth_verified_emails: true,
      auth_google_waiting: true,
      mcp_native_clients: true,
    })
  })
})
