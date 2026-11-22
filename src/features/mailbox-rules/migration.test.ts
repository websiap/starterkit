import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { setup } from '../mailbox/fixtures'

// Upgrading the rules table of `mailbox-rules_0001_rules` to Telegram per rule and the `any` condition: the rules survive,
// and while Telegram forwarding was on (it sent every stored message), a last rule keeps sending everything.

const TELEGRAM = 'mailbox-rules_0002_telegram'
type Row = { name: string; field: string; value: string; action: string; telegram: number; telegram_format: string; position: number; hits: number }

/** The rules table as `mailbox-rules_0001_rules` made it, with one rule, and Telegram forwarding on or off; then the upgrade. */
async function upgrade(telegramOn: boolean) {
  await setup()
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const sql = state.storage.sql
    sql.exec('DROP TABLE mailbox_rules')
    sql.exec("DELETE FROM _migrations WHERE name LIKE 'mailbox-rules\\_%' ESCAPE '\\'")
    applyMigrations(state.storage, migrations.filter(migration => migration.name !== TELEGRAM))
    expect(sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('mailbox_rules')").toArray().map(c => c.name)).not.toContain('telegram')
    sql.exec(`INSERT INTO mailbox_rules (id, position, name, field, match, value, action, hits, created_at)
      VALUES ('00000000-0000-4000-8000-000000000001', 3, 'Iklan', 'from', 'ends', '@toko.example', 'drop', 7, 100)`)
    if (telegramOn) sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('telegram.enabled', 'true', '')")
    applyMigrations(state.storage, migrations)
    return sql.exec<Row>('SELECT name, field, value, action, telegram, telegram_format, position, hits FROM mailbox_rules ORDER BY position').toArray()
  })
}

describe(TELEGRAM, () => {
  it('keeps the rules, and adds a last rule sending everything while forwarding was on', async () => {
    const rows = await upgrade(true)
    expect(rows).toEqual([
      { name: 'Iklan', field: 'from', value: '@toko.example', action: 'drop', telegram: 0, telegram_format: 'full', position: 3, hits: 7 },
      { name: 'Semua surat ke Telegram', field: 'any', value: '', action: 'store', telegram: 1, telegram_format: 'full', position: 4, hits: 0 },
    ])
  })

  it('adds nothing while forwarding was off', async () => {
    expect((await upgrade(false)).map(row => row.name)).toEqual(['Iklan'])
  })
})
