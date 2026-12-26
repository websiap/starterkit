import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deliverDue, RETRY_DELAYS, type Transport } from '@/features/mail/server'
import { SmtpError } from '@/features/mail/smtp'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { BUYER_MESSAGES } from './buyer'
import { invalidateStorefront } from './cache'
import type { Editor } from './contract'
import { mailReason } from './mail-reason'
import { mailTrouble, unsentMail } from './mail-state'
import type { OrderDetail } from './order'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import type { Home } from './stat'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// SPEC 27: failing email is visible to the seller and honest to the buyer (TC-71 to TC-74), and the address for the
// shop's notices (TC-75).
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })
/** Only `deliver` below can read the saved password, so the Worker's own delivery always fails and never opens a socket. */
const KEY = 'cd'.repeat(32)

let admin = ''
let code = ''
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  const home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  const password = await encryptSecret(KEY, 'mail.password', 'rahasia')
  await sqlOf((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': password })) putSetting(sql, key, value, null)
    sql.exec("UPDATE settings SET updated_at = '2026-01-01T00:00:00.000Z' WHERE key LIKE 'mail.%'")
  })
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, title: 'E-Book', priceType: 'fixed', price: 0, askName: 'off',
    files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }] } })
  code = (await r.json<{ product: Product }>()).product.code
})

const beranda = async () => (await call('/api/admin/kios/beranda', { cookie: admin })).json<Home>()
const detail = async (number: string) => (await call(`/api/admin/kios/pesanan/${number}`, { cookie: admin })).json<OrderDetail>()
const resend = (number: string) => call(`/api/admin/kios/pesanan/${number}/aksi`, { method: 'POST', cookie: admin, body: { action: 'resend' } })
async function buy(email = 'budi@example.com') {
  const r = await call('/api/kios/pesanan', { method: 'POST', body: { code, quantity: 1, email, method: 'free', consent: true } })
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ number: string }>()).number
}
const ask = async (email: string, ip: string) => (await call('/api/kios/member/kode', { method: 'POST', body: { email }, ip })).json<{ message: string }>()
const outbox = () => sqlOf((sql) => sql.exec<{ to_address: string; ref: string; status: string; last_error: string | null; attempts: number }>('SELECT to_address, ref, status, last_error, attempts FROM mail_outbox ORDER BY id').toArray())

const works: Transport = async () => ({ send: async () => '250 ok', close: async () => {} })
const wrongLogin: Transport = async () => { throw new SmtpError('AUTH PLAIN: 535 5.7.8 bad credentials', 535) }
const refuses = (address: string): Transport => async () => ({
  send: async ({ to }) => { if (to === address) throw new SmtpError(`RCPT TO:<${to}>: 550 no such user`, 550); return '250 ok' }, close: async () => {},
})
/** Waits until the Worker's delivery in the background has failed for every mail. */
const settled = () => vi.waitFor(async () => expect((await outbox()).every((m) => m.status !== 'sending' && (m.status !== 'pending' || m.last_error))).toBe(true), { timeout: 4000 })
/** Sends everything that waits, as if it were due at `now`, over a server that answers like `transport`. */
const deliver = async (transport: Transport, now = Date.now()) => {
  await settled()
  return inDb((storage) => {
    storage.sql.exec("UPDATE mail_outbox SET next_attempt_at = ? WHERE status = 'pending'", now)
    return deliverDue({ storage, env: { SETTINGS_KEY: KEY }, write: async (step) => step() }, transport, () => now)
  })
}

