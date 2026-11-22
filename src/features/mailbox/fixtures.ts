import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import worker from '@/index'
import { expect } from 'vitest'
import { accountSession, addAccount, bootstrapAdmin, call } from '../../../tests/helpers'

// Helpers shared by the mailbox's tests: the Durable Object's SQL, a raw message, a delivery through the Worker's email
// handler, and an admin with a member. Not a test file itself.

/** For `afterEach`: tests/setup.ts wipes the database after each test, not the bucket, and user ids start again at 1. */
export async function emptyBucket() {
  const { objects } = await env.MAIL.list()
  if (objects.length) await env.MAIL.delete(objects.map(object => object.key))
}

export const sql = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
export const setting = (key: string, value: unknown) =>
  sql(db => db.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, '')", key, JSON.stringify(value)))
export const userId = (username: string) => sql(db => db.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id)

export type Mail = { from?: string; to?: string; subject?: string; text?: string; html?: string; attachments?: { name: string; type: string; body: string; cid?: string }[] }

/** A raw RFC 5322 message: text, or multipart with HTML and base64 attachments. */
export function eml({ from = 'Laras Wibowo <laras@studio.example>', to = 'kerja@contoh.id', subject = 'Notulen rapat', text = 'Isi email.', html, attachments = [] }: Mail) {
  const head = `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nMessage-ID: <${crypto.randomUUID()}@studio.example>\r\nMIME-Version: 1.0\r\n`
  if (!html && !attachments.length) return `${head}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`
  const parts = [`Content-Type: text/plain; charset=utf-8\r\n\r\n${text}`]
  if (html) parts.push(`Content-Type: text/html; charset=utf-8\r\n\r\n${html}`)
  for (const file of attachments) {
    parts.push(`Content-Type: ${file.type}; name="${file.name}"\r\nContent-Transfer-Encoding: base64\r\n` +
      (file.cid ? `Content-ID: <${file.cid}>\r\nContent-Disposition: inline; filename="${file.name}"` : `Content-Disposition: attachment; filename="${file.name}"`) +
      `\r\n\r\n${btoa(file.body)}`)
  }
  return `${head}Content-Type: multipart/mixed; boundary="b"\r\n\r\n${parts.map(part => `--b\r\n${part}\r\n`).join('')}--b--\r\n`
}

/** The header lines of a raw message, unfolded, as Email Routing hands them over in `message.headers`. */
function headersOf(raw: string) {
  const headers = new Headers()
  for (const line of raw.split(/\r?\n\r?\n/)[0]!.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon > 0) headers.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim())
  }
  return headers
}

/**
 * Delivers `raw` to `to` through the Worker's email handler; returns the SMTP refusals it made. `forward` stands in for
 * `message.forward` (a rule's forwarding); it may throw like an unverified destination does.
 */
export async function deliver(to: string, raw = eml({ to }), { from = 'bounce@studio.example', forward = async (_to: string) => {} } = {}) {
  const bytes = new TextEncoder().encode(raw)
  const refused: string[] = []
  const message = {
    from, to, raw: new Response(bytes).body!, rawSize: bytes.byteLength,
    headers: headersOf(raw),
    setReject: (reason: string) => { refused.push(reason) },
    forward, reply: async () => {},
  } as unknown as ForwardableEmailMessage
  // Work the handler leaves to `waitUntil` (the Telegram forwarding) is awaited too, so a test sees its effects.
  const pending: Promise<unknown>[] = []
  await worker.email!(message, env, { waitUntil: (promise: Promise<unknown>) => pending.push(promise), passThroughOnException: () => {} } as unknown as ExecutionContext)
  await Promise.all(pending)
  return refused
}

export const addAlias = (local: string, enabled = 1) =>
  sql(db => db.exec("INSERT INTO mailbox_aliases (id, local_part, domain, is_enabled, created_at) VALUES (?, ?, 'contoh.id', ?, unixepoch())", crypto.randomUUID(), local, enabled))

/** An admin (`owner`), a member (`sari`), and the mail domain set. Returns the admin's session cookie and both user ids. No sessions but the admin's. */
export async function setup() {
  const { cookie } = await bootstrapAdmin()
  await addAccount(cookie, 'sari')
  await setting('mailbox.domain', 'contoh.id')
  return { cookie, admin: await userId('owner'), sari: await userId('sari') }
}

export type Row = { labels: { id: string; name: string; color: string }[]; id: string; alias: string; subject: string; is_read: boolean; is_starred: boolean; is_trashed: boolean; is_archived: boolean }
export type Page = { items: Row[]; next: string | null }
export type Detail = Row & { body_text: string; has_html: boolean; attachments: { id: string; filename: string }[] }
export type Alias = { id: string; address: string; label: string; is_enabled: boolean; email_count: number }

/** An admin (`owner`) and two members (`sari`, `budi`) signed in, with the mail domain set. */
export async function world() {
  const { cookie: admin } = await bootstrapAdmin()
  const sari = await accountSession(admin, 'sari')
  const budi = await accountSession(admin, 'budi')
  await setting('mailbox.domain', 'contoh.id')
  return { admin, sari, budi, ids: { admin: await userId('owner'), sari: await userId('sari'), budi: await userId('budi') } }
}

export const aliasOf = (local: string) => sql(db => {
  const id = crypto.randomUUID()
  db.exec("INSERT INTO mailbox_aliases (id, local_part, domain, created_at) VALUES (?, ?, 'contoh.id', unixepoch())", id, local)
  return id
})
/** A row without a message in R2 (volume tests); `deliver` makes real ones. */
export const mailRow = (alias: string, receivedAt: number, subject = 'Surat') => sql(db => {
  const id = crypto.randomUUID()
  db.exec("INSERT INTO mailbox_emails (id, alias_id, from_address, subject, raw_key, received_at) VALUES (?, ?, 'laras@studio.example', ?, ?, ?)", id, alias, subject, `mail/${id}/raw.eml`, receivedAt)
  return id
})
/** Delivers a message to an existing alias and returns its email id. */
export async function receive(local: string, mail: Parameters<typeof eml>[0] = {}) {
  expect(await deliver(`${local}@contoh.id`, eml({ ...mail, to: `${local}@contoh.id` }))).toEqual([])
  return sql(db => db.exec<{ id: string }>('SELECT e.id FROM mailbox_emails e JOIN mailbox_aliases a ON a.id = e.alias_id WHERE a.local_part = ? ORDER BY e.rowid DESC LIMIT 1', local).one().id)
}
export const list = async (cookie: string, query = '') => (await call(`/api/mailbox/emails${query}`, { cookie })).json<Page>()
export const subjects = (page: Page) => page.items.map(row => row.subject)
export const stateOf = (id: string) => sql(db => db.exec<{ is_read: number; is_starred: number; is_trashed: number; trashed_at: number | null }>('SELECT is_read, is_starred, is_trashed, trashed_at FROM mailbox_emails WHERE id = ?', id).toArray()[0])
