import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Category, CheckoutResult, TaskDetail, TaskView, TemplateView } from './contract'
import { insertTask } from './tasks'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The CS tasks (DESIGN §5, INVENTORY 7.1–7.3, 7.10, 7.12): a checkout, a donor proof and a settlement each
// create their task in the same transaction; a duplicate of any of them creates nothing more. Opening the
// wa.me link records nothing — only the explicit mark does, and eligibility is rechecked when the task is
// shown and again when it is marked. A gift paid meanwhile drops its open waiting tasks.

const donor = { salutation: 'Bapak', name: 'Hadi Santoso', whatsapp: '0812-3456-7890', email: '', anonim: false, prayer: '', answers: {} }
const preset = (n: number) => ({ t: 'preset', preset: n, custom: '' })
const PASS = 'Permanent-member-123!'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

async function member(admin: string, number: string, name: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: number, password: 'Initial-password-123!', role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: 'Initial-password-123!' } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: 'Initial-password-123!', newPassword: PASS } })
  const cookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: number, password: PASS } }))
  await call('/api/akun/profil', { method: 'PUT', cookie, body: { name, salutation: '', email: '', bio: '', address: '' } })
  return cookie
}

/** A published campaign with one active bank account and one CS (canMarkPaid) on its team. */
async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const { categories } = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: Category[] }>()
  const made = await call('/api/admin/kampanye', {
    method: 'POST', cookie: admin, body: { title: 'Santunan Yatim Ramadhan', categoryId: categories[0]!.id, currency: 'IDR' },
  }).then(async response => (await response.json<{ campaign: { id: number } }>()))
  expect((await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })).status).toBe(200)
  await call('/api/admin/rekening', { method: 'POST', cookie: admin, body: { label: 'BCA', number: '123 456 7890', holder: 'Yayasan Amal Sejahtera' } })
  const cs = await member(admin, '081100000002', 'Siti CS')
  const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
  const csId = staff.items.find(entry => entry.name === 'Siti CS')!.userId
  await call(`/api/admin/anggota/${csId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: true } })
  await call(`/api/admin/kampanye/${made.campaign.id}/cs`, { method: 'PUT', cookie: admin, body: { userId: csId, weight: 3 } })
  return { admin, cs, campaignId: made.campaign.id, csId }
}

const checkout = async (campaignId: number, key?: string) => {
  const response = await call('/api/donasi/checkout', {
    method: 'POST', body: { key: key ?? `key-${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`, campaignId, answer: preset(50000), donor, bankAccountId: null, referralCode: '' },
  })
  expect(response.status).toBe(200)
  return response.json<CheckoutResult>()
}

const donationId = (invoice: string) => inMain(sql => sql.exec<{ id: number }>('SELECT id FROM donations_donations WHERE invoice = ?', invoice).one().id)

const tasks = async (cookie: string, tab = 'open', kind = 'all') =>
  call(`/api/operasional/tugas?tab=${tab}&kind=${kind}`, { cookie })
    .then(async r => ({ status: r.status, body: await r.json<{ tasks?: TaskView[]; error?: string }>() }))

const detail = async (cookie: string, id: number) =>
  call(`/api/operasional/tugas/${id}`, { cookie })
    .then(async r => ({ status: r.status, body: await r.json<TaskDetail & { error?: string }>() }))

const mark = async (cookie: string, id: number, body: Record<string, unknown>) =>
  call(`/api/operasional/tugas/${id}`, { method: 'POST', cookie, body })
    .then(async r => ({ status: r.status, body: await r.json<{ task?: TaskView; error?: string }>() }))

describe('cs tasks', () => {
  it('a checkout creates one new-donation task for the assigned CS, with the template rendered; a retried checkout creates no second one', async () => {
    const { admin, cs, campaignId } = await setup()
    const key = `key-${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`
    const first = await checkout(campaignId, key)
    await checkout(campaignId, key)
    const list = await tasks(admin)
    expect(list.body.tasks).toHaveLength(1)
    const task = list.body.tasks![0]!
    expect(task.kind).toBe('new_donation')
    expect(task.invoice).toBe(first.donation.invoice)
    expect(task.assigneeName).toBe('Siti CS')
    expect(task.contactName).toBe('Hadi Santoso')
    expect(task.whatsapp).toBe('6281234567890')
    const detailView = await detail(admin, task.id)
    expect(detailView.status).toBe(200)
    expect(detailView.body.message).toContain(first.donation.invoice)
    expect(detailView.body.message).toContain('Rp 50.000')
    expect(detailView.body.message).toContain('BCA 123 456 7890')
    expect(detailView.body.message).not.toContain('{')
    expect(detailView.body.checks.map(c => c.label)).toContain('Donasi masih menunggu pembayaran')
    // The assigned CS sees it; opening the detail is not sending.
    expect((await detail(cs, task.id)).status).toBe(200)
  })

  it('a donor proof or report creates a review task; the settlement creates exactly one success task even when confirmed twice', async () => {
    const { admin, campaignId } = await setup()
    const made = await checkout(campaignId)
    const invoice = made.donation.invoice
    // Exchange for the invoice cookie, then report and upload.
    const jar: string[] = []
    const exchange = await call('/api/donasi/invoice/tukar', { method: 'POST', body: { token: made.token } })
    expect(exchange.status).toBe(200)
    jar.push(exchange.headers.get('set-cookie')!.split(';')[0]!)
    expect((await call(`/api/donasi/invoice/${invoice}/lapor`, { method: 'POST', cookie: jar[0], body: { note: 'Sudah transfer pagi tadi' } })).status).toBe(200)
    let list = await tasks(admin, 'open', 'proof')
    expect(list.body.tasks).toHaveLength(1)
    expect(list.body.tasks![0]!.invoice).toBe(invoice)
    // Another report is allowed, but it does not make a second open review task.
    expect((await call(`/api/donasi/invoice/${invoice}/lapor`, { method: 'POST', cookie: jar[0], body: { note: 'lagi' } })).status).toBe(200)
    list = await tasks(admin, 'open', 'proof')
    expect(list.body.tasks).toHaveLength(1)

    // Settle: one success task. Confirming again is a kept no-op and must not add a second one.
    expect((await call(`/api/operasional/donasi/${await donationId(made.donation.invoice)}`, { method: 'POST', cookie: admin, body: { action: 'confirm', reference: 'BCA 12/03' } })).status).toBe(200)
    expect((await call(`/api/operasional/donasi/${await donationId(made.donation.invoice)}`, { method: 'POST', cookie: admin, body: { action: 'confirm', reference: 'BCA 12/03' } })).status).toBe(200)
    list = await tasks(admin, 'open', 'success')
    expect(list.body.tasks).toHaveLength(1)
    const successDetail = await detail(admin, list.body.tasks![0]!.id)
    expect(successDetail.body.message).toContain('/kuitansi/')
  })

  it('marking is explicit and records who did it; skipping needs a reason; a plain member is a stranger', async () => {
    const { admin, cs, campaignId } = await setup()
    const outsider = await member(admin, '081100000009', 'Bukan Petugas')
    const made = await checkout(campaignId)
    const list = await tasks(admin)
    const task = list.body.tasks![0]!
    expect((await tasks(outsider)).status).toBe(403)
    expect((await detail(outsider, task.id)).status).toBe(403)
    expect((await mark(outsider, task.id, { result: 'sent' })).status).toBe(403)
    expect((await mark(cs, task.id, { result: 'skipped' })).status).toBe(400)
    const skipped = await mark(cs, task.id, { result: 'skipped', reason: 'Nomor tidak aktif / salah' })
    expect(skipped.status).toBe(200)
    expect(skipped.body.task!.state).toBe('skipped')
    expect(skipped.body.task!.actorName).toBe('Siti CS')
    expect((await detail(cs, task.id)).status).toBe(409)
    // The done tab shows the outcome.
    const done = await tasks(admin, 'done')
    expect(done.body.tasks!.map(t => t.state)).toContain('skipped')
  })

  it('eligibility is rechecked at the mark: a donation paid meanwhile drops the waiting task with a 409', async () => {
    const { admin, campaignId } = await setup()
    const made = await checkout(campaignId)
    const list = await tasks(admin)
    const task = list.body.tasks!.find(t => t.kind === 'new_donation')!
    expect((await call(`/api/operasional/donasi/${await donationId(made.donation.invoice)}`, { method: 'POST', cookie: admin, body: { action: 'confirm', reference: 'BCA 12/03' } })).status).toBe(200)
    const attempt = await mark(admin, task.id, { result: 'sent' })
    expect(attempt.status).toBe(409)
    const done = await tasks(admin, 'done')
    const dropped = done.body.tasks!.find(t => t.id === task.id)!
    expect(dropped.state).toBe('dropped')
    expect(dropped.resultNote).toContain('tidak menunggu')
  })

  it('an opted-out or blocked contact never reaches the reminder list; own-donation tasks survive an opt-out', async () => {
    const { admin, campaignId } = await setup()
    const made = await checkout(campaignId)
    const dbId = await donationId(made.donation.invoice)
    // The checkout created the contact from the donation; find it.
    const contacts = await call('/api/operasional/kontak', { cookie: admin }).then(async r => r.json<{ contacts: { id: number; whatsapp: string }[] }>())
    const contact = contacts.contacts.find(c => c.whatsapp === '6281234567890')!
    // A follow-up stage task, created the way the scheduler will (dedupe by donation+stage).
    const created = await inMain(sql => insertTask(sql, {
      kind: 'followup', donationId: dbId, contactId: contact.id, stage: 1, templateName: 'Pengingat tahap 1', message: 'Pengingat pembayaran.',
    }, Date.now()))
    expect(created.created).toBe(true)
    const again = await inMain(sql => insertTask(sql, {
      kind: 'followup', donationId: dbId, contactId: contact.id, stage: 1, templateName: 'Pengingat tahap 1', message: 'Pengingat pembayaran.',
    }, Date.now()))
    expect(again.created).toBe(false)

    // The new-donation task (the donor's own) is still open; the reminder shows too.
    let open = await tasks(admin)
    expect(open.body.tasks!.map(t => t.kind).sort()).toEqual(['followup', 'new_donation'])

    // Opt out: the reminder disappears from the list and refuses its detail; the donor's own task stays.
    expect((await call(`/api/operasional/kontak/${contact.id}`, { method: 'PUT', cookie: admin, body: { name: 'Hadi Santoso', whatsapp: '0812-3456-7890', groups: [], optedOut: true, optOutNote: 'berhenti' } })).status).toBe(200)
    open = await tasks(admin)
    expect(open.body.tasks!.map(t => t.kind)).toEqual(['new_donation'])
    const followup = (await tasks(admin, 'done')).body.tasks!.find(t => t.kind === 'followup')!
    expect(followup.state).toBe('dropped')

    // A blocked number gets nothing at all: the donor's own task is dropped too.
    expect((await call(`/api/operasional/kontak/${contact.id}`, { method: 'PUT', cookie: admin, body: { name: 'Hadi Santoso', whatsapp: '0812-3456-7890', groups: [], optedOut: true, blocked: true, blockedNote: 'nomor salah' } })).status).toBe(200)
    open = await tasks(admin)
    expect(open.body.tasks).toEqual([])
  })

  it('a CS can mint a fresh invoice link as a task; other people\'s donations and paid ones are refused', async () => {
    const { admin, cs, campaignId } = await setup()
    const otherCs = await member(admin, '081100000003', 'Dewi CS')
    const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
    const dewiId = staff.items.find(entry => entry.name === 'Dewi CS')!.userId
    await call(`/api/admin/anggota/${dewiId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
    const made = await checkout(campaignId)
    const made2 = await checkout(campaignId)

    const link = await call('/api/operasional/tugas', { method: 'POST', cookie: cs, body: { kind: 'receipt_link', donationId: await donationId(made.donation.invoice) } })
      .then(async r => ({ status: r.status, body: await r.json<{ task?: TaskView; error?: string }>() }))
    expect(link.status).toBe(200)
    const detailView = await detail(cs, link.body.task!.id)
    expect(detailView.body.message).toMatch(new RegExp(`/invoice/${made.donation.invoice}#[0-9a-f]{48}`))
    // Two links are allowed (the donor may lose the first), each with its own capability.
    expect((await call('/api/operasional/tugas', { method: 'POST', cookie: cs, body: { kind: 'receipt_link', donationId: await donationId(made.donation.invoice) } })).status).toBe(200)

    // A CS cannot mint a link for a donation not assigned to them.
    expect((await call('/api/operasional/tugas', { method: 'POST', cookie: otherCs, body: { kind: 'receipt_link', donationId: await donationId(made2.donation.invoice) } })).status).toBe(404)
    // A paid donation refuses a new link.
    expect((await call(`/api/operasional/donasi/${await donationId(made.donation.invoice)}`, { method: 'POST', cookie: admin, body: { action: 'confirm', reference: 'BCA 12/03' } })).status).toBe(200)
    expect((await call('/api/operasional/tugas', { method: 'POST', cookie: admin, body: { kind: 'receipt_link', donationId: await donationId(made.donation.invoice) } })).status).toBe(409)
  })

  it('templates are administrator-only, seeded, and editable', async () => {
    const { admin, cs } = await setup()
    const list = await call('/api/admin/pesan', { cookie: admin }).then(async r => ({ status: r.status, body: await r.json<{ templates?: TemplateView[] }>() }))
    expect(list.status).toBe(200)
    const names = list.body.templates!.map(t => t.name).sort()
    expect(names.sort()).toEqual(['Bukti transfer masuk', 'Donasi baru', 'Pengingat tahap 1', 'Pengingat tahap 2', 'Pengingat tahap 3', 'Pengingat tahap 4', 'Pengingat tahap 5', 'Terima kasih', 'Tautan invoice'].sort())
    expect((await call('/api/admin/pesan', { cookie: cs })).status).toBe(403)
    const first = list.body.templates![0]!
    const saved = await call(`/api/admin/pesan/${first.id}`, { method: 'PUT', cookie: admin, body: { kind: first.kind, stage: first.stage, name: first.name, body: 'Halo {nama}, donasi {invoice} dari *{kampanye}* {rahasia}' } })
      .then(async r => ({ status: r.status, body: await r.json<{ template?: TemplateView }>() }))
    expect(saved.status).toBe(200)
    expect(saved.body.template!.body).toContain('{rahasia}')
    // The unknown token never fills from data when rendered.
    const made = await checkout(await (async () => {
      const { categories } = await (await call('/api/admin/kategori', { cookie: admin })).json<{ categories: Category[] }>()
      const made = await call('/api/admin/kampanye', { method: 'POST', cookie: admin, body: { title: 'Kabar', categoryId: categories[0]!.id, currency: 'IDR' } })
        .then(async r => r.json<{ campaign: { id: number } }>())
      await call(`/api/admin/kampanye/${made.campaign.id}`, { method: 'POST', cookie: admin, body: { action: 'publish' } })
      return made.campaign.id
    })())
    const tasks1 = await tasks(admin)
    const task = tasks1.body.tasks!.find(t => t.invoice !== null && t.kind === 'new_donation')!
    const shown = await detail(admin, task.id)
    expect(shown.body.message).not.toContain('rahasia">')
  })

  it('the team home counts stay in-app and scoped', async () => {
    const { admin, cs, campaignId } = await setup()
    const outsider = await member(admin, '081100000009', 'Bukan Petugas')
    await checkout(campaignId)
    const alerts = await call('/api/operasional/ringkasan', { cookie: admin }).then(async r => r.json<{ donationsWaiting: number; proofsWaiting: number; tasksDue: number; tasksToday: number }>())
    expect(alerts.donationsWaiting).toBe(1)
    expect(alerts.tasksDue).toBe(1)
    expect(alerts.proofsWaiting).toBe(0)
    expect((await call('/api/operasional/ringkasan', { cookie: outsider })).status).toBe(403)
    // The CS sees their own queue's counts.
    const csAlerts = await call('/api/operasional/ringkasan', { cookie: cs }).then(async r => r.json<{ tasksDue: number }>())
    expect(csAlerts.tasksDue).toBe(1)
  })
})
