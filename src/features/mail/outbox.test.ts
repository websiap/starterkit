import { runInDurableObject } from 'cloudflare:test'
import { env as workerEnv } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { deliverDue, enqueueMail, mailEnabled, mailStatus, nextMailDue, RETRY_DELAYS, type Transport } from './server'
import { SmtpError, type Envelope, type SmtpConfig } from './smtp'

const KEY = 'ab'.repeat(32)
const env = { SETTINGS_KEY: KEY }

const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(workerEnv.DB.get(workerEnv.DB.idFromName('main')), (_, state) => callback(state.storage))

async function configure(storage: DurableObjectStorage, extra: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { 'mail.enabled': true, 'mail.host': 'smtp.kantor.id', 'mail.fromAddress': 'noreply@kantor.id', 'mail.username': 'noreply@kantor.id', ...extra }
  for (const [key, value] of Object.entries(values)) putSetting(storage.sql, key, value, null)
  putSetting(storage.sql, 'mail.password', await encryptSecret(KEY, 'mail.password', 'rahasia'), null)
}

/** A fake SMTP server: records what it sends; `refuse` maps a recipient to the error its RCPT gets. */
function fakeTransport(refuse: Record<string, SmtpError> = {}, failOpen: Error | null = null) {
  const sent: Envelope[] = []
  const configs: SmtpConfig[] = []
  const transport: Transport = async (config) => {
    configs.push(config)
    if (failOpen) throw failOpen
    return {
      send: async (envelope) => { const error = refuse[envelope.to]; if (error) throw error; sent.push(envelope); return '250 queued' },
      close: async () => {},
    }
  }
  return { sent, configs, transport }
}

const ctxOf = (storage: DurableObjectStorage) => ({ storage, env, write: <T>(step: () => T | Promise<T>) => Promise.resolve(step()) })
const rows = (storage: DurableObjectStorage) => storage.sql.exec<{ id: number; status: string; attempts: number; text_body: string; next_attempt_at: number; last_error: string | null }>(
  'SELECT id, status, attempts, text_body, next_attempt_at, last_error FROM mail_outbox ORDER BY id').toArray()

