import { getSetting } from '@/features/settings/read'
import { changing, communityOf, seeing } from './access'
import { writeAudit } from './audit'
import { monthTotals } from './book'
import {
  LINK_GONE, SEES, TOO_MANY, addMonths, asRecord, invalid, isError, itemsText, notFound,
  type AppError, type Billing, type CashMonth, type HouseView, type LinkPage, type LinkSettings,
} from './contract'
import { newToken } from './counter'
import { duesOf } from './dues'
import { arrears, ledger, markBilled, sumLeft } from './ledger'
import { houseLetters } from './letters'
import { published, upcoming } from './news'
import { paymentsPage } from './payments'
import { houseProofs } from './proofs'
import { houseRonda } from './ronda'
import { houseOf, linkToken } from './session'
import { today } from './time'

// Billing (SPEC 5.5) and what residents see through the link and a house code (SPEC 9).

const HOUR = 3_600_000, SESSION = 24 * HOUR, WINDOW = HOUR / 4, PER_ADDRESS = 10, PER_LINK = 100

const linkRow = (sql: SqlStorage) => sql.exec<{ token: string; show_cash: number }>('SELECT token, show_cash FROM bukuwarga_link WHERE id = 1').one()

// ---------- Billing ----------

/** Houses that owe something, with what a billing message needs. Read from memory (ledger.ts). */
export function billing(sql: SqlStorage, userId: number): Billing | AppError {
  const actor = seeing(sql, userId, 'dues')
  if (isError(actor)) return actor
  const { houses } = ledger(sql), phones = SEES[actor.role].includes('houses')
  const items = [...arrears(sql, today(sql))].map(([id, late]) => {
    const { number, rt, headName, phone, billedAt } = houses.get(id)!
    return { id, number, rt, headName, ...(phones ? { phone } : {}), total: sumLeft(late), months: itemsText(late), billedAt }
  })
  return { items, total: items.reduce((sum, row) => sum + row.total, 0), template: getSetting(sql, 'bukuwarga.billingMessage'), link: linkToken(sql), community: communityOf(sql).name }
}
export function houseBilled(sql: SqlStorage, userId: number, id: number): { billedAt: string } | AppError {
  const actor = changing(sql, userId, 'dues', 'dues')
  if (isError(actor)) return actor
  if (!ledger(sql).houses.has(id)) return notFound('Rumah')
  const billedAt = today(sql)
  markBilled(sql, id, billedAt)
  return { billedAt }
}

// ---------- The link, for officers ----------

const settingsOf = (sql: SqlStorage): LinkSettings => { const row = linkRow(sql); return { token: row.token, showCash: row.show_cash === 1 } }
export function getLink(sql: SqlStorage, userId: number): LinkSettings | AppError {
  const actor = seeing(sql, userId, 'dues')
  return isError(actor) ? actor : settingsOf(sql)
}
export function saveLink(sql: SqlStorage, userId: number, value: unknown): LinkSettings | AppError {
  const actor = changing(sql, userId, 'admin', 'dues')
  if (isError(actor)) return actor
  const { showCash } = asRecord(value)
  if (typeof showCash !== 'boolean') return invalid('Pilihan tidak valid.')
  sql.exec('UPDATE bukuwarga_link SET show_cash = ? WHERE id = 1', showCash ? 1 : 0)
  return settingsOf(sql)
}
/** The old link stops at once, with the house sessions opened through it. */
export function replaceLink(sql: SqlStorage, userId: number): LinkSettings | AppError {
  const actor = changing(sql, userId, 'admin', 'dues')
  if (isError(actor)) return actor
  sql.exec('UPDATE bukuwarga_link SET token = ? WHERE id = 1', newToken())
  sql.exec('DELETE FROM bukuwarga_house_sessions')
  writeAudit(sql, actor, 'general', 'Link warga diganti', 'Link warga')
  return settingsOf(sql)
}

// ---------- The link, for residents ----------

/** The page behind the link, kept in memory for one local date. `afterWrite` (plugin.ts) drops it after every write that may change it. */
const pages = new WeakMap<SqlStorage, { token: string; today: string; page: LinkPage }>()
export const forgetLinkPage = (sql: SqlStorage) => { pages.delete(sql) }

export function linkPage(sql: SqlStorage, token: string): LinkPage | null {
  const date = today(sql), known = pages.get(sql)
  if (known?.today === date) return known.token === token ? known.page : null
  const link = linkRow(sql), month = date.slice(0, 7), last = addMonths(month, -1)
  const cash = (of: string): CashMonth => ({ month: of, ...monthTotals(sql, of) })
  const before = cash(last)
  const page: LinkPage = {
    community: communityOf(sql),
    cash: link.show_cash === 1 ? { current: cash(month), last: before.closing || before.totalIn || before.totalOut ? before : null } : null,
    events: upcoming(sql, date).map(({ title, time, place, repeat, next }) => ({ title, time, place, repeat, next })),
    announcements: published(sql),
  }
  pages.set(sql, { token: link.token, today: date, page })
  return link.token === token ? page : null
}

/**
 * Opens a session for the house with `code`. `session` is the hash of a token the Worker made and puts in the cookie.
 * Ten wrong codes from one address in 15 minutes, or 100 on the link, stop every code, right ones too.
 */
export function houseLogin(sql: SqlStorage, token: string, code: string, address: string, session: string): { opened: true } | AppError {
  if (linkToken(sql) !== token) return { error: LINK_GONE, status: 404 }
  const now = Date.now(), keys = [[`alamat:${address}`, PER_ADDRESS], ['link', PER_LINK]] as const
  sql.exec('DELETE FROM bukuwarga_attempts WHERE reset_at <= ?', now)
  for (const [key, max] of keys) {
    if ((sql.exec<{ attempts: number }>('SELECT attempts FROM bukuwarga_attempts WHERE key = ?', key).toArray()[0]?.attempts ?? 0) >= max) return { error: TOO_MANY, status: 429 }
  }
  const house = sql.exec<{ id: number }>('SELECT id FROM bukuwarga_houses WHERE code = ? AND archived_at IS NULL', code.replace(/[\s-]/g, '').toUpperCase()).toArray()[0]
  if (!house) {
    for (const [key] of keys) sql.exec('INSERT INTO bukuwarga_attempts (key, attempts, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1', key, now + WINDOW)
    return invalid('Kode tidak cocok.')
  }
  sql.exec('DELETE FROM bukuwarga_house_sessions WHERE expires_at <= ?', now)
  sql.exec('INSERT INTO bukuwarga_house_sessions (token_hash, house_id, expires_at) VALUES (?, ?, ?)', session, house.id, now + SESSION)
  return { opened: true }
}
export function houseLogout(sql: SqlStorage, session: string): { closed: true } {
  sql.exec('DELETE FROM bukuwarga_house_sessions WHERE token_hash = ?', session)
  return { closed: true }
}

export function houseView(sql: SqlStorage, token: string, session: string): HouseView | null {
  const house = houseOf(sql, token, session)
  return house === null ? null : { community: communityOf(sql), account: getSetting(sql, 'bukuwarga.account'), today: today(sql), dues: duesOf(sql, house)!, payments: paymentsPage(sql, '?size=50', house).items, proofs: houseProofs(sql, house), letters: houseLetters(sql, house), ronda: houseRonda(sql, house) }
}
