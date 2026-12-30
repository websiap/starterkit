import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { OrgMembership } from './contract'

const inObject = <T>(name: string, run: (storage: DurableObjectStorage) => T) =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => run(state.storage))

/** Migrations made after release 0.1.1 (tag alurkerja/v0.1.1), and after 0.1.0. */
const AFTER_0_1_1 = ['mcp_0004_token_names']
const AFTER_0_1_0 = ['auth_0006_verified_emails', 'auth_0007_google_waiting', 'alurkerja_0007_keep_work', ...AFTER_0_1_1]
const without = (names: string[]) => migrations.filter((m) => !names.includes(m.name))
const RELEASE_0_1_0 = without(AFTER_0_1_0)
const RELEASE_0_1_1 = without(AFTER_0_1_1)

const AT = 1_760_000_000_000
const insert = (sql: SqlStorage, table: string, row: Record<string, string | number | null>) =>
  sql.exec<{ id: number }>(
    `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')}) RETURNING rowid AS id`,
    ...Object.values(row),
  ).one().id

/** Work of the organization made by `by`: a row in every table, on top of a workflow and run of `other`. */
function seedWork(sql: SqlStorage, by: number, other: number) {
  const stamps = { created_at: AT, updated_at: AT }
  const base = insert(sql, 'ak_workflows', { scope: 'org', owner_id: other, title: 'Milik lain', draft_json: '{}', ...stamps })
  const baseVersion = insert(sql, 'ak_workflow_versions', { workflow_id: base, version_no: 1, schema_json: '{}', published_by: other, published_at: AT })
  const baseRun = insert(sql, 'ak_workflow_runs', { workflow_id: base, version_id: baseVersion, title: 'Eksekusi lain', started_by: other, values_json: '{"nama":"Budi"}', ...stamps })

  const folder = insert(sql, 'ak_folders', { scope: 'org', owner_id: by, name: 'Folder', ...stamps })
  const workflow = insert(sql, 'ak_workflows', { folder_id: folder, scope: 'org', owner_id: by, title: 'SOP', draft_json: '{"a":1}', ...stamps })
  const version = insert(sql, 'ak_workflow_versions', { workflow_id: workflow, version_no: 1, schema_json: '{}', published_by: by, published_at: AT })
  const run = insert(sql, 'ak_workflow_runs', { workflow_id: workflow, version_id: version, title: 'Eksekusi', started_by: by, values_json: '{"nama":"Ani"}', ...stamps })
  const task = insert(sql, 'ak_task_runs', { run_id: run, task_key: 't1', position: 0, title: 'Tugas', status: 'completed', completed_by: by, completed_at: AT })
  insert(sql, 'ak_task_assignees', { task_run_id: task, principal_type: 'user', principal_id: by })
  insert(sql, 'ak_approvals', { task_run_id: task, run_id: run, step_order: 1, actor_id: by, decision: 'approved', created_at: AT })
  const page = insert(sql, 'ak_pages', { folder_id: folder, scope: 'org', owner_id: by, title: 'Halaman', content_json: '{}', ...stamps })
  insert(sql, 'ak_page_revisions', { page_id: page, version_no: 1, title: 'Halaman', content_json: '{}', created_by: by, created_at: AT })
  insert(sql, 'ak_files', { r2_key: `org/runs/${run}/a.pdf`, owner_id: by, workflow_id: workflow, run_id: run, filename: 'a.pdf', content_type: 'application/pdf', size_bytes: 3, created_at: AT })
  const dataSet = insert(sql, 'ak_data_sets', { name: 'Divisi', columns_json: '[]', created_by: by, ...stamps })
  insert(sql, 'ak_data_set_rows', { data_set_id: dataSet, data_json: '{}', ...stamps })
  insert(sql, 'ak_comments', { entity_type: 'run', entity_id: baseRun, author_id: by, body: 'Sudah dicek', created_at: AT })
  insert(sql, 'ak_saved_views', { owner_id: by, scope: 'org', name: 'Bersama', ...stamps })
  insert(sql, 'ak_schedules', { workflow_id: base, owner_id: by, rule_json: '{}', active: 0, ...stamps })
  insert(sql, 'ak_share_links', { kind: 'form', workflow_id: base, token_hash: 'a'.repeat(64), created_by: by, created_at: AT })
  insert(sql, 'ak_activity_log', { actor_id: by, actor_label: 'ani', action: 'run.started', entity_type: 'run', entity_id: run, summary: 'Memulai', created_at: AT })
}

