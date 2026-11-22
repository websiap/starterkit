// The doors of the donation form (INVENTORY 16.1–16.5; PLAN phase 8 item 5). Runs inside the Durable Object.
//
// Three independent gates, each switchable by the institution and each answering a plain reason:
// - the IP and WhatsApp allow/block lists, matched on the normalized number so 08… and 628… are one entry;
// - the spam limit: how many submissions one IP or one number may make in a rolling day, and what a submission over
//   that limit does (refuse it now, or keep it for a person to look at);
// - Turnstile, verified by Cloudflare's own siteverify endpoint, never by the page that rendered the widget.
//
// A refusal is a first-class answer, not a silent drop: the donor is told to try later or to contact the team.
import { getSetting } from '@/features/settings/read'
import { adminActor } from './accounts'
import { whatsappNumber } from './whatsapp'
import type { DomainError } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
const missing: DomainError = { error: 'Tidak ditemukan.', status: 404 }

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
  /** `block` refuses the submission; `review` takes it and flags it for a person. */
  mode: 'block' | 'review'
  turnstileSiteKey: string
  turnstileSecret: string
}

/** The rules the gates apply, read once per checkout. An empty Turnstile key means the check is off, not skipped. */
export function spamRules(sql: SqlStorage): SpamRules {
  return {
    enabled: getSetting(sql, 'donations.spamEnabled') === true,
    perIp: bounded(getSetting(sql, 'donations.spamPerIp'), 1, 100, 5),
    perNumber: bounded(getSetting(sql, 'donations.spamPerNumber'), 1, 100, 3),
    mode: getSetting(sql, 'donations.spamMode') === 'review' ? 'review' : 'block',
    turnstileSiteKey: String(getSetting(sql, 'donations.turnstileSiteKey') ?? '').trim(),
    turnstileSecret: String(getSetting(sql, 'donations.turnstileSecret') ?? '').trim(),
  }
}

const bounded = (value: unknown, min: number, max: number, fallback: number): number => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(Math.max(Math.round(number), min), max) : fallback
}

/** A list entry: one address or one number, with the reason an operator typed. */
export type AccessEntry = { id: number; kind: 'ip' | 'number'; rule: 'block' | 'allow'; value: string; note: string; createdAt: number }

const toEntry = (row: { id: number; kind: 'ip' | 'number'; rule: 'block' | 'allow'; value: string; note: string; created_at: number }): AccessEntry =>
  ({ id: row.id, kind: row.kind, rule: row.rule, value: row.value, note: row.note, createdAt: row.created_at })

/** Every entry, block rules before allow rules, newest first inside each. Administrator only. */
export function accessList(sql: SqlStorage, userId: number): { entries: AccessEntry[] } | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return {
    entries: sql.exec<{ id: number; kind: 'ip' | 'number'; rule: 'block' | 'allow'; value: string; note: string; created_at: number }>(
      `SELECT id, kind, rule, value, note, created_at FROM donations_access_rules
       ORDER BY rule = 'allow', created_at DESC, id DESC`).toArray().map(toEntry),
  }
}

/**
 * Adds one address or number to a list. The value is normalized first — an IPv4/IPv6 address as typed, a number to
 * `62…` — so a rule cannot miss because it was written in another shape. A repeat updates the rule and the note rather
 * than making a second row.
 */
export function saveAccessRule(storage: Storage, userId: number, value: unknown): { entries: AccessEntry[] } | DomainError {
  const input = accessInput(value)
  if (!input) return { error: 'Input tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    sql.exec(
      `INSERT INTO donations_access_rules (kind, rule, value, note, created_at, updated_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(kind, value) DO UPDATE SET rule = excluded.rule, note = excluded.note, updated_at = excluded.updated_at`,
      input.kind, input.rule, input.value, input.note, Date.now(), Date.now(), userId)
    return accessList(sql, userId) as { entries: AccessEntry[] }
  })
}

