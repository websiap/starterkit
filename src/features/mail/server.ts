// The outbox: other plugins add mail in their own transaction (`enqueueMail`), so their data and its mail are saved
// together; `deliverDue` sends what is due over the SMTP server set in Admin > Pengaturan and tries again later on a
// temporary failure. Runs only inside the Durable Object. The mail plugin has no alarm (a project has at most one): a
// route calls `mailDeliver` through `waitUntil` after a write that enqueued mail, and a project's alarm may call
// `deliverDue` and schedule itself at `nextMailDue`.
import { connect } from 'cloudflare:sockets'
import { administrator, sessionHash } from '@/features/auth/server'
import { getSecret, getSetting } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import { isAddress, type TestMailResult } from './contract'
import { compose, type Mailbox } from './mime'
import { openSmtp, SmtpError, type SmtpConfig, type SmtpSession } from './smtp'
import { navLabel } from '@/app.config'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type DeliveryContext = { storage: Storage; env: object; write: RpcContext['write'] }

export type OutgoingMail = {
  to: string
  subject: string
  text: string
  html?: string | null
  /** What the mail is about (`ruangtim:invitation:12`), to show its status later (`mailStatus`). */
  ref?: string | null
}

export type MailStatus = {
  status: 'pending' | 'sending' | 'sent' | 'failed'
  attempts: number
  lastError: string | null
  createdAt: number
  sentAt: number | null
}

export type DeliveryReport = { sent: number; failed: number; retrying: number }

/** Opens an SMTP session. Tests pass a fake one. */
export type Transport = (config: SmtpConfig, log?: string[]) => Promise<SmtpSession>

export const smtpTransport: Transport = (config, log) => openSmtp(config, connect, undefined, log)

type Row = { id: number; to_address: string; subject: string; text_body: string; html_body: string | null; attempts: number }
type Outcome = { id: number; attempts: number; error: SmtpError | null }

const MINUTE = 60_000
/** Waits before each retry; after the last one the mail is marked failed. */
export const RETRY_DELAYS = [1, 5, 30, 120, 360].map(minutes => minutes * MINUTE)
/** A claim older than this was left by a delivery that died (the Durable Object restarted): send it again. */
const STALE_CLAIM = 10 * MINUTE
/** Sent and failed mail is kept this long for its status, then deleted. */
const KEEP = 30 * 24 * 60 * MINUTE
/** When the settings are incomplete or the password cannot be read, mail waits this long without counting a try. */
const CONFIG_WAIT = 15 * MINUTE
const BATCH = 10
const BATCHES = 10
const SUBJECT_MAX = 300
const BODY_MAX = 200_000

const savedPassword = (sql: SqlStorage) => sql.exec("SELECT 1 FROM settings WHERE key = 'mail.password'").toArray().length > 0

/** Whether mail can be sent: turned on, with a host, a sender, and a saved password. */
export function mailEnabled(sql: SqlStorage): boolean {
  return getSetting(sql, 'mail.enabled') && !!getSetting(sql, 'mail.host') && !!getSetting(sql, 'mail.fromAddress') && savedPassword(sql)
}

/**
 * Adds one mail to the outbox and returns its id. Call it inside the transaction that writes the data the mail is
 * about; then deliver it after the write (`mailDeliver` through `waitUntil`). Throws on a malformed mail: the caller
 * builds it.
 */
export function enqueueMail(sql: SqlStorage, mail: OutgoingMail, now = Date.now()): number {
  if (!isAddress(mail.to)) throw new Error(`Invalid recipient address: ${JSON.stringify(mail.to)}`)
  if (!mail.subject.trim() || mail.subject.length > SUBJECT_MAX) throw new Error('A mail subject must have 1 to 300 characters.')
  if (mail.text.length > BODY_MAX || (mail.html?.length ?? 0) > BODY_MAX) throw new Error('A mail body may have at most 200,000 characters.')
  return sql.exec<{ id: number }>(`INSERT INTO mail_outbox (to_address, subject, text_body, html_body, ref, status, attempts, next_attempt_at, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?) RETURNING id`, mail.to, mail.subject, mail.text, mail.html ?? null, mail.ref ?? null, now, now).one().id
}

