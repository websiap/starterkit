import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { history, search } from './queries'
import { deletedItems, eraseComment, erasePost, removeVersion, restore, review } from './moderation'
import { listNotifications, markRead, unreadCount } from './notifications'
import { tablesWith } from './test-helpers'

// A database made by 0.1.1 (tag urunjawab/v0.1.1; its last migration of this plugin is `urunjawab_0007_rate`), with a row
// in every table and search rows replaced the way 0.1.1 did it.
const V011 = migrations.filter(migration => !/^urunjawab_00(0[89]|[1-9]\d)_/.test(migration.name))
// Exact migrations shipped in urunjawab/v0.1.2 (from release/urunjawab-0.1.2.json); `mcp_0004_token_names` is the only
// new migration for 0.1.3 (mcp is disabled, but a disabled plugin's migrations still run).
const V012_MIGRATIONS = [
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
  '0002_notes',
  '0004_settings',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  'urunjawab_0001_core',
  'urunjawab_0002_votes_comments',
  'urunjawab_0003_revisions',
  'urunjawab_0004_search',
  'urunjawab_0005_notifications',
  'urunjawab_0006_reports',
  'urunjawab_0007_rate',
  'urunjawab_0008_removed_versions',
  'urunjawab_0009_deleted_from',
  'urunjawab_0010_erased',
] as const
const V012 = migrations.filter(migration => (V012_MIGRATIONS as readonly string[]).includes(migration.name))
const AT = '2026-12-26T01:02:03.000Z', WORD = '漢字仮'

function fill(storage: DurableObjectStorage) {
  const { sql } = storage
  sql.exec(`INSERT INTO users (id, username, password_hash, role, display_name) VALUES (1, 'pemilik', 'x', 'admin', 'Pemilik'), (2, 'budi', 'x', 'member', 'Budi')`)
  sql.exec(`INSERT INTO uj_profiles (user_id, handle, bio, points, approved_at, is_moderator, created_at) VALUES (1, 'pemilik', '', 0, NULL, 0, '${AT}'), (2, 'budi', 'Halo', 15, '${AT}', 0, '${AT}')`)
  const post = (id: number, kind: string, question: number | null, body: string, status: string, reason = '') =>
    sql.exec('INSERT INTO uj_posts (id, kind, question_id, author_id, body, status, reject_reason, vote_count, created_at, updated_at, edited_by) VALUES (?, ?, ?, 2, ?, ?, ?, ?, ?, ?, 1)', id, kind, question, body, status, reason, id === 1 ? 1 : 0, AT, AT)
  post(1, 'question', null, 'Isi sekarang tanpa nomor telepon.', 'published')
  post(2, 'answer', 1, 'Jawaban yang tayang sejak awal.', 'published')
  post(3, 'question', null, 'Pertanyaan yang sudah dihapus dulu.', 'deleted')
  post(4, 'question', null, 'Pertanyaan yang ditolak moderator.', 'rejected', 'Kurang jelas.')
  post(6, 'question', null, 'Pertanyaan terhapus dengan 字仮名 di dalamnya.', 'deleted')
  post(5, 'question', null, 'Pertanyaan yang masih menunggu.', 'pending')
  sql.exec(`INSERT INTO uj_questions (post_id, title, slug, listed, answer_count, accepted_answer_id, hot, created_at) VALUES (1, 'Judul pertanyaan pertama', 'judul-pertanyaan-pertama', 1, 1, 2, 3.5, '${AT}'),
    (3, 'Judul pertanyaan ketiga', 'judul', 0, 0, NULL, 0, '${AT}'), (4, 'Judul pertanyaan keempat', 'judul', 0, 0, NULL, 0, '${AT}'), (5, 'Judul pertanyaan kelima', 'judul', 0, 0, NULL, 0, '${AT}'), (6, 'Judul pertanyaan 字仮名', 'judul', 0, 0, NULL, 0, '${AT}')`)
  sql.exec("INSERT INTO uj_tags (id, slug, name, description, question_count) VALUES (1, 'tanggal', 'Tanggal', 'Hari dan jam.', 1); INSERT INTO uj_question_tags (question_id, tag_id) VALUES (1, 1), (3, 1)")
  sql.exec(`INSERT INTO uj_votes (post_id, voter_id, value, created_at) VALUES (1, 1, 1, '${AT}')`)
  sql.exec(`INSERT INTO uj_comments (id, post_id, author_id, body, created_at) VALUES (1, 1, 1, 'Komentar', '${AT}')`)
  sql.exec(`INSERT INTO uj_comments (id, post_id, author_id, body, created_at, deleted_at) VALUES (2, 1, 2, 'Komentar 字仮名', '${AT}', '${AT}')`)
  sql.exec(`INSERT INTO uj_revisions (id, post_id, editor_id, title, body, tags, created_at) VALUES (1, 1, 2, 'Judul pertanyaan lama', 'Nomor saya ${WORD} yang lama.', '["Tanggal"]', '${AT}'), (2, 1, 1, 'Judul pertanyaan lama', 'Versi di tengah tanpa nomor.', '["Tanggal"]', '${AT}')`)
  sql.exec(`INSERT INTO uj_notifications (user_id, kind, post_id, comment_id, actor_id, created_at) VALUES (2, 'comment', 1, 1, 1, '${AT}')`)
  sql.exec(`INSERT INTO uj_reports (post_id, reporter_id, reason, note, status, handled_by, created_at, handled_at) VALUES (1, 2, 'other', 'Catatan', 'dismissed', 1, '${AT}', '${AT}')`)
  sql.exec("INSERT INTO uj_rate (key, count, reset_at) VALUES ('x', 1, 9999999999999)")
}
const TABLES = ['users', 'uj_profiles', 'uj_posts', 'uj_questions', 'uj_tags', 'uj_question_tags', 'uj_votes', 'uj_comments', 'uj_revisions', 'uj_notifications', 'uj_reports', 'uj_rate', 'uj_search']
/** Every row, with only the columns 0.1.1 had. */
const rowsOf = (sql: SqlStorage, columns: Record<string, string>) => Object.fromEntries(TABLES.map(table => [table, sql.exec(`SELECT ${columns[table]} FROM ${table} ORDER BY 1, 2`).toArray()]))

