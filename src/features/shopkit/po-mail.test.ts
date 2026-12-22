import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { EmailLogRow, EmailTemplateView } from './email-templates'
import { sendPoReminders } from './po-mail'
import { dayStart } from './report'
import { alarm, DAY, dayOf, inMain, poShop } from './po.sample'
import { ORIGIN } from '../../../tests/helpers'

let shop: Awaited<ReturnType<typeof poShop>>, po: Awaited<ReturnType<typeof shop.period>>
type Mail = { to: string; key: string; subject: string; text: string }
/** The PO emails queued since the last look. */
const mail = () => inMain((sql) => {
  const all = sql.exec<Mail>(`SELECT to_address AS "to", ref AS key, subject, text_body AS text FROM mail_outbox WHERE ref LIKE 'shopkit:customer:po_%' ORDER BY id`).toArray()
  sql.exec('DELETE FROM mail_outbox')
  return all.map((m) => ({ ...m, key: m.key.split(':')[2]! }))
})
const sent = async () => (await mail()).map((m) => [m.key, m.to])
const budi = 'budi@example.com', siti = 'siti@example.com'
/** Runs the reminders as if it were 08.00 store time, `before` days before `deadline`. */
const at = (deadline: string, before: number, late = 0) => inMain((sql) => sendPoReminders(sql, dayStart(deadline, 'Asia/Jakarta') - before * DAY + 8 * 3_600_000 + late))

beforeEach(async () => {
  shop = await poShop()
  await inMain((sql) => { for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null) })
  po = await shop.period()
})

