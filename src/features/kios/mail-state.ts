// Whether the shop's mail goes out (SPEC 27), read from what the starter's outbox already keeps of every mail: its
// status, tries, and last error, 30 days, never in a backup. Failures in the background (a route's `waitUntil`, the
// alarm) are recorded there too, so nothing else is stored. Runs only inside the Durable Object.
import { mailEnabled, mailStatus, RETRY_DELAYS } from '@/features/mail/server'
import { BUYER_LIMITS } from './buyer'
import { MAIL_ROWS, mailReason, type MailReason, type MailTrouble, type OrderMail, type UnsentMail } from './mail-reason'

export const BUYER_CODE_REF = 'kios:buyer-code'
const MINUTE = 60_000
/** Mail due this long ago and still not sent: its delivery died without recording an error. */
const STUCK = 5 * MINUTE
/** The outbox waits this long after a try it does not count (incomplete settings). */
const CONFIG_WAIT = 15 * MINUTE

type Row = { status: 'pending' | 'sending' | 'failed'; attempts: number; last_error: string | null; next_attempt_at: number; created_at: number }
const COLUMNS = 'status, attempts, last_error, next_attempt_at, created_at'

/** When a row's last try failed: the outbox keeps only the time of the next one. */
const failedAt = (r: Row) => (r.status === 'failed' || r.last_error === null ? r.next_attempt_at : r.next_attempt_at - (RETRY_DELAYS[r.attempts - 1] ?? CONFIG_WAIT))

/** When the mail settings were last saved: a failure from before that says nothing about them. */
const settingsSavedAt = (sql: SqlStorage) => {
  const at = sql.exec<{ at: string | null }>("SELECT max(updated_at) AS at FROM settings WHERE key >= 'mail.' AND key < 'mail/'").one().at
  return at ? Date.parse(at) || 0 : 0
}

/**
 * The mails that failed since one last went out, or null while mail works. `forBuyers` leaves out everything a stranger
 * could learn from: the sign-in codes (one is sent only to an address with an order, so its outcome would tell) and an
 * address the server did not take, which says nothing about the shop.
 */
export function mailTrouble(sql: SqlStorage, now = Date.now(), forBuyers = false): MailTrouble | null {
  const only = forBuyers ? `AND ref IS NOT '${BUYER_CODE_REF}'` : ''
  const off = !mailEnabled(sql)
  const waiting = sql.exec<Row>(`SELECT ${COLUMNS} FROM mail_outbox WHERE status IN ('pending', 'sending')
    ${off ? '' : 'AND (last_error IS NOT NULL OR next_attempt_at < ?)'} ${only} ORDER BY next_attempt_at LIMIT ${MAIL_ROWS + 1}`, ...(off ? [] : [now - STUCK])).toArray()
  if (off) return waiting.length ? { since: Math.min(...waiting.map((r) => r.created_at)), count: waiting.length, reason: 'settings' } : null
  const last = sql.exec<Row>(`SELECT ${COLUMNS} FROM mail_outbox WHERE status = 'failed' ${only} ORDER BY next_attempt_at DESC LIMIT 1`).toArray()
  if (!waiting.length && !last.length) return null
  // Mail goes out in the order it is due, so the last ones sent are among the last ones due (the index holds no `sent_at`).
  const sent = sql.exec<{ at: number | null }>(`SELECT max(sent_at) AS at FROM (SELECT sent_at FROM mail_outbox WHERE status = 'sent' ${only} ORDER BY next_attempt_at DESC LIMIT 20)`).one().at ?? 0
  const worked = Math.max(sent, settingsSavedAt(sql))
  const failed = sql.exec<Row>(`SELECT ${COLUMNS} FROM mail_outbox WHERE status = 'failed' AND next_attempt_at > ? ${only} ORDER BY next_attempt_at LIMIT ${MAIL_ROWS + 1}`, worked).toArray()
  const rows = [...waiting, ...failed].filter((r) => failedAt(r) > worked && !(forBuyers && r.last_error?.startsWith('RCPT TO')))
  if (!rows.length) return null
  const newest = [...rows, ...last].reduce((a, b) => (failedAt(b) > failedAt(a) ? b : a))
  return { since: Math.min(...rows.map((r) => r.created_at)), count: rows.length, reason: mailReason(newest.last_error) }
}

/** Paid orders whose access email was given up on after the last retry, and not sent again since. */
export function unsentMail(sql: SqlStorage): UnsentMail {
  const orders = sql.exec<{ ref: string }>(`SELECT ref FROM mail_outbox m WHERE status = 'failed' AND attempts > ? AND ref GLOB 'kios:order:*:paid'
    AND NOT EXISTS (SELECT 1 FROM mail_outbox n WHERE n.ref = m.ref AND n.id > m.id) ORDER BY next_attempt_at DESC LIMIT ${MAIL_ROWS + 1}`, RETRY_DELAYS.length)
    .toArray().map((r) => r.ref.split(':')[2]!)
  return { count: orders.length, orders: orders.slice(0, 5) }
}

export const orderMailRef = (number: string, kind: 'created' | 'paid') => `kios:order:${number}:${kind}`

/** The buyer's newest email about an order; null when the outbox no longer knows it (30 days). */
export function orderMail(sql: SqlStorage, number: string, paid: boolean): OrderMail | null {
  const mail = mailStatus(sql, orderMailRef(number, paid ? 'paid' : 'created'))
  if (!mail) return null
  if (mail.status === 'sent') return { state: 'sent', at: mail.sentAt!, reason: null }
  const reason: MailReason | null = mail.lastError === null ? null : mailReason(mail.lastError)
  return { state: mail.status === 'failed' ? 'failed' : reason ? 'retrying' : 'waiting', at: mail.createdAt, reason }
}

/**
 * After the mail settings were saved: what failed is tried again at once, with a full set of retries, so the warning
 * goes away by itself when the new settings work. Codes that have expired meanwhile are dropped.
 */
export function retryMail(storage: Pick<DurableObjectStorage, 'sql' | 'setAlarm'>, now = Date.now()) {
  const { sql } = storage
  if (!mailEnabled(sql)) return
  sql.exec("DELETE FROM mail_outbox WHERE status = 'pending' AND ref = ? AND created_at <= ?", BUYER_CODE_REF, now - BUYER_LIMITS.codeMinutes * MINUTE)
  const retried = sql.exec("UPDATE mail_outbox SET attempts = 0, last_error = NULL, next_attempt_at = ? WHERE status = 'pending' RETURNING id", now).toArray()
  if (retried.length) void storage.setAlarm(now)
}
