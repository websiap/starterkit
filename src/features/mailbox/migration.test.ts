import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { emptyBucket, userId, world } from './fixtures'

// Upgrading a database made by `mailbox_0001_mailbox` (mail owned by accounts) to the shared inbox: the data survives,
// owners go, and deleting an account no longer deletes mail.

afterEach(emptyBucket)

const FIRST = 'mailbox_0001_mailbox'
const SHARED = 'mailbox_0002_shared_inbox'

/** Puts the database back to the schema of `mailbox_0001` (the tables, the FTS table, the triggers), empty. */
function downgrade(storage: DurableObjectStorage) {
  const sql = storage.sql
  for (const trigger of ['insert', 'delete', 'update']) sql.exec(`DROP TRIGGER IF EXISTS mailbox_emails_fts_${trigger}`)
  sql.exec('DROP TABLE IF EXISTS mailbox_emails_fts')
  for (const table of ['mailbox_email_labels', 'mailbox_attachments', 'mailbox_emails', 'mailbox_labels', 'mailbox_aliases']) sql.exec(`DROP TABLE IF EXISTS ${table}`)
  sql.exec("DELETE FROM _migrations WHERE name LIKE 'mailbox\\_%' ESCAPE '\\'")
  // Every migration but the one under test: the others stay recorded, and only mailbox_0001 is pending.
  applyMigrations(storage, migrations.filter(migration => migration.name !== SHARED))
}

