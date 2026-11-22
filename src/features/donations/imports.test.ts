import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { DONATION_FIELDS, GROUP_FIELDS } from './import-fields'
import type { ImportRecord } from '@/ui/paste/mapping'
import { guessMapping } from '@/ui/paste/mapping'

// Imports by paste (PLAN phase 7 item 3): the legacy DonasiAja templates import through header aliases, the preview
// answers per-cell problems, the save is all-or-nothing and idempotent, and imported history creates no external
// effect (no money event, task, or message).

const PASS = 'Permanent-member-123!'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

async function setup(currency: 'IDR' | 'MYR' = 'IDR') {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const viewer = await member(admin, '081100000002', 'Siti CS')
  const category = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: { id: number }[] }>()
  const made = await (await call('/api/admin/kampanye', { method: 'POST', cookie: admin,
    body: { title: 'Santunan Yatim Ramadhan', categoryId: category.categories[0]!.id, currency } })).json<{ campaign: { id: number } }>()
  await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
  const group = await (await call('/api/operasional/grup', { method: 'POST', cookie: admin, body: { name: 'Santunan Ramadhan', csVisible: false } })).json<{ group: { id: number } }>()
  return { admin, viewer, campaignId: made.campaign.id, groupId: group.group.id }
}

/** What the browser does after the person pastes: the legacy header row is mapped to the field ids by the starter's
 *  own matcher, so these tests exercise the aliases and not a private mapping. */
const mapRows = (fields: typeof DONATION_FIELDS, rows: Record<string, string>[]): ImportRecord[] => {
  const headers = Object.keys(rows[0]!)
  const mapping = guessMapping(fields, headers)
  return rows.map(row => Object.fromEntries(fields.map(field => {
    const column = mapping[field.id]
    return [field.id, column === null || column === undefined ? '' : row[headers[column]] ?? '']
  })))
}

const legacyRow = (over: Record<string, string> = {}) => ({
  invoice_id: 'INV-0301-001', user_id: '', name: 'Ahmad Fauzi', whatsapp: '0812-3450-4501', email: '', comment: 'Semoga berkah',
  anonim: '0', nominal: '250000', status: 'success', payment_code: 'bca', payment_number: '', payment_account: '', date: '2026-03-01 08:12',
  ...over,
})

const donationRows = (rows: Record<string, string>[]) => mapRows(DONATION_FIELDS, rows)
const groupRows = (rows: Record<string, string>[]) => mapRows(GROUP_FIELDS, rows)

const save = (cookie: string, targetId: number, records: unknown[], key: string) =>
  call('/api/admin/impor/donasi', { method: 'POST', cookie, body: { action: 'save', targetId, key, records } })

const preview = (cookie: string, targetId: number, records: unknown[]) =>
  call('/api/admin/impor/donasi', { method: 'POST', cookie, body: { action: 'preview', targetId, records } })

const donation = async (invoice: string) => (await inMain(sql => sql.exec<{
  principal: string; status: string; paid_at: number | null; created_at: number; bank_label: string | null
  anonim: number; prayer: string; whatsapp: string; currency: string; intent: string
}>('SELECT principal, status, paid_at, created_at, bank_label, anonim, prayer, whatsapp, currency, intent FROM donations_donations WHERE invoice = ?', invoice).toArray()[0]))