/** The newest mail with this `ref`, or null. */
export function mailStatus(sql: SqlStorage, ref: string): MailStatus | null {
  const row = sql.exec<{ status: MailStatus['status']; attempts: number; last_error: string | null; created_at: number; sent_at: number | null }>(
    'SELECT status, attempts, last_error, created_at, sent_at FROM mail_outbox WHERE ref = ? ORDER BY id DESC LIMIT 1', ref).toArray()[0]
  return row ? { status: row.status, attempts: row.attempts, lastError: row.last_error, createdAt: row.created_at, sentAt: row.sent_at } : null
}

/** When `deliverDue` next has work (ms), or null: for a project's alarm. Null while mail is turned off. */
export function nextMailDue(sql: SqlStorage): number | null {
  if (!mailEnabled(sql)) return null
  const row = sql.exec<{ due: number | null }>(`SELECT min(due) AS due FROM (
    SELECT min(next_attempt_at) AS due FROM mail_outbox WHERE status = 'pending'
    UNION ALL SELECT min(claimed_at) + ? FROM mail_outbox WHERE status = 'sending')`, STALE_CLAIM).one()
  return row.due
}

/** The SMTP settings and sender, or why mail cannot go out now. Reads the password, so it runs outside any transaction. */
async function configOf(storage: Storage, env: object): Promise<{ config: SmtpConfig; from: Mailbox } | { error: string }> {
  const sql = storage.sql
  if (!getSetting(sql, 'mail.enabled')) return { error: t('Pengiriman email belum diaktifkan.') }
  const host = getSetting(sql, 'mail.host')
  const fromAddress = getSetting(sql, 'mail.fromAddress')
  if (!host || !fromAddress) return { error: t('Host SMTP dan alamat pengirim belum diisi.') }
  let password: string | null
  try {
    password = await getSecret(storage, env, 'mail.password')
  } catch {
    return { error: t('Kata sandi SMTP tidak bisa dibaca: SETTINGS_KEY belum diatur di server.') }
  }
  if (!password) return { error: t('Kata sandi SMTP belum diisi atau tidak bisa dibaca. Isi lagi di {settings}.', { settings: navLabel('/admin/settings', t('Pengaturan')) }) }
  return {
    config: {
      host, port: getSetting(sql, 'mail.port'), security: getSetting(sql, 'mail.security') === 'starttls' ? 'starttls' : 'tls',
      username: getSetting(sql, 'mail.username'), password, clientName: fromAddress.split('@')[1]!,
    },
    from: { address: fromAddress, name: getSetting(sql, 'mail.fromName') || getSetting(sql, 'site.title') },
  }
}

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

/** Claims up to one batch of due mail. Re-queues stale claims and deletes old finished mail first. */
function claim(storage: Storage, now: number): Row[] {
  return storage.transactionSync(() => {
    const sql = storage.sql
    sql.exec("UPDATE mail_outbox SET status = 'pending', claimed_at = NULL WHERE status = 'sending' AND claimed_at <= ?", now - STALE_CLAIM)
    sql.exec("DELETE FROM mail_outbox WHERE status IN ('sent', 'failed') AND coalesce(sent_at, next_attempt_at) <= ?", now - KEEP)
    if (!mailEnabled(sql)) return []
    const rows = sql.exec<Row>(`SELECT id, to_address, subject, text_body, html_body, attempts FROM mail_outbox
      WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at, id LIMIT ?`, now, BATCH).toArray()
    for (const row of rows) sql.exec("UPDATE mail_outbox SET status = 'sending', claimed_at = ? WHERE id = ?", now, row.id)
    return rows
  })
}

/** Records what happened to each claimed mail: sent (bodies dropped), refused for good, or retried later. */
function record(storage: Storage, outcomes: Outcome[], now: number): DeliveryReport {
  const report: DeliveryReport = { sent: 0, failed: 0, retrying: 0 }
  storage.transactionSync(() => {
    for (const { id, attempts, error } of outcomes) {
      if (!error) {
        storage.sql.exec(`UPDATE mail_outbox SET status = 'sent', attempts = ?, sent_at = ?, claimed_at = NULL, last_error = NULL,
          text_body = '', html_body = NULL WHERE id = ? AND status = 'sending'`, attempts, now, id)
        report.sent++
        continue
      }
      const delay = RETRY_DELAYS[attempts - 1]
      if (error.permanent || delay === undefined) {
        storage.sql.exec(`UPDATE mail_outbox SET status = 'failed', attempts = ?, last_error = ?, claimed_at = NULL, next_attempt_at = ?,
          text_body = '', html_body = NULL WHERE id = ? AND status = 'sending'`, attempts, shortError(error), now, id)
        report.failed++
      } else {
        storage.sql.exec(`UPDATE mail_outbox SET status = 'pending', attempts = ?, last_error = ?, claimed_at = NULL, next_attempt_at = ?
          WHERE id = ? AND status = 'sending'`, attempts, shortError(error), now + delay, id)
        report.retrying++
      }
    }
  })
  return report
}