describe('email that fails', () => {
  it('shows on Beranda and the order after a failure in the background, and changes no order (TC-71)', async () => {
    expect(await beranda()).toMatchObject({ mail: null, unsent: { count: 0 } })
    const before = Date.now()
    const number = await buy()
    await settled()
    const { mail } = await beranda()
    expect(mail).toMatchObject({ count: 1, reason: 'settings' })
    expect(mail!.since).toBeGreaterThanOrEqual(before)
    expect(await detail(number)).toMatchObject({ status: 'paid', mail: { state: 'retrying', reason: 'settings' } })
    // A wrong password at the server, the way 0.2.0 hid it. The raw answer and the mail stay on the server.
    await deliver(wrongLogin)
    const text = await (await call('/api/admin/kios/beranda', { cookie: admin })).text()
    expect(JSON.parse(text).mail).toMatchObject({ count: 1, reason: 'login' })
    expect(text).not.toContain('535')
    expect(text).not.toContain('budi@example.com')
    expect(await detail(number)).toMatchObject({ status: 'paid', mail: { state: 'retrying', reason: 'login' } })
  })

  it('goes away when a mail goes out, or when the settings are saved, which tries again at once (TC-72)', async () => {
    const number = await buy()
    const now = Date.now()
    await deliver(wrongLogin, now)
    expect((await beranda()).mail).not.toBeNull()
    await deliver(works, now + 1)
    expect((await beranda()).mail).toBeNull()
    expect((await detail(number)).mail).toMatchObject({ state: 'sent', reason: null })

    await buy('sari@example.com')
    await deliver(wrongLogin, now + 2)
    expect((await outbox()).at(-1)).toMatchObject({ attempts: 1 })
    expect((await call('/api/admin/settings/mail', { method: 'PUT', cookie: admin, body: { changes: { 'mail.fromName': 'Toko Dina' } } })).status).toBe(200)
    // Tried again by the alarm: with the settings of this test it fails for another reason, and starts counting anew.
    await settled()
    expect((await outbox()).at(-1)).toMatchObject({ attempts: 0, status: 'pending' })
    expect((await beranda()).mail).toMatchObject({ reason: 'settings' })
  })

  it('names the paid orders whose email was given up on, until it is sent again (TC-72)', async () => {
    const number = await buy()
    const start = Date.now()
    for (let i = 0; i <= RETRY_DELAYS.length; i++) await deliver(wrongLogin, start + i)
    expect((await outbox())[0]).toMatchObject({ status: 'failed' })
    expect((await beranda()).mail).toMatchObject({ count: 1, reason: 'login' })
    expect((await detail(number)).mail).toMatchObject({ state: 'failed', reason: 'login' })
    expect((await resend(number)).status).toBe(200)
    await settled()
    expect((await resend(number)).status).toBe(200)
    // The second press replaced the first one's mail.
    expect((await outbox()).map((m) => m.status)).toEqual(['failed', 'pending'])
    expect((await beranda()).unsent).toEqual({ count: 0, orders: [] })
    await deliver(works, start + 20)
    expect(await beranda()).toMatchObject({ mail: null, unsent: { count: 0 } })
    expect((await detail(number)).mail).toMatchObject({ state: 'sent' })

    const other = await buy('sari@example.com')
    for (let i = 0; i <= RETRY_DELAYS.length; i++) await deliver(wrongLogin, start + 30 + i)
    await buy('tono@example.com')
    await deliver(works, start + 50)
    expect(await beranda()).toMatchObject({ mail: null, unsent: { count: 1, orders: [other] } })
  })

  it('blames an address the server refuses on the order, not on the shop once other mail goes out', async () => {
    const number = await buy('salah@example.com')
    await deliver(refuses('salah@example.com'))
    expect((await beranda()).mail).toMatchObject({ count: 1, reason: 'recipient' })
    await buy('sari@example.com')
    await deliver(refuses('salah@example.com'), Date.now() + 1)
    expect(await beranda()).toMatchObject({ mail: null, unsent: { count: 0 } })
    expect((await detail(number)).mail).toMatchObject({ state: 'failed', reason: 'recipient' })
  })

  it('notices mail nobody finished sending', async () => {
    await buy()
    await settled()
    await sqlOf((sql) => sql.exec("UPDATE mail_outbox SET status = 'sending', last_error = NULL, claimed_at = ?1, next_attempt_at = ?1", Date.now() - 6 * 60_000))
    expect(await sqlOf((sql) => mailTrouble(sql))).toMatchObject({ count: 1, reason: 'connect' })
    await sqlOf((sql) => sql.exec("UPDATE mail_outbox SET claimed_at = ?1, next_attempt_at = ?1", Date.now()))
    expect(await sqlOf((sql) => mailTrouble(sql))).toBeNull()
  })

  it('stops counting at 100', async () => {
    await sqlOf((sql) => {
      for (let i = 0; i < 150; i++) sql.exec(`INSERT INTO mail_outbox (to_address, subject, text_body, ref, status, attempts, last_error, next_attempt_at, created_at)
        VALUES ('a@b.id', 'S', '', 'kios:order:KL-261226-' || ? || ':paid', 'failed', 6, 'AUTH PLAIN: 535 no', ?, ?)`, String(i).padStart(4, '0'), Date.now() + i, Date.now())
    })
    expect(await sqlOf((sql) => [mailTrouble(sql)!.count, unsentMail(sql).count, unsentMail(sql).orders.length])).toEqual([101, 101, 5])
  })

  it('puts the server\'s answer in plain words', () => {
    for (const [error, reason] of [
      ['AUTH LOGIN (kata sandi): 535 no', 'login'], ['MAIL FROM:<a@b.id>: 530 5.7.0 Authentication required', 'login'], ['MAIL FROM:<a@b.id>: 553 not allowed', 'sender'],
      ['RCPT TO:<a@b.id>: 550 no such user', 'recipient'], ['RCPT TO:<a@b.id>: 451 try later', 'other'], ['RCPT TO:<a@b.id>: 554 Relay access denied', 'other'],
      ['Koneksi SMTP gagal: proxy request failed', 'connect'], ['Server SMTP tidak menjawab (batas waktu habis).', 'connect'], ['Sapaan server: 421 busy', 'connect'],
      ['Host SMTP dan alamat pengirim belum diisi.', 'settings'], ['Isi email: 554 spam', 'other'], [null, 'connect'],
    ] as const) expect(mailReason(error), String(error)).toBe(reason)
  })
})