/** Rows that belong to the person alone. */
function seedPersonal(sql: SqlStorage, user: number) {
  insert(sql, 'ak_notifications', { user_id: user, kind: 'x', title: 'Halo', created_at: AT })
  insert(sql, 'ak_telegram_links', { user_id: user, chat_id: '1', name: 'Ani', created_at: AT })
  insert(sql, 'ak_telegram_codes', { user_id: user, code_hash: 'c'.repeat(64), expires_at: AT })
  insert(sql, 'ak_api_keys', { name: 'Kunci', key_hash: 'b'.repeat(64), prefix: 'ak_', scopes: 'read', created_by: user, created_at: AT })
  insert(sql, 'ak_standalone_tasks', { owner_id: user, title: 'Beli kopi', created_at: AT })
  insert(sql, 'ak_saved_views', { owner_id: user, scope: 'private', name: 'Pribadi', created_at: AT, updated_at: AT })
  insert(sql, 'ak_group_members', { group_id: insert(sql, 'ak_groups', { name: 'Tim', created_at: AT, updated_at: AT }), user_id: user })
  sql.exec("INSERT OR IGNORE INTO ak_memberships (user_id, org_role, updated_at) VALUES (?, 'builder', ?)", user, AT)
}

const tables = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ak!_%' ESCAPE '!' ORDER BY name").toArray().map((t) => t.name)
/** Every row of every AlurKerja table. */
const snapshot = (sql: SqlStorage) => Object.fromEntries(tables(sql).map((name) => [name, sql.exec(`SELECT * FROM ${name} ORDER BY rowid`).toArray()]))
const account = (sql: SqlStorage, username: string) => insert(sql, 'users', { username, password_hash: 'x', role: 'member', created_at: '2026-12-01' })
const remove = (sql: SqlStorage, id: number) => sql.exec('DELETE FROM users WHERE id = ?', id)

/** An empty database as a release made it, filled with its data. */
function fill(storage: DurableObjectStorage, release = RELEASE_0_1_0) {
  const { sql } = storage
  applyMigrations(storage, release)
  const [ani, budi] = [account(sql, 'ani'), account(sql, 'budi')]
  seedWork(sql, ani, budi)
  seedPersonal(sql, ani)
  return ani
}

async function member(admin: string, username: string) {
  const cookie = await accountSession(admin, username, 'member')
  return (await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()).userId
}

describe('deleting an account (TC-19)', () => {
  it('keeps everything a builder made for the organization, and says why', async () => {
    const { cookie, user: boss } = await bootstrapAdmin()
    const ani = await member(cookie, 'ani')
    const before = await inObject('main', ({ sql }) => { seedWork(sql, ani, boss.id); seedPersonal(sql, ani); return snapshot(sql) })
    expect(Object.entries(before).filter(([, rows]) => !rows.length).map(([name]) => name))
      .toEqual(['ak_jobs', 'ak_rate_limits', 'ak_telegram_bot', 'ak_webhook_deliveries', 'ak_webhooks'])

    const response = await call(`/api/admin/users/${ani}`, { method: 'DELETE', cookie })
    expect(response.status).toBe(409)
    const { error } = await response.json<{ error: string }>()
    expect(error).toContain('tidak bisa dihapus')
    expect(error).toContain('1 alur kerja, 1 versi alur kerja, 1 folder, 1 halaman SOP')
    expect(error).toContain('Nonaktifkan')
    expect(error).toContain('Jadwal, formulir publik')
    expect(await inObject('main', ({ sql }) => snapshot(sql))).toEqual(before)

    expect((await call(`/api/admin/users/${ani}`, { method: 'PUT', cookie, body: { active: false } })).status).toBe(200)
    expect(await inObject('main', ({ sql }) => snapshot(sql))).toEqual(before)
  })

  it('deletes an account without work, with its personal rows only', async () => {
    const { cookie, user: boss } = await bootstrapAdmin()
    const [ani, budi] = [await member(cookie, 'ani'), await member(cookie, 'budi')]
    const before = await inObject('main', ({ sql }) => { seedWork(sql, budi, boss.id); const rows = snapshot(sql); seedPersonal(sql, ani); return rows })
    expect((await call(`/api/admin/users/${ani}`, { method: 'DELETE', cookie })).status).toBe(200)
    const after = await inObject('main', ({ sql }) => snapshot(sql))
    expect(after.ak_groups).toHaveLength(1)
    expect({ ...after, ak_groups: [], ak_memberships: [] }).toEqual({ ...before, ak_groups: [], ak_memberships: [] })
  })

  it('refuses in the database itself, for each kind of work alone, also when a later table would cascade', async () => {
    await inObject(crypto.randomUUID(), ({ sql }) => {
      const [ani, budi, cici] = [account(sql, 'ani'), account(sql, 'budi'), account(sql, 'cici')]
      seedWork(sql, ani, budi)
      const PERSONAL = ['ak_memberships', 'ak_group_members', 'ak_notifications', 'ak_telegram_links', 'ak_telegram_codes', 'ak_api_keys', 'ak_standalone_tasks']
      const LABELLED = ['ak_activity_log', 'ak_webhooks'] // The log keeps the name as text; nothing shows who added a webhook.
      const checked: string[] = []
      for (const table of tables(sql)) {
        for (const key of sql.exec<{ table: string; from: string }>(`PRAGMA foreign_key_list(${table})`).toArray()) {
          if (key.table !== 'users' || PERSONAL.includes(table) || LABELLED.includes(table)) continue
          // The only thing that names cici is one row of this table.
          const { at } = sql.exec<{ at: number }>(`SELECT rowid AS at FROM ${table} WHERE ${key.from} = ?`, ani).toArray()[0]!
          sql.exec(`UPDATE ${table} SET ${key.from} = ? WHERE rowid = ?`, cici, at)
          const before = snapshot(sql)
          expect(() => remove(sql, cici), table).toThrow(/FOREIGN KEY constraint/)
          expect(snapshot(sql)).toEqual(before)
          sql.exec(`UPDATE ${table} SET ${key.from} = ? WHERE rowid = ?`, ani, at)
          checked.push(table)
        }
      }
      expect(checked).toHaveLength(14)
      remove(sql, cici)
    })
  })
})

