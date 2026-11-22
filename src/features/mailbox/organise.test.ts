import { env } from 'cloudflare:workers'
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { MAX_BULK, parseMailQuery } from './contract'
import { aliasOf, deliver, emptyBucket, eml, list, mailRow, receive, setting, sql, stateOf, subjects, userId, world, type Row } from './fixtures'
import { PURGE_BATCH } from './server'

// Labels, bulk actions, search, the trash purge, deleting an account's files, and live updates
// (docs/mailbox/SPEC.md, PLAN phase 2).

afterEach(emptyBucket)

type Label = { id: string; name: string; color: string; email_count: number }
const label = async (cookie: string, name: string, color?: string) =>
  (await call('/api/mailbox/labels', { method: 'POST', cookie, body: { name, ...(color ? { color } : {}) } })).json<Label>()
const patch = (cookie: string, id: string, body: unknown) => call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie, body })
const mailbox = () => env.DB.get(env.DB.idFromName('main'))

describe('labels', () => {
  it('creates, renames, recolours, lists, and deletes a label, and refuses a duplicate name in any case', async () => {
    const { sari } = await world()
    const work = await label(sari, 'Kerja', '#FF0000')
    expect(work).toMatchObject({ name: 'Kerja', color: '#ff0000', email_count: 0 })
    expect((await call('/api/mailbox/labels', { method: 'POST', cookie: sari, body: { name: 'kerja' } })).status).toBe(409)
    for (const bad of [{}, { name: '' }, { name: 'x'.repeat(41) }, { name: 'ok', color: 'red' }]) {
      expect((await call('/api/mailbox/labels', { method: 'POST', cookie: sari, body: bad })).status).toBe(400)
    }
    const other = await label(sari, 'Belanja')
    expect((await call(`/api/mailbox/labels/${other.id}`, { method: 'PATCH', cookie: sari, body: { name: 'KERJA' } })).status).toBe(409)
    const renamed = await call(`/api/mailbox/labels/${work.id}`, { method: 'PATCH', cookie: sari, body: { name: 'Kantor', color: '#00ff00' } })
    expect(await renamed.json()).toMatchObject({ name: 'Kantor', color: '#00ff00' })
    expect((await call(`/api/mailbox/labels/${work.id}`, { method: 'PATCH', cookie: sari, body: {} })).status).toBe(400)
    expect((await (await call('/api/mailbox/labels', { cookie: sari })).json<Label[]>()).map(item => item.name)).toEqual(['Belanja', 'Kantor'])
    expect((await call(`/api/mailbox/labels/${work.id}`, { method: 'DELETE', cookie: sari })).status).toBe(200)
    expect((await call(`/api/mailbox/labels/${work.id}`, { method: 'DELETE', cookie: sari })).status).toBe(404)
  })

  it('shares the labels: everyone sees them, and anyone may rename or delete one', async () => {
    const { admin, sari, budi } = await world()
    const shared = await label(sari, 'Penting')
    for (const cookie of [admin, budi]) expect((await (await call('/api/mailbox/labels', { cookie })).json<Label[]>()).map(item => item.name)).toEqual(['Penting'])
    expect((await call('/api/mailbox/labels', { method: 'POST', cookie: admin, body: { name: 'penting' } })).status).toBe(409) // one set of names
    expect((await call(`/api/mailbox/labels/${shared.id}`, { method: 'PATCH', cookie: budi, body: { name: 'Mendesak' } })).status).toBe(200)
    expect((await call(`/api/mailbox/labels/${shared.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await (await call('/api/mailbox/labels', { cookie: sari })).json()).toEqual([])
    expect((await call('/api/mailbox/labels')).status).toBe(401)
  })

  it('labels and unlabels an email, shows the label on rows, and filters and counts by it', async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('sari')
    const a = await mailRow(alias, 1, 'satu')
    const b = await mailRow(alias, 2, 'dua')
    const work = await label(sari, 'Kerja')
    const labelled = await patch(sari, a, { addLabel: work.id })
    expect((await labelled.json<Row>()).labels).toEqual([{ id: work.id, name: 'Kerja', color: '#2563eb' }])
    await patch(sari, a, { addLabel: work.id }) // twice: still one
    expect(subjects(await list(sari, `?label=${work.id}`))).toEqual(['satu'])
    expect((await list(sari, `?label=${work.id}`)).items[0]!.labels).toHaveLength(1)
    expect(subjects(await list(sari))).toEqual(['dua', 'satu'])
    expect((await (await call('/api/mailbox/labels', { cookie: sari })).json<Label[]>())[0]!.email_count).toBe(1)
    expect((await (await call('/api/mailbox/counts', { cookie: sari })).json<{ labels: Record<string, number> }>()).labels).toEqual({ [work.id]: 1 })

    // A label's view shows archived mail too, but not the trash.
    await patch(sari, a, { archived: true })
    expect(subjects(await list(sari, `?label=${work.id}`))).toEqual(['satu'])
    await patch(sari, a, { trashed: true })
    expect(subjects(await list(sari, `?label=${work.id}`))).toEqual([])

    await patch(sari, a, { removeLabel: work.id, trashed: false })
    expect((await (await call(`/api/mailbox/emails/${a}`, { cookie: sari })).json<Row>()).labels).toEqual([])
    expect(b).toBeTruthy()
  })

  it('shows a label put by one user to all, and refuses a label that does not exist, changing nothing', async () => {
    const { admin, sari } = await world()
    const email = await mailRow(await aliasOf('sari'), 1, 'untuk semua')
    const review = await label(admin, 'Tinjau')
    expect((await (await patch(admin, email, { addLabel: review.id })).json<Row>()).labels.map(item => item.name)).toEqual(['Tinjau'])
    expect((await list(sari)).items[0]!.labels.map(item => item.name)).toEqual(['Tinjau'])
    expect(subjects(await list(sari, `?label=${review.id}`))).toEqual(['untuk semua'])
    const response = await patch(sari, email, { addLabel: crypto.randomUUID(), starred: true })
    expect(response.status).toBe(404)
    expect(await stateOf(email)).toMatchObject({ is_starred: 0 })
  })

  it('removes a label from its emails when it is deleted, and keeps the emails', async () => {
    const { sari, ids } = await world()
    const email = await mailRow(await aliasOf('sari'), 1)
    const work = await label(sari, 'Kerja')
    await patch(sari, email, { addLabel: work.id })
    await call(`/api/mailbox/labels/${work.id}`, { method: 'DELETE', cookie: sari })
    expect(await sql(db => db.exec('SELECT 1 FROM mailbox_email_labels').toArray().length)).toBe(0)
    expect(await stateOf(email)).toBeDefined()
  })
})

describe('bulk actions', () => {
  const bulk = (cookie: string, body: unknown, method = 'PATCH') => call('/api/mailbox/emails/bulk', { method, cookie, body })

  it('changes more than 100 emails at once, and refuses an empty, an oversized, or a malformed request', async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('sari')
    const emails: string[] = []
    for (let i = 0; i < 150; i++) emails.push(await mailRow(alias, i))
    const response = await bulk(sari, { ids: emails, patch: { read: true, archived: true } })
    expect(await response.json()).toEqual({ updated: 150 })
    expect(await sql(db => db.exec('SELECT count(*) AS n FROM mailbox_emails WHERE is_read = 1 AND is_archived = 1').one().n)).toBe(150)
    expect((await bulk(sari, { ids: [], patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: Array.from({ length: MAX_BULK + 1 }, () => crypto.randomUUID()), patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: ['x'], patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: emails.slice(0, 1) })).status).toBe(400)
    expect((await bulk(sari, { ids: emails.slice(0, 1), patch: {} })).status).toBe(400)
  })

  it('skips ids that do not exist, and counts only the emails it changed', async () => {
    const { sari } = await world()
    const mine = await mailRow(await aliasOf('sari'), 1)
    expect(await (await bulk(sari, { ids: [mine, crypto.randomUUID()], patch: { starred: true, read: true } })).json()).toEqual({ updated: 1 })
    expect(await stateOf(mine)).toMatchObject({ is_starred: 1, is_read: 1 })
  })

  it('adds a label to many emails, and refuses one that does not exist', async () => {
    const { sari } = await world()
    const alias = await aliasOf('sari')
    const emails = [await mailRow(alias, 1), await mailRow(alias, 2)]
    const work = await label(sari, 'Kerja')
    expect(await (await bulk(sari, { ids: emails, patch: { addLabel: work.id } })).json()).toEqual({ updated: 2 })
    expect(subjects(await list(sari, `?label=${work.id}`))).toHaveLength(2)
    expect((await bulk(sari, { ids: emails, patch: { addLabel: crypto.randomUUID() } })).status).toBe(404)
  })

  it('deletes for good only the trashed ones, with their files', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari')
    const gone = await receive('sari', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    const kept = await receive('sari')
    await patch(sari, gone, { trashed: true })
    expect(await (await bulk(sari, { ids: [gone, kept] }, 'DELETE')).json()).toEqual({ deleted: 1 })
    expect(await stateOf(gone)).toBeUndefined()
    expect(await stateOf(kept)).toBeDefined()
    const left = (await env.MAIL.list()).objects.map(object => object.key)
    expect(left).toHaveLength(1)
    expect(left[0]).toContain(kept)
    expect((await bulk(sari, { ids: [] }, 'DELETE')).status).toBe(400)
  })
})

describe('search', () => {
  it('parses the words typed, and refuses a text that is too long', () => {
    expect(parseMailQuery(new URLSearchParams('q=Notulen,+rapat!'))).toMatchObject({ folder: 'all', search: ['Notulen', 'rapat'] })
    expect(parseMailQuery(new URLSearchParams('q=!!!'))).toMatchObject({ search: [] })
    expect(parseMailQuery(new URLSearchParams('q=x&folder=trash'))).toMatchObject({ folder: 'trash' })
    expect(parseMailQuery(new URLSearchParams(`q=${'x'.repeat(101)}`))).toBeNull()
  })

  it('finds mail by subject, sender, and text, by prefix and in any case, outside the trash', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari')
    await receive('sari', { subject: 'Notulen rapat', from: 'Laras Wibowo <laras@studio.example>', text: 'Anggaran kuartal ketiga' })
    await receive('sari', { subject: 'Diskon besar', from: 'Toko <promo@belanja.example>', text: 'Beli sekarang' })
    const trashed = await receive('sari', { subject: 'Notulen lama', text: 'sudah dibuang' })
    await patch(sari, trashed, { trashed: true })
    const found = async (q: string, extra = '') => subjects(await list(sari, `?q=${encodeURIComponent(q)}${extra}`))
    expect(await found('notulen')).toEqual(['Notulen rapat'])
    expect(await found('NOTU')).toEqual(['Notulen rapat'])
    expect(await found('laras')).toEqual(['Notulen rapat'])
    expect(await found('promo')).toEqual(['Diskon besar'])
    expect(await found('anggaran ketiga')).toEqual(['Notulen rapat'])
    expect(await found('anggaran diskon')).toEqual([]) // every word must match
    expect(await found('notulen', '&folder=trash')).toEqual(['Notulen lama'])
    expect(await found('!!!')).toEqual([])
    expect(await found('"); DROP TABLE x; --')).toEqual([])
  })

  it('finds mail of every alias for every user', async () => {
    const { admin, sari, budi } = await world()
    await aliasOf('sari')
    await aliasOf('budi')
    await receive('sari', { subject: 'Rahasia sari' })
    await receive('budi', { subject: 'Rahasia budi' })
    for (const cookie of [admin, sari, budi]) expect((subjects(await list(cookie, '?q=rahasia'))).sort()).toEqual(['Rahasia budi', 'Rahasia sari'])
  })

  it('stays in step when a message is deleted', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari')
    const id = await receive('sari', { subject: 'Sementara' })
    await patch(sari, id, { trashed: true })
    await call(`/api/mailbox/emails/${id}`, { method: 'DELETE', cookie: sari })
    expect(await sql(db => db.exec("SELECT count(*) AS n FROM mailbox_emails_fts WHERE mailbox_emails_fts MATCH 'sementara'").one().n)).toBe(0)
  })
})

describe('trash purge', () => {
  const trashedAt = (id: string, seconds: number) => sql(db => db.exec('UPDATE mailbox_emails SET is_trashed = 1, trashed_at = ? WHERE id = ?', seconds, id))
  const now = () => Math.floor(Date.now() / 1000)
  const DAY = 86_400
  const runAlarm = () => runDurableObjectAlarm(mailbox())

  it('deletes mail trashed longer ago than the retention, with its files, and keeps the rest', async () => {
    const { ids } = await world()
    await aliasOf('sari')
    const old = await receive('sari', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    const recent = await receive('sari')
    const live = await receive('sari')
    await trashedAt(old, now() - 31 * DAY)
    await trashedAt(recent, now() - 29 * DAY)
    expect(await runAlarm()).toBe(true)
    expect(await stateOf(old)).toBeUndefined()
    expect(await stateOf(recent)).toBeDefined()
    expect(await stateOf(live)).toBeDefined()
    expect(await sql(db => db.exec('SELECT 1 FROM mailbox_attachments').toArray().length)).toBe(0)
    expect((await env.MAIL.list()).objects.every(object => !object.key.includes(old))).toBe(true)
    expect((await env.MAIL.list()).objects).toHaveLength(2)
  })

  it('follows the retention setting', async () => {
    const { ids } = await world()
    await aliasOf('sari')
    const email = await mailRow(await aliasOf('dua'), 1)
    await trashedAt(email, now() - 3 * DAY)
    await runAlarm()
    expect(await stateOf(email)).toBeDefined()
    await setting('mailbox.trashRetentionDays', 2)
    await runAlarm()
    expect(await stateOf(email)).toBeUndefined()
  })

  it('works through more than one batch, and books the next run', async () => {
    const { ids } = await world()
    const alias = await aliasOf('sari')
    const total = PURGE_BATCH * 2 + 7
    for (let i = 0; i < total; i++) await trashedAt(await mailRow(alias, i), now() - 40 * DAY)
    const fresh = await mailRow(alias, 9999)
    await trashedAt(fresh, now() - DAY)
    await runAlarm()
    expect(await sql(db => db.exec('SELECT count(*) AS n FROM mailbox_emails').one().n)).toBe(1)
    const next = await runInDurable(state => state.storage.getAlarm())
    expect(next).toBeGreaterThan(Date.now() + DAY * 1000 - 60_000)
  })
})

/** Runs `fn` with the mailbox Durable Object's state. */
const runInDurable = <T>(fn: (state: DurableObjectState) => T | Promise<T>) => runInDurableObject(mailbox(), (_, state) => fn(state))

describe('deleting an account', () => {
  it('keeps the mail, the aliases, the labels, and the files: they belong to the inbox, not to the account', async () => {
    const { admin, sari, ids } = await world()
    const created = await call('/api/mailbox/aliases', { method: 'POST', cookie: admin, body: { local_part: 'kerja' } })
    expect(created.status).toBe(201)
    const email = await receive('kerja', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    const work = await label(sari, 'Kerja')
    await patch(sari, email, { addLabel: work.id })
    expect((await call(`/api/admin/users/${ids.sari}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await userId('owner')).toBe(ids.admin)
    expect(await stateOf(email)).toBeDefined()
    expect(subjects(await list(admin))).toEqual(['Notulen rapat'])
    expect((await list(admin)).items[0]!.labels.map(item => item.name)).toEqual(['Kerja'])
    expect((await (await call('/api/mailbox/aliases', { cookie: admin })).json<{ items: unknown[] }>()).items).toHaveLength(1)
    expect((await env.MAIL.list()).objects).toHaveLength(3)
    // The alias keeps working, and the admin who created it can be deleted too.
    expect(await deliver('kerja@contoh.id')).toEqual([])
  })
})

describe('live updates', () => {
  async function connect(cookie: string) {
    const response = await call('/api/mailbox/live', { cookie, headers: { Upgrade: 'websocket' } })
    expect(response.status).toBe(101)
    const socket = response.webSocket!
    socket.accept()
    const messages: unknown[] = []
    socket.addEventListener('message', event => { if (event.data !== 'pong') messages.push(JSON.parse(String(event.data))) })
    return { socket, messages }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 50))

  it('needs a session and a WebSocket upgrade', async () => {
    const { sari } = await world()
    expect((await call('/api/mailbox/live', { headers: { Upgrade: 'websocket' } })).status).toBe(401)
    expect((await call('/api/mailbox/live', { cookie: sari })).status).toBe(426)
  })

  it('tells everyone signed in about new mail', async () => {
    const { admin, sari, budi } = await world()
    await aliasOf('sari')
    const sockets = { admin: await connect(admin), sari: await connect(sari), budi: await connect(budi) }
    expect(await deliver('sari@contoh.id', eml({ to: 'sari@contoh.id' }))).toEqual([])
    await settle()
    for (const { messages } of Object.values(sockets)) expect(messages).toEqual([{ type: 'mail' }])
    for (const { socket } of Object.values(sockets)) socket.close()
  })

  it('tells everyone when a flag changes, and when an email is opened for the first time, but not for a second opening', async () => {
    const { admin, sari, budi } = await world()
    const email = await mailRow(await aliasOf('sari'), 1)
    const sockets = { admin: await connect(admin), sari: await connect(sari), budi: await connect(budi) }
    await patch(sari, email, { starred: true })
    await settle()
    for (const { messages } of Object.values(sockets)) expect(messages).toEqual([{ type: 'changed' }])
    await call(`/api/mailbox/emails/${email}`, { cookie: sari }) // first opening: read for everyone
    await settle()
    for (const { messages } of Object.values(sockets)) expect(messages).toEqual([{ type: 'changed' }, { type: 'changed' }])
    await call(`/api/mailbox/emails/${email}`, { cookie: budi }) // already read: quiet
    await settle()
    for (const { messages } of Object.values(sockets)) expect(messages).toHaveLength(2)
    for (const { socket } of Object.values(sockets)) socket.close()
  })

  it('answers a ping without a handler', async () => {
    const { sari } = await world()
    const { socket } = await connect(sari)
    const pong = new Promise<string>(resolve => socket.addEventListener('message', event => { if (event.data === 'pong') resolve('pong') }))
    socket.send('ping')
    expect(await pong).toBe('pong')
    socket.close()
  })
})
