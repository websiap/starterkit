// PO List emails (Durable Object only): the list is locked, payment opened, reminders 3 days and 1 day before a partner's
// deadline, and a cancelled product or period. Links need the store's address, kept on the period when staff act on it
// (`origin`); without one nothing is sent.
import { getSetting } from '@/features/settings/server'
import type { EmailKey } from './email-templates'
import { dateLabel, formatNumber } from './format'
import { queueCustomerMail } from './notifications'
import { poDeadline, type PoPartner } from './po'
import type { PoRow } from './po-admin'
import { poRecap } from './po-list'
import { addDays, dayIn, dayStart } from './report'
import type { TemplateVariables } from './templates'

/** Reminders go out at 08.00 store time. */
const HOUR = 8 * 3_600_000
const DAYS = [3, 1] as const
const COLUMN = { 3: 'reminded_3_for', 1: 'reminded_1_for' } as const
const zone = (sql: SqlStorage) => getSetting(sql, 'shopkit.timezone') as string
const reminderAt = (deadline: string, days: number, timeZone: string) => dayStart(addDays(deadline, -days), timeZone) + HOUR

/** Pieces a partner has not paid. */
export const poOwing = (p: PoPartner) => p.progress.left + p.progress.waiting
const list = (lines: PoPartner['entries'], count: (e: PoPartner['entries'][number]) => number) => lines.filter((e) => count(e) > 0).map((e) => `${formatNumber(count(e))} x ${e.name}${e.variant ? ` (${e.variant})` : ''}`).join('\n')

/** Queues `key` for each partner of the period that `who` picks. */
export function mailPartners(sql: SqlStorage, row: Pick<PoRow, 'id' | 'code'>, key: EmailKey, who: (p: PoPartner) => boolean, extra: TemplateVariables = {}, now = Date.now()) {
  const { origin } = sql.exec<{ origin: string | null }>('SELECT origin FROM shopkit_po_periods WHERE id = ?', row.id).one()
  if (!origin) return
  const recap = poRecap(sql, row.code, now)
  if ('error' in recap) return
  const customers = new Map(sql.exec<{ id: number; customer_id: number | null }>('SELECT id, customer_id FROM shopkit_po_members WHERE period_id = ?', row.id).toArray().map((m) => [m.id, m.customer_id]))
  const { period } = recap
  for (const p of recap.partners) {
    const customerId = customers.get(p.id)
    if (!customerId || !who(p)) continue
    const deadline = poDeadline(period.payUntil, p.extended), made = p.entries.filter((e) => !e.cancelled)
    queueCustomerMail(sql, key, customerId, origin, {
      po_name: period.name, po_link: `${origin}/akun/po/${period.code}`, po_items: list(p.entries, (e) => e.qty), po_total: formatNumber(p.total),
      po_left: formatNumber(poOwing(p)), po_left_items: list(made, (e) => e.qty - e.paid - e.refunded),
      pay_until: deadline ? dateLabel(deadline) : '-', ready_on: period.readyOn ? dateLabel(period.readyOn) : '-', cancel_reason: '-', cancelled_products: '-', ...extra,
    })
  }
}

type Reminded = { id: number; pay_until: string | null; reminded_3_for: string | null; reminded_1_for: string | null }
const membersOf = (sql: SqlStorage, periodId: number) => sql.exec<Reminded>('SELECT id, pay_until, reminded_3_for, reminded_1_for FROM shopkit_po_members WHERE period_id = ?', periodId).toArray()

/**
 * After payment opened, or a deadline moved: plans the period's next reminder. A reminder whose time is already past
 * for a new deadline is left out, not sent late.
 */
export function planReminders(sql: SqlStorage, row: Pick<PoRow, 'id' | 'pay_until'>, now: number) {
  const timeZone = zone(sql)
  let next: number | null = null
  for (const m of membersOf(sql, row.id)) {
    const deadline = poDeadline(row.pay_until, m.pay_until)
    if (deadline) for (const days of DAYS) {
      if (m[COLUMN[days]] === deadline) continue
      const at = reminderAt(deadline, days, timeZone)
      if (at <= now) sql.exec(`UPDATE shopkit_po_members SET ${COLUMN[days]} = ? WHERE id = ?`, deadline, m.id)
      else next = Math.min(next ?? at, at)
    }
  }
  sql.exec('UPDATE shopkit_po_periods SET remind_at = ? WHERE id = ?', next, row.id)
}

/** The alarm's part: reminders due by `now`, each once per deadline, only to partners who still owe something. */
export function sendPoReminders(sql: SqlStorage, now: number) {
  const timeZone = zone(sql)
  for (const row of sql.exec<PoRow>(`SELECT * FROM shopkit_po_periods WHERE status = 'payment' AND remind_at <= ?`, now).toArray()) {
    const due = new Set(membersOf(sql, row.id).filter((m) => {
      const deadline = poDeadline(row.pay_until, m.pay_until)
      return deadline !== null && dayIn(now, timeZone) <= deadline && DAYS.some((days) => m[COLUMN[days]] !== deadline && reminderAt(deadline, days, timeZone) <= now)
    }).map((m) => m.id))
    if (due.size) mailPartners(sql, row, 'po_reminder', (p) => due.has(p.id) && poOwing(p) > 0, {}, now)
    planReminders(sql, row, now) // marks what was sent
  }
}
