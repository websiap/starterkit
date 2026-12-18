// Alerts (SPEC section 9): runs inside the Db Durable Object. An event (`raiseAlert`) is recorded in the transaction
// that found it, so it is never lost or doubled; the alarm sends it afterwards (`deliverAlerts`), outside the lock.
// One alert per event, no repeats: a Telegram message that failed stays failed. Email goes through the starter's
// outbox (mail plugin), which retries a temporary SMTP failure of that one message.
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import { deliverDue, enqueueMail, mailEnabled } from '@/features/mail/server'
import type { RpcContext } from '@/server/plugin'
import { KIND_LABELS, LOG_KEEP, type AlertEntry, type AlertKind, type AlertsOverview, type TestResult } from './contract'
import { sendTelegram, TelegramError, type TelegramTarget } from './telegram'

export const ALERT_LIMITS = {
  /** Telegram messages per alarm, out of its 40 requests. The rest go next alarm. */
  perAlarm: 5,
  /** A message claimed by an alarm that died: marked failed, never sent again. */
  staleMs: 10 * 60_000,
} as const

const iso = (ms: number) => new Date(ms).toISOString()
const SWITCH = { down: 'alerts.down', up: 'alerts.up', lost: 'alerts.lost', vuln: 'alerts.vuln', schedule: 'alerts.schedule' } as const

const telegramSetUp = (sql: SqlStorage) =>
  !!getSetting(sql, 'alerts.chatId').trim() && sql.exec("SELECT 1 FROM settings WHERE key = 'alerts.botToken'").toArray().length > 0
const emailTo = (sql: SqlStorage) => getSetting(sql, 'alerts.email').trim()

export type AlertEvent =
  | { kind: Exclude<AlertKind, 'test' | 'schedule'>; site: { id: number; name: string; url: string | null }; detail: string }
  // A schedule's result (SPEC section 10): the schedule's name stands where a site's would; `outcome` finishes the first line.
  | { kind: 'schedule'; schedule: string; outcome: string; detail: string }

/** The message: a first line that names the event, then what was found, then the site's address. */
export function alertText(event: AlertEvent | { kind: 'test' }): string {
  if (event.kind === 'test') return '✅ Peringatan Jagawp sampai ke sini.'
  if (event.kind === 'schedule') return [`🗓️ Jadwal ${event.schedule}: ${event.outcome}`, event.detail].filter(Boolean).join('\n')
  const icon = { down: '🔴', up: '🟢', lost: '🟠', vuln: '🛡️' }[event.kind]
  return [`${icon} ${event.site.name}: ${KIND_LABELS[event.kind].toLowerCase()}`, event.detail, event.site.url ?? ''].filter(Boolean).join('\n')
}

/**
 * Records an alert, in the caller's write. A kind that is turned off records nothing (TC-25). Telegram waits for the
 * alarm; email is handed to the outbox now, so it is sent with the same transaction's data.
 */