describe('donation paste import', () => {
  it('imports the legacy 13-column template, keeps paid history inert, and replays a retried save', async () => {
    const { admin, campaignId } = await setup()
    const records = donationRows([
      legacyRow(),
      legacyRow({ invoice_id: 'INV-0302-004', name: 'Budi Santoso', whatsapp: '0813 4420 442', nominal: '1.000.000', status: 'waiting', date: '02/03/2026' }),
    ])

    const checked = await preview(admin, campaignId, records)
    expect(checked.status).toBe(200)
    expect((await checked.json<{ issues: unknown[] }>()).issues).toEqual([])

    const saved = await save(admin, campaignId, records, 'impor-test-key-0001')
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ saved: 2, replay: false })

    const paid = (await donation('INV-0301-001'))!
    expect(paid.principal).toBe('250000')
    expect(paid.status).toBe('paid')
    expect(paid.paid_at).toBe(Date.parse('2026-03-01T08:12:00+07:00'))
    expect(paid.created_at).toBe(Date.parse('2026-03-01T08:12:00+07:00'))
    expect(paid.bank_label).toBe('bca')
    expect(paid.whatsapp).toBe('6281234504501')
    expect(paid.currency).toBe('IDR')
    expect(paid.intent).toBe('import')
    expect(paid.prayer).toBe('Semoga berkah')

    const waiting = (await donation('INV-0302-004'))!
    expect(waiting.principal).toBe('1000000')
    expect(waiting.status).toBe('pending')
    expect(waiting.paid_at).toBeNull()
    expect(waiting.created_at).toBe(Date.parse('2026-03-02T00:00:00+07:00'))

    // Imported history is inert: no money event, task or message, and one audit row for the import itself.
    const effects = await inMain(sql => ({
      events: sql.exec('SELECT 1 FROM donations_money_events').toArray().length,
      tasks: sql.exec('SELECT 1 FROM donations_tasks').toArray().length,
      occurrences: sql.exec('SELECT 1 FROM donations_schedule_occurrences').toArray().length,
      audit: sql.exec<{ action: string; note: string }>("SELECT action, note FROM donations_audit WHERE action = 'import.donations'").toArray(),
    }))
    expect(effects.events).toBe(0)
    expect(effects.tasks).toBe(0)
    expect(effects.occurrences).toBe(0)
    expect(effects.audit).toHaveLength(1)
    expect(effects.audit[0]!.note).toContain('2 baris')

    // A retried save carrying the same key replays its result instead of inserting the rows twice.
    const replay = await save(admin, campaignId, records, 'impor-test-key-0001')
    expect(await replay.json()).toEqual({ saved: 2, replay: true })
    expect(await inMain(sql => sql.exec('SELECT 1 FROM donations_donations').toArray().length)).toBe(2)

    const history = await (await call('/api/admin/impor', { cookie: admin })).json<{ history: { kind: string; rowsSaved: number; actorName: string }[]; campaigns: { id: number }[] }>()
    expect(history.campaigns.some(entry => entry.id === campaignId)).toBe(true)
    expect(history.history[0]).toMatchObject({ kind: 'donations', rowsSaved: 2 })
  })

  it('answers per-cell problems and saves nothing when one row is wrong', async () => {
    const { admin, campaignId } = await setup()
    await save(admin, campaignId, donationRows([legacyRow()]), 'impor-test-key-0002')
    const records = donationRows([
      legacyRow({ invoice_id: 'INV-0301-001' }),
      legacyRow({ invoice_id: 'INV-0309-009', nominal: '250.000,50' }),
      legacyRow({ invoice_id: 'INV-0310-010', status: 'entah' }),
      legacyRow({ invoice_id: 'INV-0311-011', date: '2026-13-40' }),
      legacyRow({ invoice_id: 'INV-0312-012', whatsapp: '12345' }),
      legacyRow({ invoice_id: 'INV-0312-012', name: 'Ganda' }),
    ])
    const checked = await (await preview(admin, campaignId, records)).json<{ issues: { row: number; field?: string; message: string }[] }>()
    expect(checked.issues.filter(issue => issue.row === 0).map(issue => issue.field)).toEqual(['invoice'])
    expect(checked.issues.find(issue => issue.row === 1)?.field).toBe('amount')
    expect(checked.issues.find(issue => issue.row === 2)?.field).toBe('status')
    expect(checked.issues.find(issue => issue.row === 3)?.field).toBe('date')
    expect(checked.issues.find(issue => issue.row === 4)?.field).toBe('wa')
    expect(checked.issues.find(issue => issue.row === 5)?.field).toBe('invoice')

    const rejected = await save(admin, campaignId, records, 'impor-test-key-0003')
    expect(rejected.status).toBe(400)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM donations_donations').toArray().length)).toBe(1)
  })

  it('reads MYR whole units and refuses a fraction, and stays admin-only', async () => {
    const { admin, viewer, campaignId } = await setup('MYR')
    const saved = await save(admin, campaignId, donationRows([legacyRow({ invoice_id: 'INV-MYR-001', nominal: '150', status: 'lunas' })]), 'impor-test-key-0004')
    expect(saved.status).toBe(200)
    expect((await donation('INV-MYR-001'))!.principal).toBe('15000')

    const fraction = await (await preview(admin, campaignId, donationRows([legacyRow({ invoice_id: 'INV-MYR-002', nominal: '150.50' })]))).json<{ issues: { field?: string }[] }>()
    expect(fraction.issues[0]!.field).toBe('amount')
    // A whole number whose thousands separator is a dot stays a whole number.
    const dotted = await (await preview(admin, campaignId, donationRows([legacyRow({ invoice_id: 'INV-MYR-003', nominal: '1.500' })]))).json<{ issues: unknown[] }>()
    expect(dotted.issues).toEqual([])

    expect((await preview(viewer, campaignId, donationRows([legacyRow()]))).status).toBe(403)
    expect((await save(viewer, campaignId, donationRows([legacyRow()]), 'impor-test-key-0005')).status).toBe(403)
    expect((await call('/api/admin/impor', { cookie: viewer })).status).toBe(403)
  })
})