describe('data of release 0.1.0', () => {
  it('is what the upgrade fixes: there, deleting an account takes its pages along', async () => {
    await inObject(crypto.randomUUID(), (storage) => {
      storage.deleteAll()
      applyMigrations(storage, RELEASE_0_1_0)
      const { sql } = storage
      const ani = account(sql, 'ani')
      insert(sql, 'ak_pages', { scope: 'org', owner_id: ani, title: 'Halaman', content_json: '{}', created_at: AT, updated_at: AT })
      remove(sql, ani)
      expect(snapshot(sql).ak_pages).toEqual([])
    })
  })

  it('keeps every row in the upgrade, and is protected after it', async () => {
    await inObject(crypto.randomUUID(), (storage) => {
      storage.deleteAll()
      const ani = fill(storage)
      const before = snapshot(storage.sql)
      applyMigrations(storage)
      expect(snapshot(storage.sql)).toEqual(before)
      expect(() => remove(storage.sql, ani)).toThrow(/FOREIGN KEY constraint/)
      expect(snapshot(storage.sql)).toEqual(before)
    })
  })

  it('restores from a backup of 0.1.0, and from one made after the upgrade', async () => {
    const dump = (storage: DurableObjectStorage) => [...dumpChunks(storage.sql, { appName: 'x', username: 'x', now: new Date(AT) })].join('')
    // As tests/backup-dump.test.ts loads one: Durable Objects refuse these three lines.
    const load = (storage: DurableObjectStorage, text: string) => {
      storage.deleteAll()
      const body = text.split('\n').filter((line) => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
      storage.transactionSync(() => { storage.sql.exec('PRAGMA defer_foreign_keys = ON'); storage.sql.exec(body) })
    }
    const old = await inObject(crypto.randomUUID(), (storage) => {
      storage.deleteAll()
      const ani = fill(storage)
      // A backup leaves out short-lived rows.
      return { ani, text: dump(storage), rows: { ...snapshot(storage.sql), ak_telegram_codes: [] } }
    })
    let text = old.text
    for (let round = 0; round < 2; round++) {
      text = await inObject(crypto.randomUUID(), (storage) => {
        load(storage, text)
        applyMigrations(storage)
        expect(snapshot(storage.sql)).toEqual(old.rows)
        expect(() => remove(storage.sql, old.ani)).toThrow(/FOREIGN KEY constraint/)
        return dump(storage)
      })
    }
  })
})

describe('data of release 0.1.1', () => {
  it('keeps every row of every table in the upgrade, MCP tokens without a name included', async () => {
    await inObject(crypto.randomUUID(), (storage) => {
      storage.deleteAll()
      const { sql } = storage
      const ani = fill(storage, RELEASE_0_1_1)
      insert(sql, 'mcp_grants', {
        user_id: ani, client_id: 'manual', resource: 'https://x.test/mcp', scopes: 'mcp:read', config_fp: 'a'.repeat(64), user_fp: 'b'.repeat(64),
        created_at: AT, idle_expires_at: AT + 1, expires_at: AT + 1, last_refreshed_at: AT,
      })
      const all = () => Object.fromEntries(
        sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '!_%' ESCAPE '!' AND name NOT LIKE 'sqlite!_%' ESCAPE '!'").toArray()
          .map(({ name }) => [name, sql.exec(`SELECT * FROM ${name} ORDER BY rowid`).toArray()]),
      )
      const before = all()
      expect(before.users).toHaveLength(2)
      applyMigrations(storage)
      expect(all()).toEqual({ ...before, mcp_grants: before.mcp_grants!.map((row) => ({ ...row, name: '' })) })
      expect(() => remove(sql, ani)).toThrow(/FOREIGN KEY constraint/)
    })
  })
})