describe('enqueueMail', () => {
  it('is saved or dropped with the transaction that adds it', () => inMain(async (storage) => {
    expect(() => storage.transactionSync(() => {
      enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' })
      throw new Error('rollback')
    })).toThrow('rollback')
    expect(rows(storage)).toEqual([])
    storage.transactionSync(() => enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T', ref: 'x:1' }))
    expect(mailStatus(storage.sql, 'x:1')).toMatchObject({ status: 'pending', attempts: 0, lastError: null })
  }))

  it('refuses a malformed recipient or subject', () => inMain((storage) => {
    expect(() => enqueueMail(storage.sql, { to: 'a@b.id>\r\nRCPT TO:<c@d.id', subject: 'S', text: 'T' })).toThrow(/recipient/)
    expect(() => enqueueMail(storage.sql, { to: 'a@b.id', subject: ' ', text: 'T' })).toThrow(/subject/)
  }))
})

describe('mailEnabled', () => {
  it('needs the switch, host, sender, and a saved password', () => inMain(async (storage) => {
    expect(mailEnabled(storage.sql)).toBe(false)
    await configure(storage)
    expect(mailEnabled(storage.sql)).toBe(true)
    putSetting(storage.sql, 'mail.password', null, null)
    expect(mailEnabled(storage.sql)).toBe(false)
  }))
})

describe('deliverDue', () => {
  it('sends due mail with the saved settings and empties the bodies', () => inMain(async (storage) => {
    await configure(storage, { 'mail.fromName': 'Kantor', 'mail.port': 587, 'mail.security': 'starttls' })
    enqueueMail(storage.sql, { to: 'a@b.id', subject: 'Undangan', text: 'https://x.id/gabung/token', ref: 'inv:1' })
    const fake = fakeTransport()
    expect(await deliverDue(ctxOf(storage), fake.transport)).toEqual({ sent: 1, failed: 0, retrying: 0 })
    expect(fake.configs).toEqual([{ host: 'smtp.kantor.id', port: 587, security: 'starttls', username: 'noreply@kantor.id', password: 'rahasia', clientName: 'kantor.id' }])
    expect(fake.sent[0]).toMatchObject({ from: 'noreply@kantor.id', to: 'a@b.id' })
    expect(fake.sent[0]!.data).toContain('From: "Kantor" <noreply@kantor.id>')
    expect(rows(storage)[0]).toMatchObject({ status: 'sent', attempts: 1, text_body: '' })
    expect(mailStatus(storage.sql, 'inv:1')).toMatchObject({ status: 'sent' })
    expect(nextMailDue(storage.sql)).toBeNull()
  }))

  it('retries a temporary failure later and gives up after the last delay', () => inMain(async (storage) => {
    await configure(storage)
    enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' }, 0)
    const fake = fakeTransport({ 'a@b.id': new SmtpError('451 try later', 451) })
    let now = 1_000
    for (const delay of RETRY_DELAYS) {
      expect(await deliverDue(ctxOf(storage), fake.transport, () => now)).toEqual({ sent: 0, failed: 0, retrying: 1 })
      expect(rows(storage)[0]).toMatchObject({ status: 'pending', next_attempt_at: now + delay, last_error: '451 try later' })
      expect(nextMailDue(storage.sql)).toBe(now + delay)
      expect(await deliverDue(ctxOf(storage), fake.transport, () => now + delay - 1)).toEqual({ sent: 0, failed: 0, retrying: 0 })
      now += delay
    }
    expect(await deliverDue(ctxOf(storage), fake.transport, () => now)).toEqual({ sent: 0, failed: 1, retrying: 0 })
    expect(rows(storage)[0]).toMatchObject({ status: 'failed', attempts: RETRY_DELAYS.length + 1, text_body: '' })
  }))

  it('fails a mail the server refuses for good, and still sends the others', () => inMain(async (storage) => {
    await configure(storage)
    enqueueMail(storage.sql, { to: 'gone@b.id', subject: 'S', text: 'T' })
    enqueueMail(storage.sql, { to: 'ok@b.id', subject: 'S', text: 'T' })
    const fake = fakeTransport({ 'gone@b.id': new SmtpError('550 no such user', 550) })
    expect(await deliverDue(ctxOf(storage), fake.transport)).toEqual({ sent: 1, failed: 1, retrying: 0 })
    expect(rows(storage).map(row => row.status)).toEqual(['failed', 'sent'])
  }))

  it('retries every mail when the server refuses the sign-in, even with a 5xx', () => inMain(async (storage) => {
    await configure(storage)
    enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' })
    const fake = fakeTransport({}, new SmtpError('AUTH PLAIN: 535 bad credentials', 535))
    expect(await deliverDue(ctxOf(storage), fake.transport)).toEqual({ sent: 0, failed: 0, retrying: 1 })
    expect(rows(storage)[0]).toMatchObject({ status: 'pending', attempts: 1, last_error: 'AUTH PLAIN: 535 bad credentials' })
  }))

  it('leaves mail waiting, without counting a try, while settings are incomplete or turned off', () => inMain(async (storage) => {
    enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' })
    const fake = fakeTransport()
    expect(await deliverDue(ctxOf(storage), fake.transport)).toEqual({ sent: 0, failed: 0, retrying: 0 })
    expect(nextMailDue(storage.sql)).toBeNull()
    await configure(storage)
    expect(await deliverDue({ ...ctxOf(storage), env: { SETTINGS_KEY: 'cd'.repeat(32) } }, fake.transport)).toEqual({ sent: 0, failed: 0, retrying: 1 })
    expect(rows(storage)[0]).toMatchObject({ status: 'pending', attempts: 0 })
    expect(rows(storage)[0]!.last_error).toMatch(/Kata sandi SMTP/)
    expect(fake.configs).toEqual([])
  }))

  it('sends again a mail whose delivery died, once its claim is stale', () => inMain(async (storage) => {
    await configure(storage)
    const id = enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' }, 0)
    storage.sql.exec("UPDATE mail_outbox SET status = 'sending', claimed_at = 1000 WHERE id = ?", id)
    const fake = fakeTransport()
    expect(await deliverDue(ctxOf(storage), fake.transport, () => 2000)).toEqual({ sent: 0, failed: 0, retrying: 0 })
    expect(nextMailDue(storage.sql)).toBe(1000 + 10 * 60_000)
    expect(await deliverDue(ctxOf(storage), fake.transport, () => 1000 + 10 * 60_000)).toEqual({ sent: 1, failed: 0, retrying: 0 })
  }))

  it('deletes finished mail after 30 days', () => inMain(async (storage) => {
    await configure(storage)
    enqueueMail(storage.sql, { to: 'a@b.id', subject: 'S', text: 'T' }, 0)
    await deliverDue(ctxOf(storage), fakeTransport().transport, () => 0)
    await deliverDue(ctxOf(storage), fakeTransport().transport, () => 30 * 24 * 3_600_000 - 1)
    expect(rows(storage)).toHaveLength(1)
    await deliverDue(ctxOf(storage), fakeTransport().transport, () => 30 * 24 * 3_600_000)
    expect(rows(storage)).toEqual([])
  }))
})
