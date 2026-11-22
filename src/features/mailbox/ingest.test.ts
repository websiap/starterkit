import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import worker from '@/index'
import { addAccount, bootstrapAdmin } from '../../../tests/helpers'
import { MAX_BODY_TEXT, splitRecipient } from './contract'

// Inbound mail through the Worker's email handler (docs/mailbox/SPEC.md "Inbound mail"), with a fake
// ForwardableEmailMessage built from a raw message, as Email Routing would hand it over.

// tests/setup.ts wipes the database after each test, not the bucket; user ids start again at 1, so empty it too.
afterEach(async () => {
  const { objects } = await env.MAIL.list()
  if (objects.length) await env.MAIL.delete(objects.map(object => object.key))
})

const sql = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
const setting = (key: string, value: unknown) =>
  sql(db => db.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, '')", key, JSON.stringify(value)))
const userId = (username: string) => sql(db => db.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id)

type Mail = { from?: string; to?: string; subject?: string; text?: string; html?: string; attachments?: { name: string; type: string; body: string; cid?: string }[] }

/** A raw RFC 5322 message: text, or multipart with HTML and base64 attachments. */
function eml({ from = 'Laras Wibowo <laras@studio.example>', to = 'kerja@contoh.id', subject = 'Notulen rapat', text = 'Isi email.', html, attachments = [] }: Mail) {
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
async function deliver(to: string, raw = eml({ to })) {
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

type AliasRow = { id: string; user_id: number; local_part: string; is_auto: number; is_enabled: number }
type EmailRow = { id: string; alias_id: string; user_id: number; subject: string; from_address: string; from_name: string; body_text: string; snippet: string; raw_key: string; html_key: string | null; has_attachments: number; blocked_images: number }
const aliases = () => sql(db => db.exec<AliasRow>('SELECT id, user_id, local_part, is_auto, is_enabled FROM mailbox_aliases ORDER BY local_part').toArray())
const emails = () => sql(db => db.exec<EmailRow>('SELECT * FROM mailbox_emails ORDER BY received_at, rowid').toArray())
const addAlias = (local: string, owner: number, enabled = 1) =>
  sql(db => db.exec("INSERT INTO mailbox_aliases (id, user_id, local_part, domain, is_enabled, created_at) VALUES (?, ?, ?, 'contoh.id', ?, unixepoch())", crypto.randomUUID(), owner, local, enabled))

/** An admin (`owner`), a member (`sari`), and the mail domain set. */
async function setup() {
  const { cookie } = await bootstrapAdmin()
  await addAccount(cookie, 'sari')
  await setting('mailbox.domain', 'contoh.id')
  return { admin: await userId('owner'), sari: await userId('sari') }
}

describe('splitRecipient', () => {
  it('lowercases, splits at the last @, and drops a +tag', () => {
    expect(splitRecipient('News+Netflix@Contoh.ID')).toEqual({ local: 'news', domain: 'contoh.id' })
    expect(splitRecipient('"a@b"@contoh.id')).toEqual({ local: '"a@b"', domain: 'contoh.id' })
    for (const bad of ['contoh.id', '@contoh.id', 'news@', '+tag@contoh.id']) expect(splitRecipient(bad)).toBeNull()
  })
})

describe('mailbox email handler', () => {
  it('creates an unknown address on the mail domain for the first admin, and stores the message and its raw file', async () => {
    const { admin } = await setup()
    expect(await deliver('kerja@contoh.id')).toEqual([])
    expect(await aliases()).toMatchObject([{ local_part: 'kerja', user_id: admin, is_auto: 1, is_enabled: 1 }])
    const [email] = await emails()
    expect(email).toMatchObject({ user_id: admin, subject: 'Notulen rapat', from_address: 'laras@studio.example', from_name: 'Laras Wibowo', body_text: 'Isi email.', html_key: null, has_attachments: 0 })
    expect(email!.raw_key).toBe(`${admin}/${email!.id}/raw.eml`)
    expect(await (await env.MAIL.get(email!.raw_key))!.text()).toContain('Subject: Notulen rapat')
    // The search index follows the row.
    expect(await sql(db => db.exec<{ email_id: string }>("SELECT email_id FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH 'notulen'").toArray())).toEqual([{ email_id: email!.id }])
  })

  it('delivers to an existing alias of any account, with a +tag and in any case', async () => {
    const { sari } = await setup()
    await addAlias('toko-sari', sari)
    expect(await deliver('Toko-Sari+pesanan@Contoh.id')).toEqual([])
    expect(await emails()).toMatchObject([{ user_id: sari }])
    expect((await aliases()).length).toBe(1)
  })

  it('refuses a disabled alias even with the catch-all on, and stores nothing', async () => {
    const { admin } = await setup()
    await addAlias('promo', admin, 0)
    expect(await deliver('promo@contoh.id')).toEqual(['Address not found'])
    expect(await emails()).toEqual([])
    expect((await env.MAIL.list({ prefix: `${admin}/` })).objects.length).toBe(0)
  })

  it('refuses other domains, an empty mail domain, an invalid local part, and unknown addresses with the catch-all off', async () => {
    await setup()
    expect(await deliver('kerja@lain.id')).toEqual(['Address not found'])
    expect(await deliver('-kerja@contoh.id')).toEqual(['Address not found'])
    expect(await deliver('kerja.@contoh.id')).toEqual(['Address not found'])
    await setting('mailbox.catchAll', false)
    expect(await deliver('kerja@contoh.id')).toEqual(['Address not found'])
    await setting('mailbox.catchAll', true)
    await setting('mailbox.domain', '')
    expect(await deliver('kerja@contoh.id')).toEqual(['Address not found'])
    expect(await aliases()).toEqual([])
  })

  it('creates at most the daily limit of aliases, counting only auto-created ones', async () => {
    const { admin } = await setup()
    await setting('mailbox.autoAliasDailyLimit', 2)
    await addAlias('manual', admin)
    expect(await deliver('satu@contoh.id')).toEqual([])
    expect(await deliver('dua@contoh.id')).toEqual([])
    expect(await deliver('tiga@contoh.id')).toEqual(['Too many new addresses today, try again later'])
    // Existing aliases still receive.
    expect(await deliver('satu@contoh.id')).toEqual([])
    expect(await deliver('manual@contoh.id')).toEqual([])
    // A day later the budget is back.
    await sql(db => db.exec('UPDATE mailbox_aliases SET created_at = created_at - 86401'))
    expect(await deliver('tiga@contoh.id')).toEqual([])
  })

  it('gives auto-created aliases to the catch-all owner, or to the first admin when that account is inactive', async () => {
    const { admin, sari } = await setup()
    await setting('mailbox.catchAllOwner', 'Sari')
    await deliver('untuk-sari@contoh.id')
    await sql(db => db.exec('UPDATE users SET active = 0 WHERE id = ?', sari))
    await deliver('untuk-admin@contoh.id')
    expect((await aliases()).map(a => [a.local_part, a.user_id])).toEqual([['untuk-admin', admin], ['untuk-sari', sari]])
  })

  it('stores the HTML body without scripts, counts remote images, and keeps attachments with their Content-ID', async () => {
    const { admin } = await setup()
    const html = '<p onclick="steal()">Halo <b>Dimas</b></p><script>alert(1)</script><img src="https://cdn.example/a.png"><img src="cid:logo@x">'
    await deliver('kerja@contoh.id', eml({ text: 'Halo Dimas', html, attachments: [
      { name: 'notulen.txt', type: 'text/plain', body: 'baris satu' },
      { name: 'logo.png', type: 'image/png', body: 'PNG', cid: 'logo@x' },
    ] }))
    const [email] = await emails()
    expect(email).toMatchObject({ has_attachments: 1, blocked_images: 1, html_key: `${admin}/${email!.id}/body.html` })
    const body = await (await env.MAIL.get(email!.html_key!))!.text()
    expect(body).toContain('<b>Dimas</b>')
    expect(body).not.toMatch(/<script|onclick/)
    const files = await sql(db => db.exec<{ filename: string; content_type: string; size_bytes: number; r2_key: string; content_id: string }>(
      'SELECT filename, content_type, size_bytes, r2_key, content_id FROM mailbox_attachments WHERE email_id = ? ORDER BY filename', email!.id).toArray())
    expect(files).toMatchObject([
      { filename: 'logo.png', content_type: 'image/png', size_bytes: 3, content_id: 'logo@x' },
      { filename: 'notulen.txt', content_type: 'text/plain', size_bytes: 10, content_id: '' },
    ])
    for (const file of files) expect(file.r2_key.startsWith(`${admin}/${email!.id}/att/`)).toBe(true)
    expect(await (await env.MAIL.get(files[1]!.r2_key))!.text()).toBe('baris satu')
  })

  it('uses the HTML as text when there is no text part, and caps the stored text', async () => {
    await setup()
    const raw = `From: a@b.example\r\nTo: kerja@contoh.id\r\nSubject: Hanya HTML\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<style>p{}</style><p>Halo&nbsp;dunia</p>`
    await deliver('kerja@contoh.id', raw)
    await deliver('kerja@contoh.id', eml({ text: 'x'.repeat(MAX_BODY_TEXT + 50) }))
    const [htmlOnly, long] = await emails()
    expect(htmlOnly).toMatchObject({ body_text: 'Halo dunia', snippet: 'Halo dunia' })
    expect(long!.body_text.length).toBe(MAX_BODY_TEXT)
    expect(long!.snippet.endsWith('…')).toBe(true)
  })
})