describe('the buyer\'s code', () => {
  it('says the shop cannot send email, the same for every address (TC-73)', async () => {
    await buy('budi@example.com')
    await deliver(works)
    expect([await ask('budi@example.com', '192.0.2.1'), await ask('orang@lain.test', '192.0.2.2')]).toEqual([{ message: BUYER_MESSAGES.sent }, { message: BUYER_MESSAGES.sent }])

    // Only Budi's code fails. Were that to change the answer, a stranger could ask for Budi and then see who has orders.
    await deliver(wrongLogin)
    expect((await beranda()).mail).toMatchObject({ count: 1, reason: 'login' })
    expect([await ask('budi@example.com', '192.0.2.3'), await ask('orang@lain.test', '192.0.2.4')]).toEqual([{ message: BUYER_MESSAGES.sent }, { message: BUYER_MESSAGES.sent }])

    // An order's email fails: everyone is told, and a code that does get through does not take it back.
    await buy('sari@example.com')
    await deliver(wrongLogin)
    const trouble = { message: BUYER_MESSAGES.trouble }
    expect([await ask('budi@example.com', '192.0.2.5'), await ask('lain@lain.test', '192.0.2.6')]).toEqual([trouble, trouble])
    await settled()
    await sqlOf((sql) => sql.exec("UPDATE mail_outbox SET status = 'sent', sent_at = ?, last_error = NULL WHERE ref = 'kios:buyer-code'", Date.now() + 5))
    expect(await ask('lain@lain.test', '192.0.2.7')).toEqual(trouble)

    await deliver(works, Date.now() + 10)
    expect(await ask('lain@lain.test', '192.0.2.8')).toEqual({ message: BUYER_MESSAGES.sent })
  })

  it('does not blame the shop for one refused address, and tries a failed code again by itself (TC-74)', async () => {
    await buy('salah@example.com')
    await deliver(refuses('salah@example.com'))
    expect(await ask('orang@lain.test', '192.0.2.1')).toEqual({ message: BUYER_MESSAGES.sent })
    await ask('salah@example.com', '192.0.2.2')
    await settled()
    expect(await vi.waitFor(async () => { const at = await inDb((s) => s.getAlarm()); expect(at).not.toBeNull(); return at })).toBeGreaterThan(Date.now())
  })
})

describe('the address for the shop\'s notices', () => {
  const save = (value: string) => call('/api/admin/settings/kios', { method: 'PUT', cookie: admin, body: { changes: { 'kios.noticeEmail': value } } })
  const notices = async () => (await outbox()).filter((m) => m.ref.endsWith(':creator-paid')).map((m) => m.to_address)

  it('goes to the admins while empty, to the one address when filled in, and Beranda says when nobody gets it (TC-75)', async () => {
    expect((await beranda()).notices).toBe(false)
    await buy()
    expect(await notices()).toEqual([])

    await sqlOf((sql) => sql.exec("UPDATE users SET profile_email = 'Pemilik@Kios.test'"))
    expect((await beranda()).notices).toBe(true)
    await buy()
    expect(await notices()).toEqual(['pemilik@kios.test'])

    expect((await save('toko@kios.test')).status).toBe(200)
    await buy()
    expect(await notices()).toEqual(['pemilik@kios.test', 'toko@kios.test'])
    await sqlOf((sql) => sql.exec("UPDATE users SET profile_email = ''"))
    expect((await beranda()).notices).toBe(true)

    expect((await save('')).status).toBe(200)
    expect((await beranda()).notices).toBe(false)
  })

  it('takes one email address only', async () => {
    for (const value of ['bukan email', 'a@b.id, c@d.id', 'a@b']) expect((await save(value)).status, value).toBe(422)
  })
})