it('upgrades a database of 0.1.1 with all its rows', () => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_, state) => {
  const { storage } = state, { sql } = storage
  await storage.deleteAll()
  applyMigrations(storage, V011)
  fill(storage)
  // Separate transactions, as separate requests were: the first text's words stay behind in the index.
  const write = (body: string) => storage.transactionSync(() => { sql.exec('DELETE FROM uj_search WHERE rowid = 1'); sql.exec("INSERT INTO uj_search (rowid, title, body) VALUES (1, 'Judul pertanyaan pertama', ?)", body) })
  write(`Nomor saya ${WORD} yang lama.`)
  write('Isi sekarang tanpa nomor telepon.')
  storage.transactionSync(() => sql.exec("INSERT INTO uj_search (rowid, title, body) VALUES (2, '', 'Jawaban yang tayang sejak awal.')"))
  expect(tablesWith(sql, WORD)).toEqual(['uj_revisions', 'uj_search_data'])

  const columns = Object.fromEntries(TABLES.map(table => [table, [...(table === 'uj_search' ? ['rowid'] : []), ...sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(column => column.name)].join()]))
  const before = rowsOf(sql, columns)
  for (const table of TABLES) expect([table, before[table]!.length > 0]).toEqual([table, true])
  applyMigrations(storage)
  expect(rowsOf(sql, columns)).toEqual(before)
  expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])

  // 0.1.1 did not keep what a deleted post was: it goes through review.
  expect(restore(storage, 1, 3)).toEqual({ status: 'pending' })
  expect(review(storage, 1, 3, { approve: true })).toEqual({ status: 'published' })

  // The old index is clean, search still answers, and an old version can be removed.
  expect(tablesWith(sql, WORD)).toEqual(['uj_revisions'])
  expect(search(sql, 'telepon', 1).items.map(item => item.id)).toEqual([1])
  expect(removeVersion(sql, 1, 1)).toEqual({ removed: true })
  expect(tablesWith(sql, WORD)).toEqual([])
  expect(history(sql, 2, 1)).toMatchObject({ revisions: [{ id: null, removed: null }, { id: 2, body: 'Versi di tengah tanpa nomor.', removed: null }, { id: 1, title: null, body: '', removed: { by: null } }] })

  // What 0.1.1 deleted can be found and erased, comments too.
  expect(tablesWith(sql, '字仮名')).toEqual(['uj_comments', 'uj_posts', 'uj_questions'])
  const deleted = deletedItems(sql, 1, 1)
  if ('error' in deleted) throw new Error(deleted.error)
  expect(deleted.items.map(item => [item.comment !== null, item.id])).toEqual([[false, 6], [true, 2]])
  expect([erasePost(storage, 1, 6), eraseComment(storage, 1, 2)]).toEqual([{ erased: true }, { erased: true }])
  expect(tablesWith(sql, '字仮名')).toEqual([])
  expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
}))