/** Sends one claimed batch over one SMTP session. */
async function sendBatch(rows: Row[], config: SmtpConfig, from: Mailbox, transport: Transport, now: number): Promise<Outcome[]> {
  let session: SmtpSession
  try {
    session = await transport(config)
  } catch (error) {
    // The server could not be reached or refused the sign-in: every message is tried again later.
    const failure = error instanceof SmtpError && error.code !== null ? new SmtpError(error.message) : new SmtpError(shortError(error))
    return rows.map(row => ({ id: row.id, attempts: row.attempts + 1, error: failure }))
  }
  const outcomes: Outcome[] = []
  try {
    for (const row of rows) {
      try {
        const data = compose({ from, to: row.to_address, subject: row.subject, text: row.text_body, html: row.html_body }, new Date(now))
        await session.send({ from: from.address, to: row.to_address, data })
        outcomes.push({ id: row.id, attempts: row.attempts + 1, error: null })
      } catch (error) {
        outcomes.push({ id: row.id, attempts: row.attempts + 1, error: error instanceof SmtpError ? error : new SmtpError(shortError(error)) })
      }
    }
  } finally {
    await session.close()
  }
  return outcomes
}

/**
 * Delivers the mail that is due, a batch at a time, taking the backup lock only to claim and to record (never across
 * the network). Safe to call any time and from several places: a claimed mail is not claimed again until it is stale.
 */
export async function deliverDue(ctx: DeliveryContext, transport: Transport = smtpTransport, clock: () => number = Date.now): Promise<DeliveryReport> {
  const total: DeliveryReport = { sent: 0, failed: 0, retrying: 0 }
  for (let batch = 0; batch < BATCHES; batch++) {
    const rows = await ctx.write(() => claim(ctx.storage, clock()))
    if (!rows.length) break
    const setup = await configOf(ctx.storage, ctx.env)
    if ('error' in setup) {
      await ctx.write(() => ctx.storage.transactionSync(() => {
        for (const row of rows) {
          ctx.storage.sql.exec(`UPDATE mail_outbox SET status = 'pending', claimed_at = NULL, last_error = ?, next_attempt_at = ?
            WHERE id = ? AND status = 'sending'`, setup.error, clock() + CONFIG_WAIT, row.id)
        }
      }))
      total.retrying += rows.length
      break
    }
    const outcomes = await sendBatch(rows, setup.config, setup.from, transport, clock())
    const report = await ctx.write(() => record(ctx.storage, outcomes, clock()))
    total.sent += report.sent; total.failed += report.failed; total.retrying += report.retrying
    if (rows.length < BATCH) break
  }
  return total
}

/** Admin only: sends one test message now (not through the outbox) with the saved settings, and reports the server's answer. */
export async function sendTestMail(storage: Storage, env: object, token: string | null, to: unknown, transport: Transport = smtpTransport): Promise<TestMailResult> {
  const hash = await sessionHash(token)
  const actor = storage.transactionSync(() => administrator(storage.sql, hash))
  if ('error' in actor) return { error: actor.error, status: actor.status === 401 ? 401 : 403 }
  if (!isAddress(to)) return { error: t('Isi alamat email tujuan yang valid.'), status: 400 }
  const setup = await configOf(storage, env)
  if ('error' in setup) return { error: setup.error, status: 422 }
  const transcript: string[] = []
  let session: SmtpSession | null = null
  try {
    session = await transport(setup.config, transcript)
    const site = getSetting(storage.sql, 'site.title')
    const reply = await session.send({
      from: setup.from.address, to, data: compose({
        from: setup.from, to, subject: t('Email tes dari {site}', { site }),
        text: t('Email ini dikirim dari {settings} > Email (SMTP) di {site}.\n\nJika Anda menerimanya, pengaturan SMTP sudah benar.', { settings: navLabel('/admin/settings', t('Pengaturan')), site }),
      }),
    })
    await session.close()
    session = null
    return { success: true, reply, transcript }
  } catch (error) {
    await session?.close()
    return { error: t('Gagal mengirim: {error}', { error: shortError(error) }), status: 502, transcript }
  }
}
