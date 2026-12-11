import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { deliverDue, type Transport } from '@/features/mail/server'
import type { Envelope } from '@/features/mail/smtp'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { CreateInvitationsResult, Invitation, IssuedInvitation, Me } from './contract'

// Invitation emails through the starter's mail plugin: queued in the invitation's transaction, delivered by the alarm.

const inMain = <R>(callback: (storage: DurableObjectStorage) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage))

type OutboxRow = { to_address: string; subject: string; text_body: string; ref: string; status: string }
const outbox = () => inMain(storage => storage.sql.exec<OutboxRow>('SELECT to_address, subject, text_body, ref, status FROM mail_outbox ORDER BY id').toArray())

async function configureMail() {
  await inMain(async (storage) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kantor.test', 'mail.fromAddress': 'noreply@kantor.test' })) putSetting(storage.sql, key, value, null)
    putSetting(storage.sql, 'mail.password', await encryptSecret((env as unknown as { SETTINGS_KEY: string }).SETTINGS_KEY, 'mail.password', 'rahasia'), null)
  })
}

async function invite(cookie: string, text: string, sendEmail: boolean) {
  const response = await call('/api/ruangtim/invitations', { method: 'POST', cookie, body: { text, role: 'member', sendEmail } })
  expect(response.status).toBe(201)
  return response.json<CreateInvitationsResult>()
}

const list = async (cookie: string) => (await call('/api/ruangtim/invitations', { cookie })).json<Invitation[]>()

describe('invitation emails', () => {
  it('tells the app whether mail is set up', async () => {
    const { cookie } = await bootstrapAdmin('rina')
    expect((await (await call('/api/ruangtim/me', { cookie })).json<Me>()).company.mail).toBe(false)
    await configureMail()
    expect((await (await call('/api/ruangtim/me', { cookie })).json<Me>()).company.mail).toBe(true)
  })

  it('queues one email per new link, with the link, role, and expiry', async () => {
    const { cookie } = await bootstrapAdmin('rina')
    await configureMail()
    const result = await invite(cookie, 'Budi Santoso budi@contoh.test\nsari@contoh.test\nbukan-email', true)
    expect(result.created.map(created => created.mail)).toEqual([{ status: 'pending', error: null }, { status: 'pending', error: null }])
    const rows = await outbox()
    expect(rows.map(row => row.to_address)).toEqual(['budi@contoh.test', 'sari@contoh.test'])
    expect(rows[0]!.subject).toMatch(/^Undangan bergabung ke /)
    expect(rows[0]!.ref).toBe(`ruangtim:invitation:${result.created[0]!.id}`)
    expect(rows[0]!.text_body).toContain('Halo Budi Santoso,')
    expect(rows[0]!.text_body).toContain('sebagai Anggota')
    expect(rows[0]!.text_body).toContain(result.created[0]!.link)
    expect(rows[1]!.text_body).toContain(result.created[1]!.link)
    expect((await list(cookie)).every(invitation => invitation.mail !== null)).toBe(true)
  })

  it('sends nothing when not asked or when mail is not set up', async () => {
    const { cookie } = await bootstrapAdmin('rina')
    expect((await invite(cookie, 'a@contoh.test', true)).created[0]!.mail).toBeNull()
    await configureMail()
    expect((await invite(cookie, 'b@contoh.test', false)).created[0]!.mail).toBeNull()
    expect(await outbox()).toEqual([])
    expect((await list(cookie)).map(invitation => invitation.mail)).toEqual([null, null])
  })

  it('emails the new link of a resent invitation when asked', async () => {
    const { cookie } = await bootstrapAdmin('rina')
    await configureMail()
    const [first] = (await invite(cookie, 'budi@contoh.test', false)).created
    const quiet = await call(`/api/ruangtim/invitations/${first!.id}/resend`, { method: 'POST', cookie })
    expect((await quiet.json<IssuedInvitation>()).mail).toBeNull()
    const resent = await (await call(`/api/ruangtim/invitations/${first!.id}/resend`, { method: 'POST', cookie, body: { sendEmail: true } })).json<IssuedInvitation>()
    expect(resent.mail).toEqual({ status: 'pending', error: null })
    const rows = await outbox()
    expect(rows).toHaveLength(1)
    expect(rows[0]!.text_body).toContain(resent.link)
  })

  it('shows the delivery result in the list', async () => {
    const { cookie } = await bootstrapAdmin('rina')
    await configureMail()
    await invite(cookie, 'budi@contoh.test', true)
    const sent: Envelope[] = []
    const transport: Transport = async () => ({ send: async (envelope) => { sent.push(envelope); return '250 queued' }, close: async () => {} })
    // Later than any retry delay, in case the test runtime's own alarm already tried the unreachable host.
    await inMain(storage => deliverDue({ storage, env, write: step => Promise.resolve(step()) }, transport, () => Date.now() + 7 * 3_600_000))
    expect(sent.map(envelope => envelope.to)).toEqual(['budi@contoh.test'])
    expect((await list(cookie))[0]!.mail).toEqual({ status: 'sent', error: null })
  })
})
