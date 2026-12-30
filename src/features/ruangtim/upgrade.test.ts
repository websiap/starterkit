import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_MIGRATIONS = [
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V066_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'ruangtim_0001_accounts',
  'ruangtim_0002_tasks',
  'ruangtim_0003_communication',
  'ruangtim_0004_schedules',
  'ruangtim_0005_search',
  'ruangtim_0006_item_access',
  'ruangtim_0007_sample',
  'ruangtim_0008_send_ids',
  'ruangtim_0009_task_create_ids',
] as const

const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'rt_members', orderBy: 'user_id' },
  { name: 'rt_rooms', orderBy: 'id' },
  { name: 'rt_room_members', orderBy: 'room_id, user_id' },
  { name: 'rt_invitations', orderBy: 'id' },
  { name: 'rt_user_prefs', orderBy: 'user_id' },
  { name: 'rt_boards', orderBy: 'id' },
  { name: 'rt_lists', orderBy: 'id' },
  { name: 'rt_cards', orderBy: 'id' },
  { name: 'rt_card_members', orderBy: 'card_id, user_id' },
  { name: 'rt_labels', orderBy: 'id' },
  { name: 'rt_card_labels', orderBy: 'card_id, label_id' },
  { name: 'rt_checklists', orderBy: 'id' },
  { name: 'rt_checklist_items', orderBy: 'id' },
  { name: 'rt_checklist_item_members', orderBy: 'item_id, user_id' },
  { name: 'rt_card_moves', orderBy: 'id' },
  { name: 'rt_files', orderBy: 'id' },
  { name: 'rt_comments', orderBy: 'id' },
  { name: 'rt_mentions', orderBy: 'source_type, source_id, user_id' },
  { name: 'rt_cheers', orderBy: 'id' },
  { name: 'rt_seen', orderBy: 'target_type, target_id, user_id' },
  { name: 'rt_activity', orderBy: 'id' },
  { name: 'rt_conversations', orderBy: 'id' },
  { name: 'rt_messages', orderBy: 'id' },
  { name: 'rt_reads', orderBy: 'conversation_id, user_id' },
  { name: 'rt_posts', orderBy: 'id' },
  { name: 'rt_post_recipients', orderBy: 'post_id, user_id' },
  { name: 'rt_folders', orderBy: 'id' },
  { name: 'rt_docs', orderBy: 'id' },
  { name: 'rt_doc_versions', orderBy: 'id' },
  { name: 'rt_notifications', orderBy: 'id' },
  { name: 'rt_jobs', orderBy: 'id' },
  { name: 'rt_events', orderBy: 'id' },
  { name: 'rt_event_participants', orderBy: 'event_id, user_id' },
  { name: 'rt_event_exceptions', orderBy: 'event_id, occurrence_at' },
  { name: 'rt_checkins', orderBy: 'id' },
  { name: 'rt_checkin_recipients', orderBy: 'checkin_id, user_id' },
  { name: 'rt_checkin_rounds', orderBy: 'id' },
  { name: 'rt_checkin_answers', orderBy: 'id' },
  { name: 'rt_recurrences', orderBy: 'id' },
  { name: 'rt_calendar_feeds', orderBy: 'user_id' },
  { name: 'rt_item_access', orderBy: 'item_type, item_id, user_id' },
  { name: 'rt_task_creates', orderBy: 'actor_id, operation, destination, client_id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const pickColumns = (row: Record<string, SqlStorageValue>, columns: string[]) =>
  Object.fromEntries(columns.map(column => [column, row[column]]))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from ruangtim/v0.6.6', () => {
  it('keeps every account, setting, MCP grant, and Ruang Tim row when applying the new migrations', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_100_000_000
      const iso = '2026-12-20T00:00:00.000Z'
      const hash = (fill: string) => fill.repeat(64).slice(0, 64)

      // Rewind a fresh database to the exact schema created by ruangtim/v0.6.6.
      sql.exec('DROP TABLE auth_verified_emails')
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      expect(new Set(beforeMigrations)).toEqual(new Set(V066_MIGRATIONS))
      expect(beforeMigrations.length).toBe(V066_MIGRATIONS.length)

      // Accounts (owner, admin, member), settings, and an existing MCP grant.
      sql.exec(
        "INSERT INTO users (id, username, email, password_hash, role, must_change_password, active, created_at, display_name) VALUES (1, 'owner', 'rina@perusahaan.test', 'pbkdf2$owner', 'admin', 0, 1, ?, 'Rina')",
        iso,
      )
      sql.exec(
        "INSERT INTO users (id, username, email, password_hash, role, must_change_password, active, created_at, display_name) VALUES (2, 'admin', 'adi@perusahaan.test', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Adi')",
        iso,
      )
      sql.exec(
        "INSERT INTO users (id, username, email, password_hash, role, must_change_password, active, created_at, display_name) VALUES (3, 'member', 'budi@perusahaan.test', 'pbkdf2$member', 'member', 0, 1, ?, 'Budi')",
        iso,
      )
      sql.exec(
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('site.title', '\"Karya Tim\"', ?, 1)",
        iso,
      )
      sql.exec(
        `INSERT INTO mcp_grants (
           id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at
         ) VALUES (1, 1, 'https://claude.ai/oauth/claude-code-client-metadata', 'https://tim.example.com/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('a'), hash('b'), now, now + 86_400_000, now + 604_800_000, now,
      )

      // Ruang Tim members, rooms (keep seeded HQ id=1 and add a team room), invitations, prefs.
      sql.exec(
        "INSERT INTO rt_members (user_id, full_name, bio, status, role, joined_at, last_active_at, sample) VALUES (1, 'Rina Sari', 'Pemilik', 'Siap', 'owner', ?, ?, 0)",
        now, now,
      )
      sql.exec(
        "INSERT INTO rt_members (user_id, full_name, bio, status, role, joined_at, last_active_at, sample) VALUES (2, 'Adi Wijaya', 'Ops', '', 'admin', ?, ?, 0)",
        now, now,
      )
      sql.exec(
        "INSERT INTO rt_members (user_id, full_name, bio, status, role, joined_at, last_active_at, sample) VALUES (3, 'Budi Santoso', '', 'Cuti', 'member', ?, ?, 0)",
        now, now,
      )
      const hqId = sql.exec<{ id: number }>("SELECT id FROM rt_rooms WHERE kind = 'hq'").one().id
      sql.exec(
        `INSERT INTO rt_rooms (id, kind, name, description, color, features, default_tab, created_by, created_at, updated_at, sort)
         VALUES (2, 'team', 'Tim Produk', 'Pengembangan produk', 'blue', '["summary","tasks","chat","posts","events","checkins","docs"]', 'tasks', 1, ?, ?, 1)`,
        now, now,
      )
      sql.exec('INSERT INTO rt_room_members (room_id, user_id, role, added_at) VALUES (2, 1, NULL, ?)', now)
      sql.exec("INSERT INTO rt_room_members (room_id, user_id, role, added_at) VALUES (2, 3, 'contributor', ?)", now)
      sql.exec(
        `INSERT INTO rt_invitations (id, token_hash, email, full_name, role, room_ids, invited_by, created_at, expires_at)
         VALUES (1, ?, 'calon@perusahaan.test', 'Citra', 'admin', '[2]', 1, ?, ?)`,
        hash('c'), now, now + 604_800_000,
      )
      sql.exec('INSERT INTO rt_user_prefs (user_id, prefs) VALUES (1, \'{"favorites":[2],"recent":[2]}\')')

      // Boards (keep seeded HQ board and add team board), lists, cards, labels, checklists, moves.
      sql.exec(
        'INSERT INTO rt_boards (id, room_id, name, description, created_by, created_at, updated_at) VALUES (2, 2, \'Tugas Produk\', \'Sprint Q1\', 1, ?, ?)',
        now, now,
      )
      sql.exec(
        "INSERT INTO rt_lists (id, board_id, name, complete_type, position, created_by, created_at, updated_at) VALUES (1, 2, 'Dikerjakan', 'todo', 1, 1, ?, ?)",
        now, now,
      )
      sql.exec(
        `INSERT INTO rt_cards (
           id, room_id, board_id, list_id, name, description, description_text, position, complete_type, secret,
           checklist_items_total, checklist_items_completed, created_by, created_at, updated_at
         ) VALUES (1, 2, 2, 1, 'Siapkan rilis', '{"type":"doc","content":[]}', 'Cek semua fitur', 1, 'todo', 0, 1, 0, 1, ?, ?)`,
        now, now,
      )
      sql.exec('INSERT INTO rt_card_members (card_id, user_id, added_by, added_at) VALUES (1, 3, 1, ?)', now)
      sql.exec("INSERT INTO rt_labels (id, board_id, name, color, created_by, created_at) VALUES (1, 2, 'Penting', 'red', 1, ?)", now)
      sql.exec('INSERT INTO rt_card_labels (card_id, label_id) VALUES (1, 1)')
      sql.exec(
        "INSERT INTO rt_checklists (id, card_id, name, position, items_total, items_completed, created_by, created_at, updated_at) VALUES (1, 1, 'Daftar cek', 1, 1, 0, 1, ?, ?)",
        now, now,
      )
      sql.exec(
        "INSERT INTO rt_checklist_items (id, checklist_id, card_id, name, completed, position, created_by, created_at, updated_at) VALUES (1, 1, 1, 'Cek backup', 0, 1, 1, ?, ?)",
        now, now,
      )
      sql.exec('INSERT INTO rt_checklist_item_members (item_id, user_id) VALUES (1, 3)')
      sql.exec('INSERT INTO rt_card_moves (id, card_id, from_list_id, to_list_id, by, at) VALUES (1, 1, NULL, 1, 1, ?)', now)

      // Files, comments, mentions, cheers, seen, activity.
      sql.exec(
        `INSERT INTO rt_files (id, room_id, key, name, kind, mime_type, size, target_type, target_id, created_by, created_at, updated_at)
         VALUES (1, 2, 'room/2/file-1.pdf', 'Panduan.pdf', 'pdf', 'application/pdf', 2048, 'card', 1, 1, ?, ?)`,
        now, now,
      )
      sql.exec(
        `INSERT INTO rt_comments (id, room_id, target_type, target_id, content, content_text, created_by, created_at, updated_at, client_id)
         VALUES (1, 2, 'card', 1, '{"type":"doc","content":[]}', 'Mohon dicek', 1, ?, ?, 'cmt-001')`,
        now, now,
      )
      sql.exec("INSERT INTO rt_mentions (source_type, source_id, user_id) VALUES ('comment', 1, 3)")
      sql.exec(
        "INSERT INTO rt_cheers (id, room_id, content, created_by, receiver_id, primary_type, primary_id, created_at) VALUES (1, 2, 'Mantap', 3, 1, 'card', 1, ?)",
        now,
      )
      sql.exec("INSERT INTO rt_seen (target_type, target_id, user_id, seen_at) VALUES ('card', 1, 3, ?)", now)
      sql.exec(
        "INSERT INTO rt_activity (id, room_id, actor_id, action, target_type, target_id, summary, created_at) VALUES (1, 2, 1, 'card.create', 'card', 1, '{}', ?)",
        now,
      )

      // Chat (keep seeded HQ conversation id=1 and add room 2's), announcements, docs, notifications, jobs.
      sql.exec('INSERT INTO rt_conversations (id, kind, room_id, created_at, last_message_at) VALUES (2, \'room\', 2, ?, ?)', now, now)
      sql.exec(
        "INSERT INTO rt_messages (id, conversation_id, author_id, kind, body_text, created_at, client_id) VALUES (1, 2, 1, 'text', 'Halo tim', ?, 'msg-001')",
        now,
      )
      sql.exec('INSERT INTO rt_reads (conversation_id, user_id, last_read_message_id) VALUES (2, 3, 1)')
      sql.exec(
        `INSERT INTO rt_posts (id, room_id, title, body, body_text, secret, created_by, created_at, updated_at)
         VALUES (1, ?, 'Pengumuman Penting', '{"type":"doc","content":[]}', 'Jadwal rilis', 0, 1, ?, ?)`,
        hqId, now, now,
      )
      sql.exec('INSERT INTO rt_post_recipients (post_id, user_id, read_at) VALUES (1, 3, ?)', now)
      sql.exec('INSERT INTO rt_folders (id, room_id, name, created_by, created_at, updated_at) VALUES (1, 2, \'SOP\', 1, ?, ?)', now, now)
      sql.exec(
        `INSERT INTO rt_docs (id, room_id, folder_id, title, body, body_text, secret, created_by, updated_by, created_at, updated_at)
         VALUES (1, 2, 1, 'SOP Rilis', '{"type":"doc","content":[]}', 'Langkah rilis', 0, 1, 1, ?, ?)`,
        now, now,
      )
      sql.exec(
        "INSERT INTO rt_doc_versions (id, doc_id, title, body, saved_by, saved_at) VALUES (1, 1, 'SOP Rilis', '{\"type\":\"doc\",\"content\":[]}', 1, ?)",
        now,
      )
      sql.exec(
        "INSERT INTO rt_notifications (id, user_id, kind, actor_id, target_type, target_id, room_id, link, summary, created_at) VALUES (1, 3, 'mention', 1, 'comment', 1, 2, '/app/ruang/2', '{}', ?)",
        now,
      )
      sql.exec("INSERT INTO rt_jobs (id, kind, ref_id, run_at, attempts) VALUES (1, 'due_reminders', 0, ?, 0)", now + 60_000)

      // Events, check-ins, recurrences, calendar feeds, item access, durable create receipts.
      sql.exec(
        `INSERT INTO rt_events (id, room_id, title, starts_at, ends_at, all_day, repeat, notes_text, location, secret, created_by, created_at, updated_at)
         VALUES (1, 2, 'Rapat Mingguan', ?, ?, 0, '{"freq":"none"}', 'Agenda Q1', 'Ruang A', 0, 1, ?, ?)`,
        now, now + 3_600_000, now, now,
      )
      sql.exec('INSERT INTO rt_event_participants (event_id, user_id) VALUES (1, 3)')
      sql.exec('INSERT INTO rt_event_exceptions (event_id, occurrence_at, cancelled) VALUES (1, ?, 1)', now + 604_800_000)
      sql.exec(
        `INSERT INTO rt_checkins (id, room_id, question, days, time, secret, paused, next_round_at, created_by, created_at, updated_at)
         VALUES (1, 2, 'Apa fokus hari ini?', '[1,2,3,4,5]', '09:00', 0, 0, ?, 1, ?, ?)`,
        now + 86_400_000, now, now,
      )
      sql.exec('INSERT INTO rt_checkin_recipients (checkin_id, user_id) VALUES (1, 3)')
      sql.exec('INSERT INTO rt_checkin_rounds (id, checkin_id, opens_at) VALUES (1, 1, ?)', now)
      sql.exec(
        `INSERT INTO rt_checkin_answers (id, round_id, checkin_id, user_id, body, body_text, created_at)
         VALUES (1, 1, 1, 3, '{"type":"doc","content":[]}', 'Menyelesaikan pengujian', ?)`,
        now,
      )
      sql.exec(
        `INSERT INTO rt_recurrences (id, card_id, list_id, rule, next_run_at, sequence, active, created_by, created_at, updated_at)
         VALUES (1, 1, 1, '{"freq":"weekly"}', ?, 1, 1, 1, ?, ?)`,
        now + 604_800_000, now, now,
      )
      sql.exec('INSERT INTO rt_calendar_feeds (user_id, token_hash, created_at) VALUES (1, ?, ?)', hash('d'), now)
      sql.exec("INSERT INTO rt_item_access (item_type, item_id, user_id, role, set_by, set_at) VALUES ('card', 1, 3, 'manager', 1, ?)", now)
      sql.exec(
        "INSERT INTO rt_task_creates (actor_id, operation, destination, client_id, result_type, result_id, result) VALUES (1, 'card.create', 'list:1', 'crt-001', 'card', 1, '{\"id\":1}')",
      )

      const before = new Map(SEEDED_TABLES.map(({ name, orderBy }) => [name, {
        columns: columnNames(sql, name),
        rows: readRows(sql, name, orderBy),
      }]))

      // Apply the new migrations and confirm running them again is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const diffs = SEEDED_TABLES.flatMap(({ name, orderBy }) => {
        const snapshot = before.get(name)!
        const afterRows = readRows(sql, name, orderBy).map(row => pickColumns(row, snapshot.columns))
        return JSON.stringify(afterRows) === JSON.stringify(snapshot.rows) ? [] : [{ name, before: snapshot.rows, after: afterRows }]
      })
      const newColumns = {
        grantName: sql.exec<{ name: string }>('SELECT name FROM mcp_grants WHERE id = 1').one().name,
      }
      const newTables = {
        verifiedEmails: hasTable(sql, 'auth_verified_emails') ? readRows(sql, 'auth_verified_emails', 'email, user_id').length : -1,
        googleWaiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }
      return { beforeMigrations, afterMigrations, diffs, newColumns, newTables }
    })

    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))
    expect(result.diffs).toEqual([])
    expect(result.newColumns).toEqual({ grantName: '' })
    expect(result.newTables).toEqual({ verifiedEmails: 0, googleWaiting: 0 })
  })
})