it('upgrades a database of 0.1.2 with all its rows (including mcp_0004_token_names)', () => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_, state) => {
  const { storage } = state, { sql } = storage
  await storage.deleteAll()
  expect(V012.map(migration => migration.name).sort()).toEqual([...V012_MIGRATIONS].sort())
  applyMigrations(storage, V012)
  fill(storage)
  // Fill 0.1.2 columns too (deleted_from on deleted posts, and a row in mcp_grants altered by mcp_0004_token_names).
  sql.exec("UPDATE uj_posts SET deleted_from = 'published' WHERE id = 3")
  sql.exec("UPDATE uj_posts SET deleted_from = 'pending' WHERE id = 6")
  sql.exec(`INSERT INTO uj_notifications (id, user_id, kind, post_id, comment_id, actor_id, created_at) VALUES (2, 2, 'answer', 3, NULL, 1, '${AT}'), (3, 2, 'comment', 1, 2, 1, '${AT}')`)
  const hash = (char: string) => char.repeat(64)
  const now = Date.parse(AT)
  sql.exec(`INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
    VALUES (1, 1, 'manual', 'https://urunjawab.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?)`,
  hash('a'), hash('b'), now, now + 604_800_000, now + 604_800_000, now)
  storage.transactionSync(() => {
    sql.exec("INSERT INTO uj_search (rowid, title, body) VALUES (1, 'Judul pertanyaan pertama', 'Isi sekarang tanpa nomor telepon.')")
    sql.exec("INSERT INTO uj_search (rowid, title, body) VALUES (2, '', 'Jawaban yang tayang sejak awal.')")
  })

  const tables = [...TABLES, 'mcp_grants']
  const columns = Object.fromEntries(tables.map(table => [table, [...(table === 'uj_search' ? ['rowid'] : []), ...sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(column => column.name)].join()]))
  const before = Object.fromEntries(tables.map(table => [table, sql.exec<Record<string, SqlStorageValue>>(`SELECT ${columns[table]} FROM ${table} ORDER BY 1, 2`).toArray()]))
  const beforeMigrations = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)
  expect(beforeMigrations).toHaveLength(V012_MIGRATIONS.length)
  expect(new Set(beforeMigrations)).toEqual(new Set(V012_MIGRATIONS))
  expect(sql.exec<{ name: string }>('PRAGMA table_info(mcp_grants)').toArray().map(column => column.name)).not.toContain('name')

  // Apply the 0.1.3 migration twice to verify it is idempotent.
  applyMigrations(storage)
  applyMigrations(storage)

  const afterMigrations = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)
  expect(afterMigrations.slice(0, beforeMigrations.length)).toEqual(beforeMigrations)
  expect(afterMigrations.slice(beforeMigrations.length)).toEqual(['mcp_0004_token_names'])
  expect(sql.exec<{ name: string }>('PRAGMA table_info(mcp_grants)').toArray().map(column => column.name)).toContain('name')

  for (const table of tables) {
    const afterRows = sql.exec<Record<string, SqlStorageValue>>(`SELECT ${columns[table]} FROM ${table} ORDER BY 1, 2`).toArray()
    expect(afterRows, table).toEqual(before[table])
  }
  expect(sql.exec<{ id: number; name: string }>('SELECT id, name FROM mcp_grants ORDER BY id').toArray()).toEqual([{ id: 1, name: '' }])
  expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])

  // Confirm CHECK(length(name) <= 60) on mcp_grants.name.
  const insertGrant = (id: number, name: string) => sql.exec(
    `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at, name)
     VALUES (?, 1, 'manual', 'https://urunjawab.example/mcp', 'mcp:read', ?, ?, ?, ?, ?, NULL, ?, ?)`,
    id, hash('c'), hash('d'), now, now + 604_800_000, now + 604_800_000, now, name,
  )
  insertGrant(2, 'a'.repeat(60))
  expect(() => insertGrant(3, 'a'.repeat(61))).toThrow()

  // Post-upgrade notifications: deleted post (3) and deleted comment (2) are excluded from both list and unread count.
  expect([unreadCount(sql, 2), listNotifications(sql, 2).map(item => item.id)]).toEqual([1, [1]])
  markRead(sql, 2, 3)
  expect(unreadCount(sql, 2)).toBe(0)
  // Restoring deleted post 3 brings back its hidden unread notification and count.
  expect(restore(storage, 1, 3)).toEqual({ status: 'published' })
  expect([unreadCount(sql, 2), listNotifications(sql, 2).map(item => [item.id, item.unread])]).toEqual([1, [[2, true], [1, false]]])
  expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
}))
