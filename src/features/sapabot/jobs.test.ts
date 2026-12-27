// The recurring jobs start by themselves, and the deletion after 90 days keeps to the Free Plan.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { abortAllDurableObjects, env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { PURGE_AGE_MS, PURGE_BATCH, PURGE_PER_NIGHT, purgeOldMessages } from './automation/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { inDatabase } from './testing'

const DAY_MS = 86_400_000
const RECURRING = ['followup_sweep', 'nightly_maintenance', 'watchdog_check']
const main = () => env.DB.get(env.DB.idFromName('main'))
const pending = () => inDatabase(({ sql }) => sql.exec<{ kind: string }>("SELECT kind FROM sb_jobs WHERE state = 'pending' ORDER BY kind").toArray().map(r => r.kind))
const alarm = () => runInDurableObject(main(), (_, { storage }) => storage.getAlarm())
/** `n` messages in conversation `id`, all of this age. */
const oldMessages = (sql: SqlStorage, id: string, n: number, age = PURGE_AGE_MS + DAY_MS) => {
  sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES (?, 'telegram', ?, 1, 1)", id, id)
  sql.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < ?)
    INSERT INTO sb_messages (id, conversation_id, role, content, created_at) SELECT ? || n, ?, 'user', 'x', ? + n FROM i`, n, id, id, Date.now() - age)
}
const left = (id: string) => inDatabase(({ sql }) => sql.exec('SELECT count(*) AS n FROM sb_messages WHERE conversation_id = ?', id).one().n)
afterEach(() => vi.useRealTimers())

describe('the schedules', () => {
  it('begin with the first account, before anybody opens a page', async () => {
    expect(await alarm()).toBeNull()
    await bootstrapAdmin()
    expect(await pending()).toEqual(RECURRING)
    expect(await alarm()).toBeGreaterThan(Date.now())
    await call('/')
    expect(await pending()).toEqual(RECURRING)
  })

  it('begin after an update or a restore, with the first write: the alarm is not in a backup', async () => {
    await bootstrapAdmin()
    // As a restore leaves it: the rows are there, one of them long due, and the object has no alarm.
    await runInDurableObject(main(), async (_, { storage }) => {
      storage.sql.exec("UPDATE sb_jobs SET run_at = ? WHERE kind = 'watchdog_check'", Date.now() + 1000)
      await storage.deleteAlarm()
    })
    await abortAllDurableObjects()
    await call('/')
    await database(env).sapabotGetOrCreateConv('telegram', '1')
    expect(await alarm()).toBeLessThan(Date.now() + 60_000)
    expect(await pending()).toEqual(RECURRING)
  })

  it('go on after a job that failed for good', async () => {
    await bootstrapAdmin()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await inDatabase(({ sql }) => {
      sql.exec("CREATE TRIGGER broken BEFORE DELETE ON sb_messages BEGIN SELECT RAISE(ABORT, 'down'); END")
      oldMessages(sql, 'c1', 1)
    })
    for (let attempt = 0; attempt < 3; attempt++) {
      await inDatabase(({ sql }) => sql.exec("UPDATE sb_jobs SET run_at = 1 WHERE kind = 'nightly_maintenance' AND state = 'pending'"))
      await runDurableObjectAlarm(main())
    }
    expect(await inDatabase(({ sql }) => sql.exec("SELECT count(*) AS n FROM sb_jobs WHERE state = 'failed'").one().n)).toBe(1)
    expect(await pending()).toEqual(RECURRING)
    vi.restoreAllMocks()
  })
})

describe('the deletion after 90 days', () => {
  it('runs at night in portions, spares open tickets and newer messages, and tidies the queue', async () => {
    await bootstrapAdmin()
    await inDatabase(({ sql }) => {
      oldMessages(sql, 'old', PURGE_PER_NIGHT + 100)
      oldMessages(sql, 'ticket', 3, PURGE_AGE_MS + 9 * DAY_MS)
      oldMessages(sql, 'solved', 3, PURGE_AGE_MS + 9 * DAY_MS)
      oldMessages(sql, 'new', 3, PURGE_AGE_MS - DAY_MS)
      sql.exec("INSERT INTO sb_tickets (id, conversation_id, summary, status, created_at) VALUES ('t1', 'ticket', 'x', 'open', 1), ('t2', 'solved', 'x', 'resolved', 1), ('t3', NULL, 'x', 'open', 1)")
      sql.exec("INSERT INTO sb_jobs (kind, state, run_at, created_at, updated_at) VALUES ('mail_delivery', 'succeeded', 1, 1, 1)")
    })
    const night = async () => {
      await inDatabase(({ sql }) => sql.exec("UPDATE sb_jobs SET run_at = 1 WHERE kind = 'nightly_maintenance' AND state = 'pending'"))
      await runDurableObjectAlarm(main())
    }
    await night()
    expect([await left('old'), await left('ticket'), await left('solved'), await left('new')]).toEqual([103, 3, 0, 3])
    expect(await inDatabase(({ sql }) => sql.exec("SELECT count(*) AS n FROM sb_jobs WHERE kind = 'mail_delivery'").one().n)).toBe(0)
    await night()
    expect([await left('old'), await left('ticket')]).toEqual([0, 3])
    // The team closed the ticket: nothing keeps the messages any more.
    await database(env).sapabotResolveTicket('t1', null)
    await night()
    expect(await left('ticket')).toBe(0)
  })

  it('writes at most a third of what the Free Plan allows in a day', async () => {
    const perMessage = await inDatabase(({ sql }) => {
      oldMessages(sql, 'cost', PURGE_BATCH)
      expect(purgeOldMessages(sql)).toBe(PURGE_BATCH)
      // The local runtime counts one row for a deleted message; the Free Plan may count each index too.
      return 1 + Number(sql.exec("SELECT count(*) AS n FROM pragma_index_list('sb_messages')").one().n)
    })
    expect(perMessage * PURGE_PER_NIGHT).toBeLessThan(100_000 / 3)
  })
})

it('updates a v0.1.2 installation with old data (sapabot_0008_attachments)', async () => {
  const OLD_WORDS = JSON.stringify('refund, komplain, bicara admin, hubungi manusia')
  const update = (words: string) => runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    // Rewind to v0.1.2: the state before 0008.
    sql.exec('ALTER TABLE sb_messages DROP COLUMN media_ref')
    sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0008_attachments'")
    oldMessages(sql, 'c1', 2, DAY_MS)
    sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('sapabot.escalationKeywords', ?, ''), ('sapabot.botName', '\"Bot\"', '')", words)
    applyMigrations(storage)
    return {
      messages: sql.exec('SELECT id, media_ref FROM sb_messages ORDER BY id').toArray(),
      settings: sql.exec('SELECT key, value FROM settings ORDER BY key').toArray(),
    }
  })
  const bot = { key: 'sapabot.botName', value: '"Bot"' }
  expect(await update(OLD_WORDS)).toEqual({ messages: [{ id: 'c11', media_ref: null }, { id: 'c12', media_ref: null }], settings: [bot] })
  // A list that the owner changed stays.
  const own = JSON.stringify('refund, komplain')
  expect((await update(own)).settings).toEqual([bot, { key: 'sapabot.escalationKeywords', value: own }])
})