describe('locked and opened', () => {
  it('tells everyone with a list once that it is locked, and those who owe that payment opened', async () => {
    await po.fill(shop.budi, [10, 5])
    await po.close()
    await alarm()
    const locked = await mail()
    expect(locked.map((m) => [m.key, m.to])).toEqual([['po_locked', budi]])
    expect(locked[0]!.text).toContain('10 x Buku A\n5 x Buku B')
    expect(locked[0]!.text).toContain(`${ORIGIN}/akun/po/${po.code}`)
    expect(locked[0]!.subject + locked[0]!.text).not.toMatch(/\{\{/)
    await alarm()
    expect(await mail()).toEqual([])
    await po.open()
    expect(await sent()).toEqual([['po_payment', budi]])
    // Moving the deadline is not opening payment again.
    expect((await po.act({ action: 'pay', payUntil: dayOf(Date.now() + 12 * DAY) })).status).toBe(200)
    expect(await mail()).toEqual([])
  })

  it('stays quiet when Kirim Email is unticked', async () => {
    await po.fill(shop.budi, [10])
    await po.close()
    await alarm()
    await mail()
    expect((await po.act({ action: 'pay', payUntil: dayOf(Date.now() + 10 * DAY), sendEmail: false })).status).toBe(200)
    expect((await po.act({ action: 'cancel', reason: 'Batal', sendEmail: false })).status).toBe(200)
    expect(await mail()).toEqual([])
  })
})

describe('reminders', () => {
  const until = () => dayOf(Date.now() + 10 * DAY)
  beforeEach(async () => { await po.fill(shop.budi, [10]); await po.fill(shop.siti, [6, 4]); await po.open(); await mail() })

  it('go out once each, 3 days and 1 day before, only to who has not paid in full', async () => {
    await shop.pay(po, shop.budi, [10])
    await shop.pay(po, shop.siti, [6])
    await mail()
    await at(until(), 3, -1)
    expect(await mail()).toEqual([])
    await at(until(), 3)
    const first = await mail()
    expect(first.map((m) => [m.key, m.to])).toEqual([['po_reminder', siti]])
    expect(first[0]!.text).toContain('4 x Buku B')
    expect(first[0]!.text).not.toContain('Buku A')
    await at(until(), 3, 3_600_000)
    expect(await mail()).toEqual([])
    await at(until(), 1)
    expect(await sent()).toEqual([['po_reminder', siti]])
    await at(until(), 1, 3_600_000)
    expect(await mail()).toEqual([])
  })

  it('the alarm is set for them, and one that is already late is left out', async () => {
    const next = () => inMain((sql) => sql.exec<{ at: number | null }>('SELECT remind_at AS at FROM shopkit_po_periods').one().at)
    expect(await next()).toBe(dayStart(until(), 'Asia/Jakarta') - 3 * DAY + 8 * 3_600_000)
    expect(await inMain((_sql, storage) => storage.getAlarm())).toBeLessThanOrEqual((await next())!)
    // Today is the last day: both times are past.
    await po.act({ action: 'pay', payUntil: dayOf(Date.now() + 7 * 3_600_000) })
    expect(await next()).toBeNull()
    // The alarm itself sends what is due, once.
    await inMain(async (sql, storage) => {
      sql.exec('UPDATE shopkit_po_periods SET pay_until = ?, remind_at = 1', dayOf(Date.now() + 7 * 3_600_000))
      sql.exec('UPDATE shopkit_po_members SET reminded_3_for = NULL, reminded_1_for = NULL')
      await storage.setAlarm(Date.now())
    })
    await alarm()
    expect(await sent()).toEqual([['po_reminder', budi], ['po_reminder', siti]])
    expect(await next()).toBeNull()
  })

  it('a partner with an extension is reminded for their own deadline', async () => {
    const own = dayOf(Date.now() + 20 * DAY)
    await at(until(), 3)
    await mail()
    expect((await po.follow('Siti', { action: 'extend', payUntil: own })).status).toBe(200)
    await at(until(), 1)
    expect(await sent()).toEqual([['po_reminder', budi]])
    await at(own, 3)
    const got = await mail()
    expect(got.map((m) => [m.key, m.to])).toEqual([['po_reminder', siti]])
  })
})

describe('cancelled', () => {
  beforeEach(async () => { await po.fill(shop.budi, [10]); await po.fill(shop.siti, [6, 4]); await po.open(); await mail() })

  it('a product tells who wanted it, and nobody is reminded of it', async () => {
    await shop.pay(po, shop.siti, [6])
    await mail()
    expect((await po.act({ action: 'cancel_item', code: shop.b.code, reason: 'Mesin cetak rusak' })).status).toBe(200)
    const [one, ...rest] = await mail()
    expect([one!.key, one!.to, rest]).toEqual(['po_cancelled', siti, []])
    expect(one!.subject).toContain('Buku B')
    expect(one!.text).toContain('Mesin cetak rusak')
    await at(dayOf(Date.now() + 10 * DAY), 3)
    expect(await sent()).toEqual([['po_reminder', budi]])
  })

  it('the period tells everyone with a list, and ends the reminders', async () => {
    expect((await po.act({ action: 'cancel', reason: 'Kertas tidak datang' })).status).toBe(200)
    const got = await mail()
    expect(got.map((m) => [m.key, m.to]).sort()).toEqual([['po_cancelled', budi], ['po_cancelled', siti]])
    expect(got[0]!.text).toContain('Kertas tidak datang')
    await at(dayOf(Date.now() + 10 * DAY), 3)
    expect(await mail()).toEqual([])
  })
})

it('the templates show only while the feature is on, and Riwayat Email names them', async () => {
  const groups = async () => new Set((await (await shop.send('email-templates')).json<{ templates: EmailTemplateView[] }>()).templates.map((t) => t.group))
  expect(await groups()).toContain('PO List')
  await po.fill(shop.budi, [1])
  await po.open()
  const log = await inMain((sql) => sql.exec<{ ref: string }>(`SELECT ref FROM mail_outbox WHERE ref LIKE '%po_payment%'`).toArray())
  expect(log).toHaveLength(1)
  const rows = (await (await shop.send('email-log')).json<{ items: EmailLogRow[] }>()).items
  expect(rows.map((r) => r.template)).toEqual(expect.arrayContaining(['List Dikunci', 'Pembayaran Dibuka']))
  await inMain((sql) => putSetting(sql, 'shopkit.poList', false, null))
  expect(await groups()).not.toContain('PO List')
})