export function raiseAlert(sql: SqlStorage, event: AlertEvent | { kind: 'test' }, now = Date.now()): number | null {
  if (event.kind !== 'test' && !getSetting(sql, SWITCH[event.kind])) return null
  const text = alertText(event)
  const to = emailTo(sql)
  // What the entry is about: a site, a schedule (named, no site), or nothing (the test message).
  const subject = event.kind === 'test' ? null : event.kind === 'schedule' ? { id: null, name: event.schedule } : event.site
  const id = sql.exec<{ id: number }>(`INSERT INTO alr_log (created_at, kind, site_id, site_name, text, telegram, email) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    iso(now), event.kind, subject?.id ?? null, subject?.name ?? '', text, telegramSetUp(sql) ? 'pending' : 'off', to && mailEnabled(sql) ? 'queued' : 'off').one().id
  if (to && mailEnabled(sql)) {
    try {
      enqueueMail(sql, { to, subject: text.split('\n')[0]!.replace(/^\S+\s/, ''), text, ref: `alerts:${id}` }, now)
    } catch (error) {
      // A malformed address cannot pass the setting's check; an error here must not undo the event that raised it.
      sql.exec("UPDATE alr_log SET email = 'failed', email_error = ? WHERE id = ?", error instanceof Error ? error.message.slice(0, 200) : 'Email tidak bisa dibuat.', id)
    }
  }
  sql.exec('DELETE FROM alr_log WHERE id <= (SELECT id FROM alr_log ORDER BY id DESC LIMIT 1 OFFSET ?)', LOG_KEEP)
  return id
}

/** When the alarm next has alerts to send: now while a Telegram message waits, or when the outbox is next due. */
export function alertsDueAt(sql: SqlStorage): number | null {
  const waiting = sql.exec("SELECT 1 FROM alr_log WHERE telegram = 'pending' LIMIT 1").toArray().length
  const mail = emailTo(sql) ? nextMailDueSafe(sql) : null
  return waiting ? Date.now() : mail
}

/** The outbox's next due time; the outbox belongs to the starter, so a missing table means nothing is due. */
function nextMailDueSafe(sql: SqlStorage): number | null {
  if (!mailEnabled(sql)) return null
  return sql.exec<{ due: number | null }>("SELECT min(next_attempt_at) AS due FROM mail_outbox WHERE status = 'pending' AND ref LIKE 'alerts:%'").one().due
}

async function telegramTarget(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<TelegramTarget | null> {
  const chatId = getSetting(storage.sql, 'alerts.chatId').trim()
  if (!chatId) return null
  try {
    const token = (await getSecret(storage, env, 'alerts.botToken'))?.trim()
    return token ? { token, chatId } : null
  } catch {
    // SETTINGS_KEY missing or changed: the token cannot be read.
    return null
  }
}

/**
 * The alarm's alerts part: Telegram messages waiting, a few per alarm, then the outbox's due mail. Returns how many
 * requests it made. Never throws: a failed delivery must not stop monitoring (TC-25).
 */
export async function deliverAlerts(ctx: RpcContext, now = Date.now()): Promise<number> {
  let used = 0
  try {
    const rows = await ctx.write(() => {
      ctx.sql.exec("UPDATE alr_log SET telegram = 'failed', telegram_error = ? WHERE telegram = 'sending' AND claimed_at < ?",
        'Waktu habis sebelum terkirim.', iso(now - ALERT_LIMITS.staleMs))
      return ctx.sql.exec<{ id: number; text: string }>(`UPDATE alr_log SET telegram = 'sending', claimed_at = ?
        WHERE id IN (SELECT id FROM alr_log WHERE telegram = 'pending' ORDER BY id LIMIT ?) RETURNING id, text`, iso(now), ALERT_LIMITS.perAlarm).toArray()
    })
    if (rows.length) {
      const target = await telegramTarget(ctx.storage, ctx.env)
      for (const row of rows.sort((a, b) => a.id - b.id)) {
        const error = target ? await send(target, row.text) : 'Token bot atau chat id belum diisi.'
        if (target) used++
        await ctx.write(() => ctx.sql.exec("UPDATE alr_log SET telegram = ?, telegram_error = ? WHERE id = ? AND telegram = 'sending'",
          error ? 'failed' : 'sent', error, row.id))
      }
    }
  } catch (error) {
    console.error('alerts: Telegram delivery failed', error instanceof Error ? error.message : 'unexpected error')
  }
  try {
    const mail = await ctx.write(() => emailTo(ctx.sql) ? nextMailDueSafe(ctx.sql) : null)
    if (mail !== null && mail <= now) {
      used++
      await deliverDue({ storage: ctx.storage, env: ctx.env, write: ctx.write })
    }
  } catch (error) {
    console.error('alerts: email delivery failed', error instanceof Error ? error.message : 'unexpected error')
  }
  return used
}

/** Telegram's refusal, or null when it was sent. */
async function send(target: TelegramTarget, text: string): Promise<string | null> {
  try {
    await sendTelegram(target, text)
    return null
  } catch (cause) {
    return cause instanceof TelegramError ? cause.message : 'Gagal mengirim.'
  }
}

/**
 * An admin's test (Peringatan page): sent now to Telegram and queued for email, whatever the switches say, and logged.
 * A `steps` method: the Telegram call runs between two writes.
 */
export async function sendTest(ctx: RpcContext): Promise<TestResult> {
  const id = await ctx.write(() => {
    const id = raiseAlert(ctx.sql, { kind: 'test' })!
    ctx.sql.exec("UPDATE alr_log SET telegram = CASE telegram WHEN 'pending' THEN 'sending' ELSE telegram END, claimed_at = ? WHERE id = ?", iso(Date.now()), id)
    return id
  })
  const target = await telegramTarget(ctx.storage, ctx.env)
  const error = target ? await send(target, alertText({ kind: 'test' })) : null
  const email = await ctx.write(() => {
    if (target) ctx.sql.exec('UPDATE alr_log SET telegram = ?, telegram_error = ? WHERE id = ?', error ? 'failed' : 'sent', error, id)
    else ctx.sql.exec("UPDATE alr_log SET telegram = 'off' WHERE id = ?", id)
    return ctx.sql.exec<{ email: TestResult['email'] }>('SELECT email FROM alr_log WHERE id = ?', id).one().email
  })
  if (email === 'queued') await deliverDue({ storage: ctx.storage, env: ctx.env, write: ctx.write })
  return { telegram: !target ? 'off' : error ? 'failed' : 'sent', telegram_error: error, email }
}

/** The Peringatan page. The email column follows the outbox while it keeps the message (30 days). */
export function overview(sql: SqlStorage): AlertsOverview {
  const to = emailTo(sql)
  const log = sql.exec<AlertEntry>(`SELECT a.id, a.created_at, a.kind, a.site_id, a.site_name, a.text, a.telegram, a.telegram_error,
      CASE WHEN a.email = 'queued' AND o.status IS NOT NULL THEN CASE o.status WHEN 'pending' THEN 'queued' ELSE o.status END ELSE a.email END AS email,
      coalesce(a.email_error, CASE WHEN o.status IN ('pending', 'failed') THEN o.last_error END) AS email_error
    FROM alr_log a LEFT JOIN mail_outbox o ON o.ref = 'alerts:' || a.id ORDER BY a.id DESC LIMIT 100`).toArray()
  return {
    telegram: telegramSetUp(sql),
    email: { address: to, ready: !!to && mailEnabled(sql) },
    kinds: { down: getSetting(sql, 'alerts.down'), up: getSetting(sql, 'alerts.up'), lost: getSetting(sql, 'alerts.lost'), vuln: getSetting(sql, 'alerts.vuln'), schedule: getSetting(sql, 'alerts.schedule') },
    log,
  }
}