describe('contact paste import', () => {
  const groupSave = (cookie: string, groupId: number, records: unknown[], key: string) =>
    call('/api/admin/impor/kontak', { method: 'POST', cookie, body: { action: 'save', targetId: groupId, key, records } })
  const groupPreview = (cookie: string, groupId: number, records: unknown[]) =>
    call('/api/admin/impor/kontak', { method: 'POST', cookie, body: { action: 'preview', targetId: groupId, records } })

  it('adds the pasted rows to the group, merges a known number, and refuses a duplicate', async () => {
    const { admin, groupId } = await setup()
    await call('/api/operasional/kontak', { method: 'POST', cookie: admin, body: { name: 'Hasan Basri', whatsapp: '081233013301', salutation: '', groups: [] } })
    const raw = [
      { name: 'Hasan Basri', whatsapp: '0812-3301-3301', sapaan: 'Bapak' },
      { name: 'Nur Aini', whatsapp: '085722902290', sapaan: 'Ibu' },
    ]
    expect((await groupPreview(admin, groupId, groupRows(raw))).status).toBe(200)

    const saved = await groupSave(admin, groupId, groupRows(raw), 'impor-grup-key-0001')
    expect(await saved.json()).toEqual({ saved: 2, replay: false })

    const members = await inMain(sql => sql.exec<{ whatsapp: string; name: string }>(
      'SELECT c.whatsapp, c.name FROM donations_contact_members AS m JOIN donations_contacts AS c ON c.id = m.contact_id WHERE m.group_id = ? ORDER BY c.whatsapp', groupId).toArray())
    expect(members).toEqual([
      { whatsapp: '6281233013301', name: 'Hasan Basri' },
      { whatsapp: '6285722902290', name: 'Nur Aini' },
    ])
    // The number that already existed was merged, not duplicated.
    expect(await inMain(sql => sql.exec('SELECT 1 FROM donations_contacts').toArray().length)).toBe(2)

    const again = await (await groupPreview(admin, groupId, groupRows(raw))).json<{ issues: { field?: string }[] }>()
    expect(again.issues.map(issue => issue.field)).toEqual(['wa', 'wa'])

    const replay = await groupSave(admin, groupId, groupRows(raw), 'impor-grup-key-0001')
    expect(await replay.json()).toEqual({ saved: 2, replay: true })
    expect(await inMain(sql => sql.exec('SELECT 1 FROM donations_contact_members').toArray().length)).toBe(2)
  })
})