/** Removes one entry; an unknown id answers 404 like a missing record everywhere else. */
export function deleteAccessRule(storage: Storage, userId: number, id: number): { entries: AccessEntry[] } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    const row = sql.exec<{ id: number }>('SELECT id FROM donations_access_rules WHERE id = ?', id).toArray()[0]
    if (!row) return missing
    sql.exec('DELETE FROM donations_access_rules WHERE id = ?', id)
    return accessList(sql, userId) as { entries: AccessEntry[] }
  })
}

export type AccessRule = { kind: 'ip' | 'number'; rule: 'block' | 'allow'; value: string; note: string }

const noteOf = (value: unknown): string => (typeof value === 'string' ? value : '').trim().slice(0, 120)

const IP_TEST = /^[0-9a-fA-F:.]{3,45}$/

/** Validates one list entry: an address-looking IP or a normalized number, a rule, and a short note. */
export function accessInput(value: unknown): AccessRule | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const kind = input.kind === 'ip' || input.kind === 'number' ? input.kind : null
  const rule = input.rule === 'allow' ? 'allow' : input.rule === 'block' ? 'block' : null
  if (!kind || !rule || typeof input.value !== 'string') return null
  const typed = input.value.trim()
  if (kind === 'ip') {
    if (!IP_TEST.test(typed)) return null
    return { kind, rule, value: typed, note: noteOf(input.note) }
  }
  const number = whatsappNumber(typed)
  if (!number) return null
  return { kind, rule, value: number, note: noteOf(input.note) }
}

/** The lists that apply to one address and one number: the address's own rule, and the number's. */
export function rulesFor(sql: SqlStorage, ip: string, number: string): { ip: 'block' | 'allow' | null; number: 'block' | 'allow' | null; note: { ip: string; number: string } } {
  const read = (kind: 'ip' | 'number', value: string) => {
    const row = sql.exec<{ rule: 'block' | 'allow'; note: string }>(
      'SELECT rule, note FROM donations_access_rules WHERE kind = ? AND value = ?', kind, value).toArray()[0]
    return row ?? null
  }
  const digits = whatsappNumber(number)
  const ipRow = ip ? read('ip', ip) : null
  const numberRow = digits ? read('number', digits) : null
  return { ip: ipRow?.rule ?? null, number: numberRow?.rule ?? null, note: { ip: ipRow?.note ?? '', number: numberRow?.note ?? '' } }
}

export type GateResult = { refuse: { error: string; status: 400 | 429 } } | { review: string } | { pass: true }

/**
 * The gate itself, run inside the checkout transaction before anything is written. The allow lists win over the block
 * lists (a shared office address can be allowed while the rest of its range is blocked); the spam limits count this
 * address's and this number's donations in the last 24 hours.
 */
export function gate(sql: SqlStorage, input: { ip: string; number: string; rules: SpamRules; now: number }): GateResult {
  const lists = rulesFor(sql, input.ip, input.number)
  if (lists.ip === 'block') return { refuse: { error: `Donasi dari jaringan ini tidak dapat diproses${lists.note.ip ? `: ${lists.note.ip}` : ''}. Hubungi kami bila ini keliru.`, status: 400 } }
  if (lists.number === 'block') return { refuse: { error: `Nomor WhatsApp ini tidak dapat dipakai untuk berdonasi${lists.note.number ? `: ${lists.note.number}` : ''}. Hubungi kami bila ini keliru.`, status: 400 } }
  if (!input.rules.enabled) return { pass: true }
  // An allowed address is exempt from the limits: that is what an operator means by allowing an office or a warnet.
  if (lists.ip === 'allow') return { pass: true }
  const since = input.now - 24 * 60 * 60_000
  const counted = (column: 'device_ip' | 'whatsapp', value: string) => value === ''
    ? 0
    : sql.exec<{ n: number }>(`SELECT count(*) AS n FROM donations_donations WHERE ${column} = ? AND created_at >= ?`, value, since).one().n
  const digits = whatsappNumber(input.number) ?? ''
  const overIp = counted('device_ip', input.ip) >= input.rules.perIp
  const overNumber = counted('whatsapp', digits) >= input.rules.perNumber
  if (!overIp && !overNumber) return { pass: true }
  if (input.rules.mode === 'review') return { review: overIp ? 'Batas kiriman per jaringan terlampaui.' : 'Batas kiriman per nomor terlampaui.' }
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
