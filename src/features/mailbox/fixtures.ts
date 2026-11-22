import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import worker from '@/index'
import { addAccount, bootstrapAdmin } from '../../../tests/helpers'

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

/** Delivers `raw` to `to` through the Worker's email handler; returns the SMTP refusals it made. */
export async function deliver(to: string, raw = eml({ to })) {
  const bytes = new TextEncoder().encode(raw)
  const refused: string[] = []
  const message = {
    from: 'bounce@studio.example', to, raw: new Response(bytes).body!, rawSize: bytes.byteLength,
    headers: new Headers({ subject: 'Notulen rapat' }),
    setReject: (reason: string) => { refused.push(reason) },
    forward: async () => {}, reply: async () => {},
  } as unknown as ForwardableEmailMessage
  await worker.email!(message, env, {} as ExecutionContext)
  return refused
}

export const addAlias = (local: string, owner: number, enabled = 1) =>
  sql(db => db.exec("INSERT INTO mailbox_aliases (id, user_id, local_part, domain, is_enabled, created_at) VALUES (?, ?, ?, 'contoh.id', ?, unixepoch())", crypto.randomUUID(), owner, local, enabled))

/** An admin (`owner`), a member (`sari`), and the mail domain set. Returns the admin's session cookie and both user ids. */
export async function setup() {
  const { cookie } = await bootstrapAdmin()
  await addAccount(cookie, 'sari')
  await setting('mailbox.domain', 'contoh.id')
  return { cookie, admin: await userId('owner'), sari: await userId('sari') }
}