describe('mailbox_0002_shared_inbox', () => {
  it('keeps aliases, mail, attachments, labels, and the search index, and drops the owners', async () => {
    await world() // owner = 1, sari = 2, budi = 3
    const stub = env.DB.get(env.DB.idFromName('main'))
    const result = await runInDurableObject(stub, (_, state) => {
      downgrade(state.storage)
      const sql = state.storage.sql
      expect(sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('mailbox_emails')").toArray().map(c => c.name)).toContain('user_id')

      // Old data: sari's alias with two emails (one starred, one with an attachment and two labels), an admin auto alias, and
      // two accounts' labels with the same name.
      sql.exec("INSERT INTO mailbox_aliases (id, user_id, local_part, domain, label, is_auto, created_at) VALUES ('a1', 2, 'sari', 'contoh.id', 'Toko', 0, 100), ('a2', 1, 'auto', 'contoh.id', '', 1, 101)")
      sql.exec(`INSERT INTO mailbox_emails (id, alias_id, user_id, from_address, subject, body_text, snippet, raw_key, html_key, is_starred, has_attachments, received_at)
        VALUES ('e1', 'a1', 2, 'x@y.z', 'Pesanan', 'barang dikirim', 'barang', '2/e1/raw.eml', '2/e1/body.html', 1, 1, 200), ('e2', 'a2', 1, 'q@y.z', 'Faktur', 'tagihan', 'tagihan', '1/e2/raw.eml', NULL, 0, 0, 201)`)
      sql.exec("INSERT INTO mailbox_attachments (id, email_id, filename, r2_key) VALUES ('f1', 'e1', 'a.pdf', '2/e1/att/f1')")
      sql.exec("INSERT INTO mailbox_labels (id, user_id, name, created_at) VALUES ('l1', 2, 'Kerja', 1), ('l2', 1, 'kerja', 2), ('l3', 1, 'Pribadi', 3)")
      sql.exec("INSERT INTO mailbox_email_labels (email_id, label_id) VALUES ('e1', 'l1'), ('e1', 'l2'), ('e2', 'l2'), ('e2', 'l3')")

      applyMigrations(state.storage)

      const rows = <T>(query: string) => sql.exec<T & Record<string, never>>(query).toArray()
      return {
        columns: rows<{ name: string }>("SELECT name FROM pragma_table_info('mailbox_emails')").map(c => c.name),
        aliases: rows<{ id: string; created_by: number | null; label: string }>('SELECT id, created_by, label FROM mailbox_aliases ORDER BY id'),
        emails: rows<{ id: string; subject: string; is_starred: number; raw_key: string; html_key: string | null }>('SELECT id, subject, is_starred, raw_key, html_key FROM mailbox_emails ORDER BY id'),
        attachments: rows<{ id: string; email_id: string; r2_key: string }>('SELECT id, email_id, r2_key FROM mailbox_attachments'),
        labels: rows<{ id: string; name: string }>('SELECT id, name FROM mailbox_labels ORDER BY id'),
        links: rows<{ email_id: string; label_id: string }>('SELECT email_id, label_id FROM mailbox_email_labels ORDER BY email_id, label_id'),
        search: rows<{ email_id: string }>("SELECT email_id FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH 'faktur'"),
        triggers: rows<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'mailbox_%' ORDER BY name").map(t => t.name),
        foreignKeys: rows<{ table: string }>("SELECT \"table\" FROM pragma_foreign_key_list('mailbox_attachments')").map(f => f.table),
      }
    })

    expect(result.columns).not.toContain('user_id')
    // An alias made by hand keeps who made it; an auto-created one has no creator.
    expect(result.aliases).toEqual([{ id: 'a1', created_by: 2, label: 'Toko' }, { id: 'a2', created_by: null, label: '' }])
    expect(result.emails).toEqual([
      { id: 'e1', subject: 'Pesanan', is_starred: 1, raw_key: '2/e1/raw.eml', html_key: '2/e1/body.html' }, // old R2 keys stay valid
      { id: 'e2', subject: 'Faktur', is_starred: 0, raw_key: '1/e2/raw.eml', html_key: null },
    ])
    expect(result.attachments).toEqual([{ id: 'f1', email_id: 'e1', r2_key: '2/e1/att/f1' }])
    // "Kerja" and "kerja" were two accounts' labels: now one, and the emails that had either have it.
    expect(result.labels).toEqual([{ id: 'l1', name: 'Kerja' }, { id: 'l3', name: 'Pribadi' }])
    expect(result.links).toEqual([{ email_id: 'e1', label_id: 'l1' }, { email_id: 'e2', label_id: 'l1' }, { email_id: 'e2', label_id: 'l3' }])
    expect(result.search).toEqual([{ email_id: 'e2' }])
    expect(result.triggers).toEqual(['mailbox_emails_fts_delete', 'mailbox_emails_fts_insert', 'mailbox_emails_fts_update'])
    expect(result.foreignKeys).toEqual(['mailbox_emails'])

    // The rebuilt tables work: the foreign keys cascade, the triggers keep the index, and an account can go without taking mail.
    await runInDurableObject(stub, (_, state) => {
      const sql = state.storage.sql
      sql.exec("DELETE FROM users WHERE id = 2")
      expect(sql.exec('SELECT count(*) AS n FROM mailbox_emails').one().n).toBe(2)
      expect(sql.exec("SELECT created_by FROM mailbox_aliases WHERE id = 'a1'").one().created_by).toBeNull()
      sql.exec("DELETE FROM mailbox_emails WHERE id = 'e1'")
      expect(sql.exec('SELECT count(*) AS n FROM mailbox_attachments').one().n).toBe(0)
      expect(sql.exec("SELECT count(*) AS n FROM mailbox_email_labels WHERE email_id = 'e1'").one().n).toBe(0)
      expect(sql.exec("SELECT count(*) AS n FROM mailbox_emails_fts WHERE email_id = 'e1'").one().n).toBe(0)
      sql.exec("DELETE FROM mailbox_aliases WHERE id = 'a2'")
      expect(sql.exec('SELECT count(*) AS n FROM mailbox_emails').one().n).toBe(0)
    })
    expect(await userId('owner')).toBe(1)
  })

  it('runs on a fresh database too, and leaves the migration recorded once', async () => {
    await world()
    const names = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec<{ name: string }>("SELECT name FROM _migrations WHERE name LIKE 'mailbox\\_%' ESCAPE '\\' ORDER BY name").toArray().map(row => row.name))
    expect(names).toEqual([FIRST, SHARED])
  })
})
