// Upgrade check: builds a database at release lms/v0.3.2, fills accounts, settings, MCP grants, and every LMS table,
// applies the migrations added for 0.3.3, and proves every pre-existing row stays intact with expected defaults.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const ADDED_IN_0_3_3 = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const MIGRATIONS_0_3_2 = migrations.filter(m => !(ADDED_IN_0_3_3 as readonly string[]).includes(m.name))

const readRows = (sql: SqlStorage, table: string, orderBy = 'rowid') =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const SEEDED_TABLES = [
  { name: 'users', orderBy: 'id' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'lms_courses', orderBy: 'id' },
  { name: 'lms_topics', orderBy: 'id' },
  { name: 'lms_lessons', orderBy: 'id' },
  { name: 'lms_enrollments', orderBy: 'user_id, course_id' },
  { name: 'lms_completions', orderBy: 'user_id, lesson_id' },
  { name: 'lms_notes', orderBy: 'user_id, lesson_id' },
] as const

describe('upgrade from lms/v0.3.2 to 0.3.3', () => {
  it('keeps every account, settings, grant, and LMS row intact and defaults new columns safely', async () => {
    const result = await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_instance, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      const now = 1_767_000_000_000
      const fp = 'a'.repeat(64)

      applyMigrations(storage, MIGRATIONS_0_3_2)
      const recordedBefore = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)

      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES
           (1, 'admin', 'hash-admin', 'admin', 0, 1, '2026-11-30T00:00:00.000Z', 'Admin Utama', '', 1, 'admin@example.com'),
           (2, 'santri', 'hash-santri', 'member', 0, 1, '2026-12-01T00:00:00.000Z', 'Budi Santri', 'https://example.com/avatar.png', 0, 'budi@gmail.com')`,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-123', 2)")
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES
           ('site.title', '"Zaduna Member"', '2026-12-01T00:00:00.000Z', 1),
           ('auth.publicSignup', 'true', '2026-12-01T00:00:00.000Z', 1)`,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'manual', 'https://member.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        fp, fp, now, now + 86_400_000, now + 86_400_000, now,
      )
      sql.exec(
        `INSERT INTO lms_courses (id, slug, title, description, image_url, status, created_at, updated_at)
         VALUES
           (1, 'tajwid-dasar', 'Tajwid Dasar', 'Panduan bacaan Al-Quran.', 'https://example.com/cover.jpg', 'published', '2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z'),
           (2, 'draft-fiqih', 'Draf Fiqih', 'Belum terbit.', '', 'draft', '2026-12-04T00:00:00.000Z', '2026-12-04T00:00:00.000Z')`,
      )
      sql.exec(
        `INSERT INTO lms_topics (id, course_id, title, position)
         VALUES
           (1, 1, 'Pengantar', 0),
           (2, 2, 'Bab Awal', 0)`,
      )
      sql.exec(
        `INSERT INTO lms_lessons (id, course_id, topic_id, slug, title, content, video_url, duration_seconds, position)
         VALUES
           (1, 1, 1, 'makhraj-huruf', 'Makhraj Huruf', 'Catatan pelajaran pertama.', 'https://youtu.be/abc123def45', 420, 0),
           (2, 1, 1, 'nun-mati', 'Nun Mati dan Tanwin', '', 'https://youtu.be/xyz987uvw65', NULL, 1),
           (3, 2, 2, 'mukadimah', 'Mukadimah', 'Isi draf.', '', 180, 0)`,
      )
      sql.exec("INSERT INTO lms_enrollments (user_id, course_id, enrolled_at) VALUES (2, 1, '2026-12-05T00:00:00.000Z')")
      sql.exec("INSERT INTO lms_completions (user_id, lesson_id, completed_at) VALUES (2, 1, '2026-12-06T00:00:00.000Z')")
      sql.exec("INSERT INTO lms_notes (user_id, lesson_id, note, updated_at) VALUES (2, 1, 'Ulangi bagian idgham.', '2026-12-06T01:00:00.000Z')")

      const before = Object.fromEntries(
        SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]),
      )

      // Upgrade to 0.3.3, then verify running applyMigrations again is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const recordedAfter = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)
      const after = Object.fromEntries(
        SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]),
      )

      return {
        recordedBefore,
        recordedAfter,
        before,
        after,
        newTables: {
          auth_verified_emails: hasTable(sql, 'auth_verified_emails'),
          auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        },
        newTableCounts: {
          auth_verified_emails: readRows(sql, 'auth_verified_emails').length,
          auth_google_waiting: readRows(sql, 'auth_google_waiting').length,
        },
      }
    })

    expect(result.recordedBefore).toEqual(MIGRATIONS_0_3_2.map(m => m.name))
    expect([...result.recordedAfter].sort()).toEqual(migrations.map(m => m.name).sort())
    expect(result.recordedAfter.slice(0, result.recordedBefore.length)).toEqual(result.recordedBefore)
    expect(result.recordedAfter.slice(result.recordedBefore.length).sort()).toEqual([...ADDED_IN_0_3_3].sort())

    expect(result.newTables).toEqual({
      auth_verified_emails: true,
      auth_google_waiting: true,
    })
    expect(result.newTableCounts).toEqual({
      auth_verified_emails: 0,
      auth_google_waiting: 0,
    })

    for (const { name } of SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after.mcp_grants).toEqual(result.before.mcp_grants.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name]).toEqual(result.before[name])
      }
    }
  })
})
