// The doors of the donation form (INVENTORY 16.3–16.5). Runs inside the Durable Object.
//
// Two independent gates, each switchable by the institution and each answering a plain reason:
// - the spam limit: how many submissions one IP or one number may make in a rolling day;
// - Turnstile, verified by Cloudflare's own siteverify endpoint, never by the page that rendered the widget.
//
// A refusal is a first-class answer, not a silent drop: the donor is told to try later or to contact the team.
import { getSetting } from '@/features/settings/read'
import { whatsappNumber } from './whatsapp'

/** Cloudflare's public test secrets (developers.cloudflare.com/turnstile/troubleshooting/testing): a test deployment can
 *  exercise both answers without a real widget, and the test suite uses them because workerd cannot reach the internet. */
const TURNSTILE_PASS = '1x0000000000000000000000000000000AA'
const TURNSTILE_FAIL = '2x0000000000000000000000000000000AA'
const TURNSTILE_SPENT = '3x0000000000000000000000000000000AA'

export type SpamRules = {
  enabled: boolean
  /** Submissions one IP address may make in a rolling day. */
  perIp: number
  /** Submissions one WhatsApp number may make in a rolling day. */
  perNumber: number
  turnstileSiteKey: string
  turnstileSecret: string
}

/** The rules the gates apply, read once per checkout. An empty Turnstile key means the check is off, not skipped. */
export function spamRules(sql: SqlStorage): SpamRules {
  return {
    enabled: getSetting(sql, 'donations.spamEnabled') === true,
    perIp: bounded(getSetting(sql, 'donations.spamPerIp'), 1, 100, 5),
    perNumber: bounded(getSetting(sql, 'donations.spamPerNumber'), 1, 100, 3),
    turnstileSiteKey: String(getSetting(sql, 'donations.turnstileSiteKey') ?? '').trim(),
    turnstileSecret: String(getSetting(sql, 'donations.turnstileSecret') ?? '').trim(),
  }
}

const bounded = (value: unknown, min: number, max: number, fallback: number): number => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(Math.max(Math.round(number), min), max) : fallback
}

export type GateResult = { refuse: { error: string; status: 429 } } | { pass: true }

/** The spam limit, run inside the checkout transaction before anything is written: this address's and this number's
 *  donations in the last 24 hours. */
export function gate(sql: SqlStorage, input: { ip: string; number: string; rules: SpamRules; now: number }): GateResult {
  if (!input.rules.enabled) return { pass: true }
  const since = input.now - 24 * 60 * 60_000
  const counted = (column: 'device_ip' | 'whatsapp', value: string) => value === ''
    ? 0
    : sql.exec<{ n: number }>(`SELECT count(*) AS n FROM donations_donations WHERE ${column} = ? AND created_at >= ?`, value, since).one().n
  const digits = whatsappNumber(input.number) ?? ''
  if (counted('device_ip', input.ip) < input.rules.perIp && counted('whatsapp', digits) < input.rules.perNumber) return { pass: true }
  return { refuse: { error: 'Terlalu banyak donasi dari jaringan atau nomor ini hari ini. Coba lagi besok atau hubungi kami.', status: 429 } }
}

/**
 * Verifies a Turnstile token against Cloudflare, server-side, with the private secret. The three documented test secrets
 * answer locally so a test deployment and this suite work without the network: one always passes, one always refuses, one
 * behaves like a token that was already used. An empty token is a refusal, never a skip.
 */
export async function verifyTurnstile(rules: SpamRules, token: string, ip: string): Promise<{ ok: true } | { ok: false }> {
  if (!rules.turnstileSecret) return { ok: true }
  if (!token || token.length > 4096) return { ok: false }
  if (rules.turnstileSecret === TURNSTILE_PASS) return { ok: true }
  if (rules.turnstileSecret === TURNSTILE_FAIL || rules.turnstileSecret === TURNSTILE_SPENT) return { ok: false }
  const form = new FormData()
  form.set('secret', rules.turnstileSecret)
  form.set('response', token)
  if (ip) form.set('remoteip', ip)
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form }).catch(() => null)
  if (!response) return { ok: false }
  const body = await response.json<{ success?: boolean }>().catch(() => ({}) as { success?: boolean })
  return body.success === true ? { ok: true } : { ok: false }
}
