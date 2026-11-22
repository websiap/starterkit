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

  it('keeps labels per account: another account, an admin included, neither sees nor changes them', async () => {
    const { admin, sari, budi } = await world()
    const mine = await label(sari, 'Pribadi')
    expect(await (await call('/api/mailbox/labels', { cookie: admin })).json()).toEqual([])
    expect(await (await call('/api/mailbox/labels', { cookie: budi })).json()).toEqual([])
    for (const cookie of [admin, budi]) {
      expect((await call(`/api/mailbox/labels/${mine.id}`, { method: 'PATCH', cookie, body: { name: 'x' } })).status).toBe(404)
      expect((await call(`/api/mailbox/labels/${mine.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    }
    expect((await label(admin, 'Pribadi')).name).toBe('Pribadi') // the same name on another account is fine
  })

  it('labels and unlabels an email, shows the label on rows, and filters and counts by it', async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const a = await mailRow(alias, ids.sari, 1, 'satu')
    const b = await mailRow(alias, ids.sari, 2, 'dua')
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

  it("refuses another account's label, changing nothing", async () => {
    const { admin, sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const email = await mailRow(alias, ids.sari, 1)
    const theirs = await label(sari, 'Pribadi')
    const response = await patch(admin, email, { addLabel: theirs.id, starred: true })
    expect(response.status).toBe(404)
    expect(await stateOf(email)).toMatchObject({ is_starred: 0 })
    expect(await sql(db => db.exec('SELECT 1 FROM mailbox_email_labels').toArray().length)).toBe(0)
    // And a list filtered by it matches nothing for the admin.
    await patch(sari, email, { addLabel: theirs.id })
    expect(subjects(await list(admin, `?account=all&label=${theirs.id}`))).toEqual([])
  })

  it("lets an admin label another account's email with their own label, which the owner does not see", async () => {
    const { admin, sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const email = await mailRow(alias, ids.sari, 1, 'untuk sari')
    const review = await label(admin, 'Tinjau')
    const response = await patch(admin, email, { addLabel: review.id })
    expect(response.status).toBe(200)
    expect((await response.json<Row>()).labels.map(item => item.name)).toEqual(['Tinjau'])
    expect((await list(sari)).items[0]!.labels).toEqual([])
    expect((await list(admin, `?account=all&label=${review.id}`)).items.map(row => row.subject)).toEqual(['untuk sari'])
    expect((await list(sari, `?label=${review.id}`)).items).toEqual([])
  })

  it('removes a label from its emails when it is deleted, and keeps the emails', async () => {
    const { sari, ids } = await world()
    const email = await mailRow(await aliasOf('sari', ids.sari), ids.sari, 1)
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
    const alias = await aliasOf('sari', ids.sari)
    const emails: string[] = []
    for (let i = 0; i < 150; i++) emails.push(await mailRow(alias, ids.sari, i))
    const response = await bulk(sari, { ids: emails, patch: { read: true, archived: true } })
    expect(await response.json()).toEqual({ updated: 150 })
    expect(await sql(db => db.exec('SELECT count(*) AS n FROM mailbox_emails WHERE is_read = 1 AND is_archived = 1').one().n)).toBe(150)
    expect((await bulk(sari, { ids: [], patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: Array.from({ length: MAX_BULK + 1 }, () => crypto.randomUUID()), patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: ['x'], patch: { read: true } })).status).toBe(400)
    expect((await bulk(sari, { ids: emails.slice(0, 1) })).status).toBe(400)
    expect((await bulk(sari, { ids: emails.slice(0, 1), patch: {} })).status).toBe(400)
  })

  it("skips another account's emails for a member, and reaches them all for an admin", async () => {
    const { admin, sari, ids } = await world()
    const mine = await mailRow(await aliasOf('sari', ids.sari), ids.sari, 1)
    const theirs = await mailRow(await aliasOf('budi', ids.budi), ids.budi, 2)
    expect(await (await bulk(sari, { ids: [mine, theirs], patch: { starred: true } })).json()).toEqual({ updated: 1 })
    expect(await stateOf(theirs)).toMatchObject({ is_starred: 0 })
    expect(await (await bulk(admin, { ids: [mine, theirs], patch: { starred: true, read: true } })).json()).toEqual({ updated: 2 })
    // Read stays the owner's: the admin's read changed neither.
    expect(await stateOf(theirs)).toMatchObject({ is_starred: 1, is_read: 0 })
  })

  it('adds a label to many emails, and refuses a label that is not the caller\'s', async () => {
    const { admin, sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const emails = [await mailRow(alias, ids.sari, 1), await mailRow(alias, ids.sari, 2)]
    const work = await label(sari, 'Kerja')
    expect(await (await bulk(sari, { ids: emails, patch: { addLabel: work.id } })).json()).toEqual({ updated: 2 })
    expect(subjects(await list(sari, `?label=${work.id}`))).toHaveLength(2)
    expect((await bulk(admin, { ids: emails, patch: { addLabel: work.id } })).status).toBe(404)
  })

  it('deletes for good only the trashed ones, with their files', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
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
    await aliasOf('sari', ids.sari)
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

  it('never crosses accounts: a member finds only their own mail, an admin only the accounts asked for', async () => {
    const { admin, sari, budi, ids } = await world()
    await aliasOf('sari', ids.sari)
    await aliasOf('budi', ids.budi)
    await receive('sari', { subject: 'Rahasia sari' })
    await receive('budi', { subject: 'Rahasia budi' })
    expect(subjects(await list(budi, '?q=rahasia'))).toEqual(['Rahasia budi'])
    expect(subjects(await list(budi, '?q=rahasia&account=all'))).toEqual(['Rahasia budi'])
    expect(subjects(await list(sari, `?q=rahasia&account=${ids.budi}`))).toEqual(['Rahasia sari'])
    expect(subjects(await list(admin, '?q=rahasia'))).toEqual([])
    expect((subjects(await list(admin, '?q=rahasia&account=all'))).sort()).toEqual(['Rahasia budi', 'Rahasia sari'])
    expect(subjects(await list(admin, `?q=rahasia&account=${ids.sari}`))).toEqual(['Rahasia sari'])
  })

  it('stays in step when a message is deleted', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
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
    await aliasOf('sari', ids.sari)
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
    await aliasOf('sari', ids.sari)
    const email = await mailRow(await aliasOf('dua', ids.sari), ids.sari, 1)
    await trashedAt(email, now() - 3 * DAY)
    await runAlarm()
    expect(await stateOf(email)).toBeDefined()
    await setting('mailbox.trashRetentionDays', 2)
    await runAlarm()
    expect(await stateOf(email)).toBeUndefined()
  })

  it('works through more than one batch, and books the next run', async () => {
    const { ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const total = PURGE_BATCH * 2 + 7
    for (let i = 0; i < total; i++) await trashedAt(await mailRow(alias, ids.sari, i), now() - 40 * DAY)
    const fresh = await mailRow(alias, ids.sari, 9999)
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
  it('removes its files from the bucket and leaves the others', async () => {
    const { admin, ids } = await world()
    await aliasOf('sari', ids.sari)
    await aliasOf('budi', ids.budi)
    await receive('sari', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    await receive('budi')
    expect((await env.MAIL.list({ prefix: `${ids.sari}/` })).objects).toHaveLength(3)
    const response = await call(`/api/admin/users/${ids.sari}`, { method: 'DELETE', cookie: admin })
    expect(response.status).toBe(200)
    expect((await env.MAIL.list({ prefix: `${ids.sari}/` })).objects).toHaveLength(0)
    expect((await env.MAIL.list({ prefix: `${ids.budi}/` })).objects).toHaveLength(1)
    expect(await sql(db => db.exec('SELECT 1 FROM mailbox_aliases WHERE user_id = ?', ids.sari).toArray().length)).toBe(0)
    expect(await userId('budi')).toBe(ids.budi)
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

  it("tells the owner and the admins about new mail, and nobody else", async () => {
    const { admin, sari, budi, ids } = await world()
    await aliasOf('sari', ids.sari)
    const sockets = { admin: await connect(admin), sari: await connect(sari), budi: await connect(budi) }
    expect(await deliver('sari@contoh.id', eml({ to: 'sari@contoh.id' }))).toEqual([])
    await settle()
    expect(sockets.sari.messages).toEqual([{ type: 'mail' }])
    expect(sockets.admin.messages).toEqual([{ type: 'mail' }])
    expect(sockets.budi.messages).toEqual([])
    for (const { socket } of Object.values(sockets)) socket.close()
  })

  it("tells the owner and the admins when a flag or an alias changes, but not about an email being opened", async () => {
    const { admin, sari, budi, ids } = await world()
    const email = await mailRow(await aliasOf('sari', ids.sari), ids.sari, 1)
    const sockets = { admin: await connect(admin), sari: await connect(sari), budi: await connect(budi) }
    await call(`/api/mailbox/emails/${email}`, { cookie: sari }) // opening: quiet
    await settle()
    expect(sockets.sari.messages).toEqual([])
    await patch(sari, email, { starred: true })
    await settle()
    expect(sockets.sari.messages).toEqual([{ type: 'changed' }])
    expect(sockets.admin.messages).toEqual([{ type: 'changed' }])
    expect(sockets.budi.messages).toEqual([])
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
