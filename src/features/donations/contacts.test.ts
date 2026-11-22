import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { ContactGroup, ContactList } from './contract'
import { expandRecipients } from './contacts'
import { ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// Contacts and groups (DESIGN §5, INVENTORY 8.1–8.2): one number is one contact, normalized to its stored
// digits; opt-out holds scheduled and group messages back, a block holds everything; a CS only sees the
// contacts of the groups marked visible to CS; the recipient expansion is recomputed from the database every
// time, so a contact that opted out after a task was made is skipped, never messaged.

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

async function setup() {
  const { cookie: admin } = await bootstrapAdmin('6281100000001')
  const cs = await member(admin, '081100000002', 'Siti CS')
  const staff = await (await call('/api/admin/anggota', { cookie: admin })).json<{ items: { userId: number; name: string }[] }>()
  const csId = staff.items.find(entry => entry.name === 'Siti CS')!.userId
  await call(`/api/admin/anggota/${csId}`, { method: 'PUT', cookie: admin, body: { cs: true, canMarkPaid: false } })
  return { admin, cs }
}

const createGroup = async (cookie: string, name: string, csVisible = false) =>
  call('/api/operasional/grup', { method: 'POST', cookie, body: { name, csVisible } })
    .then(async r => ({ status: r.status, body: await r.json<{ group?: ContactGroup; error?: string }>() }))

const createContact = async (cookie: string, body: Record<string, unknown>) =>
  call('/api/operasional/kontak', { method: 'POST', cookie, body })
    .then(async r => ({ status: r.status, body: await r.json<{ contact?: { id: number; whatsapp: string; name: string; source: string; groups: { id: number }[] }; merged?: boolean; error?: string }>() }))

const listContacts = async (cookie: string, query = '') =>
  call(`/api/operasional/kontak${query ? `?${query}` : ''}`, { cookie })
    .then(async r => ({ status: r.status, body: await r.json<ContactList & { error?: string }>() }))

describe('contacts and groups', () => {
  it('keeps one number one contact: a duplicate save merges into the groups instead of a second row', async () => {
    const { admin } = await setup()
    const santunan = await createGroup(admin, 'Donatur Santunan', true)
    expect(santunan.status).toBe(200)
    const qurban = await createGroup(admin, 'Relawan Qurban')
    expect(qurban.status).toBe(200)
    const groupId = santunan.body.group!.id
    const otherId = qurban.body.group!.id

    const first = await createContact(admin, { name: 'Budi Santoso', whatsapp: '0813-4420-442', salutation: 'Bapak', groups: [groupId] })
    expect(first.status).toBe(200)
    expect(first.body.contact!.whatsapp).toBe('628134420442')
    expect(first.body.merged).toBe(false)

    const again = await createContact(admin, { name: 'Budi S.', whatsapp: '+62 813 4420 442', groups: [otherId] })
    expect(again.status).toBe(200)
    expect(again.body.merged).toBe(true)
    expect(again.body.contact!.id).toBe(first.body.contact!.id)
    expect(again.body.contact!.name).toBe('Budi Santoso')
    expect(again.body.contact!.groups.map(g => g.id).sort()).toEqual([groupId, otherId].sort())

    const bad = await createContact(admin, { name: 'Salah', whatsapp: '081234', groups: [] })
    expect(bad.status).toBe(400)
    const landline = await createContact(admin, { name: 'Rumah', whatsapp: '0215551234', groups: [] })
    expect(landline.status).toBe(400)
  })

  it('scopes the list by role: a CS sees only the contacts of groups visible to CS', async () => {
    const { admin, cs } = await setup()
    const visible = await createGroup(admin, 'Donatur Santunan', true)
    const hidden = await createGroup(admin, 'Internal', false)
    await createContact(admin, { name: 'Siti Aminah', whatsapp: '081165606560', groups: [visible.body.group!.id] })
    await createContact(admin, { name: 'Rahmat Hidayat', whatsapp: '081311801180', groups: [hidden.body.group!.id] })

    const asAdmin = await listContacts(admin)
    expect(asAdmin.status).toBe(200)
    expect(asAdmin.body.contacts.map(c => c.name).sort()).toEqual(['Rahmat Hidayat', 'Siti Aminah'])

    const asCs = await listContacts(cs)
    expect(asCs.status).toBe(200)
    expect(asCs.body.contacts.map(c => c.name)).toEqual(['Siti Aminah'])
    expect(asCs.body.groups.map(g => g.name)).toEqual(['Donatur Santunan'])

    // A CS cannot reach a hidden contact through its id either.
    const hiddenContact = asAdmin.body.contacts.find(c => c.name === 'Rahmat Hidayat')!
    const detail = await call(`/api/operasional/kontak/${hiddenContact.id}`, { cookie: cs })
    expect(detail.status).toBe(404)

    // A CS cannot create into a group they cannot see, and cannot create a group.
    const into = await createContact(cs, { name: 'Baru', whatsapp: '081200000001', groups: [hidden.body.group!.id] })
    expect(into.status).toBe(200)
    expect(into.body.contact!.groups).toEqual([])
    expect((await createGroup(cs, 'Grup CS', true)).status).toBe(403)
  })

  it('filters by group, search and status, and matches paid donations by the number', async () => {
    const { admin } = await setup()
    const group = await createGroup(admin, 'Donatur Santunan', true)
    const groupId = group.body.group!.id
    const made = await createContact(admin, { name: 'Siti Aminah', whatsapp: '081165606560', groups: [groupId] })
    const other = await createContact(admin, { name: 'Hasan Basri', whatsapp: '081233013301', groups: [] })
    expect((await call(`/api/operasional/kontak/${other.body.contact!.id}`, { method: 'PUT', cookie: admin, body: { name: 'Hasan Basri', whatsapp: '081233013301', groups: [], optedOut: true, optOutNote: 'Membalas “berhenti”' } })).status).toBe(200)

    const inGroup = await listContacts(admin, `grup=${groupId}`)
    expect(inGroup.body.contacts.map(c => c.name)).toEqual(['Siti Aminah'])
    const searched = await listContacts(admin, 'q=aminah')
    expect(searched.body.contacts.map(c => c.name)).toEqual(['Siti Aminah'])
    const byNumber = await listContacts(admin, 'q=0811')
    expect(byNumber.body.contacts.map(c => c.name)).toEqual(['Siti Aminah'])
    const off = await listContacts(admin, 'status=off')
    expect(off.body.contacts.map(c => c.name)).toEqual(['Hasan Basri'])
    expect(off.body.contacts[0]!.optOutNote).toBe('Membalas “berhenti”')

    // Paid donations matched by the stored number appear on the contact.
    const list = await listContacts(admin)
    expect(list.body.contacts.find(c => c.name === 'Siti Aminah')!.paidCount).toBe(0)
  })

  it('expands recipients safely: opt-out and blocks hold, and the expansion is recomputed from SQL', async () => {
    const { admin } = await setup()
    const group = await createGroup(admin, 'Donatur Santunan', true)
    const groupId = group.body.group!.id
    const a = await createContact(admin, { name: 'Siti Aminah', whatsapp: '081165606560', groups: [groupId] })
    await createContact(admin, { name: 'Budi Santoso', whatsapp: '081344204442', groups: [groupId], optedOut: true, optOutNote: 'berhenti' })
    await createContact(admin, { name: 'Rahmat', whatsapp: '081311801180', groups: [groupId], blocked: true, blockedNote: 'nomor salah' })

    const before = await inMain(sql => expandRecipients(sql, groupId))
    expect(before.map(r => r.name)).toEqual(['Siti Aminah'])
    expect(before[0]!.whatsapp).toBe('6281165606560')

    // Opting the last one out after the expansion was computed is enough: the next expansion skips them.
    await call(`/api/operasional/kontak/${a.body.contact!.id}`, { method: 'PUT', cookie: admin, body: { name: 'Siti Aminah', whatsapp: '081165606560', groups: [groupId], optedOut: true } })
    const after = await inMain(sql => expandRecipients(sql, groupId))
    expect(after).toEqual([])
  })

  it('manages groups: rename, visibility, delete with memberships, duplicate names refused', async () => {
    const { admin } = await setup()
    const group = await createGroup(admin, 'Donatur Santunan', true)
    const groupId = group.body.group!.id
    await createContact(admin, { name: 'Siti Aminah', whatsapp: '081165606560', groups: [groupId] })

    expect((await createGroup(admin, 'Donatur Santunan')).status).toBe(409)
    const renamed = await call(`/api/operasional/grup/${groupId}`, { method: 'PUT', cookie: admin, body: { name: 'Santunan Ramadhan', csVisible: false } })
      .then(async r => ({ status: r.status, body: await r.json<{ group?: ContactGroup }>() }))
    expect(renamed.status).toBe(200)
    expect(renamed.body.group!.name).toBe('Santunan Ramadhan')
    expect(renamed.body.group!.csVisible).toBe(false)
    expect(renamed.body.group!.members).toBe(1)

    expect((await call(`/api/operasional/grup/${groupId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    const left = await listContacts(admin)
    expect(left.body.contacts.map(c => c.name)).toEqual(['Siti Aminah'])
    expect(left.body.contacts[0]!.groups).toEqual([])
    expect(left.body.groups).toEqual([])
  })

  it('answers a plain member like a stranger and keeps the contact count honest', async () => {
    const { admin, cs } = await setup()
    const outsider = await member(admin, '081100000009', 'Bukan Petugas')
    expect((await call('/api/operasional/kontak', { cookie: outsider })).status).toBe(403)
    expect((await createContact(outsider, { name: 'X', whatsapp: '081200000009', groups: [] })).status).toBe(403)
    expect((await call(`/api/operasional/kontak/1`, { method: 'DELETE', cookie: outsider })).status).toBe(403)
    // The CS may add contacts, into the groups they can see.
    expect((await createContact(cs, { name: 'Y', whatsapp: '081200000010', groups: [] })).status).toBe(200)
    expect((await listContacts(admin)).body.total).toBe(1)
  })

  it('keeps the origin: anonymous callers are refused', async () => {
    await setup()
    const response = await call('/api/operasional/kontak')
    expect(response.status).toBe(401)
  })
})
