import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { PAGE_SIZE, parseMailQuery } from './contract'
import { attachmentHeader } from './http'
import { deliver, emptyBucket, eml, setting, sql, userId } from './fixtures'

// The mail API (docs/mailbox/SPEC.md "API"): what each account reaches, the folders, the body under its CSP, downloads,
// and aliases. Mail comes in through the email handler or, for volume, straight into the table.

afterEach(emptyBucket)

type Row = { id: string; owner: string; alias: string; subject: string; is_read: boolean; is_starred: boolean; is_trashed: boolean; is_archived: boolean }
type Page = { items: Row[]; next: string | null }
type Detail = Row & { body_text: string; has_html: boolean; attachments: { id: string; filename: string }[] }
type Alias = { id: string; address: string; owner: string; label: string; is_enabled: boolean; email_count: number }

/** An admin (`owner`) and two members (`sari`, `budi`) signed in, with the mail domain set. */
async function world() {
  const { cookie: admin } = await bootstrapAdmin()
  const sari = await accountSession(admin, 'sari')
  const budi = await accountSession(admin, 'budi')
  await setting('mailbox.domain', 'contoh.id')
  return { admin, sari, budi, ids: { admin: await userId('owner'), sari: await userId('sari'), budi: await userId('budi') } }
}

const aliasOf = (local: string, owner: number) => sql(db => {
  const id = crypto.randomUUID()
  db.exec("INSERT INTO mailbox_aliases (id, user_id, local_part, domain, created_at) VALUES (?, ?, ?, 'contoh.id', unixepoch())", id, owner, local)
  return id
})
/** A row without a message in R2 (volume tests); `deliver` makes real ones. */
const mailRow = (alias: string, owner: number, receivedAt: number, subject = 'Surat') => sql(db => {
  const id = crypto.randomUUID()
  db.exec("INSERT INTO mailbox_emails (id, alias_id, user_id, from_address, subject, raw_key, received_at) VALUES (?, ?, ?, 'laras@studio.example', ?, ?, ?)", id, alias, owner, subject, `${owner}/${id}/raw.eml`, receivedAt)
  return id
})
/** Delivers a message to an existing alias and returns its email id. */
async function receive(local: string, mail: Parameters<typeof eml>[0] = {}) {
  expect(await deliver(`${local}@contoh.id`, eml({ ...mail, to: `${local}@contoh.id` }))).toEqual([])
  return sql(db => db.exec<{ id: string }>('SELECT e.id FROM mailbox_emails e JOIN mailbox_aliases a ON a.id = e.alias_id WHERE a.local_part = ? ORDER BY e.rowid DESC LIMIT 1', local).one().id)
}
const list = async (cookie: string, query = '') => (await call(`/api/mailbox/emails${query}`, { cookie })).json<Page>()
const subjects = (page: Page) => page.items.map(row => row.subject)
const stateOf = (id: string) => sql(db => db.exec<{ is_read: number; is_starred: number; is_trashed: number; trashed_at: number | null }>('SELECT is_read, is_starred, is_trashed, trashed_at FROM mailbox_emails WHERE id = ?', id).toArray()[0])

describe('parseMailQuery', () => {
  it('defaults to the inbox of the caller and refuses what it does not know', () => {
    expect(parseMailQuery(new URLSearchParams())).toEqual({ folder: 'inbox', alias: null, account: 'me', cursor: null })
    expect(parseMailQuery(new URLSearchParams('account=all&folder=trash'))).toMatchObject({ folder: 'trash', account: 'all' })
    expect(parseMailQuery(new URLSearchParams('account=7'))).toMatchObject({ account: 7 })
    for (const bad of ['folder=spam', 'alias=1', 'account=x', 'account=0', 'cursor=abc']) expect(parseMailQuery(new URLSearchParams(bad))).toBeNull()
  })
})

describe('mail list', () => {
  it('needs a session and refuses a bad filter', async () => {
    const { admin } = await world()
    expect((await call('/api/mailbox/emails')).status).toBe(401)
    expect((await call('/api/mailbox/emails?folder=spam', { cookie: admin })).status).toBe(400)
  })

  it('shows a member only their own mail, newest first, whatever account they ask for', async () => {
    const { sari, budi, ids } = await world()
    const mine = await aliasOf('sari', ids.sari)
    const theirs = await aliasOf('budi', ids.budi)
    await mailRow(mine, ids.sari, 100, 'lama')
    await mailRow(mine, ids.sari, 300, 'baru')
    await mailRow(theirs, ids.budi, 200, 'milik budi')
    expect(subjects(await list(sari))).toEqual(['baru', 'lama'])
    expect(subjects(await list(sari, '?account=all'))).toEqual(['baru', 'lama'])
    expect(subjects(await list(sari, `?account=${ids.budi}`))).toEqual(['baru', 'lama'])
    expect(subjects(await list(sari, `?alias=${theirs}`))).toEqual([])
    expect(subjects(await list(budi))).toEqual(['milik budi'])
  })

  it('lets an admin list their own, every account, or one account, with the owner on each row', async () => {
    const { admin, ids } = await world()
    const own = await aliasOf('kantor', ids.admin)
    const sariAlias = await aliasOf('sari', ids.sari)
    await mailRow(own, ids.admin, 100, 'admin')
    await mailRow(sariAlias, ids.sari, 200, 'sari')
    expect(subjects(await list(admin))).toEqual(['admin'])
    const all = await list(admin, '?account=all')
    expect(all.items.map(row => [row.subject, row.owner])).toEqual([['sari', 'sari'], ['admin', 'owner']])
    expect(subjects(await list(admin, `?account=${ids.sari}`))).toEqual(['sari'])
    expect(subjects(await list(admin, `?account=all&alias=${sariAlias}`))).toEqual(['sari'])
  })

  it('pages with a cursor, newest first, without skipping or repeating a row', async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const total = PAGE_SIZE + 5
    for (let i = 0; i < total; i++) await mailRow(alias, ids.sari, 1000 + (i % 3), `surat ${i}`) // equal times: ties broken by id
    const first = await list(sari)
    expect(first.items).toHaveLength(PAGE_SIZE)
    expect(first.next).not.toBeNull()
    const second = await list(sari, `?cursor=${first.next}`)
    expect(second.items).toHaveLength(5)
    expect(second.next).toBeNull()
    expect(new Set([...first.items, ...second.items].map(row => row.id)).size).toBe(total)
  })

  it('sorts mail into folders', async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('sari', ids.sari)
    const a = await mailRow(alias, ids.sari, 1, 'masuk')
    const b = await mailRow(alias, ids.sari, 2, 'berbintang')
    const c = await mailRow(alias, ids.sari, 3, 'arsip')
    const d = await mailRow(alias, ids.sari, 4, 'sampah')
    for (const [id, patch] of [[b, { starred: true }], [c, { archived: true }], [d, { trashed: true }]] as const) {
      expect((await call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie: sari, body: patch })).status).toBe(200)
    }
    expect(subjects(await list(sari))).toEqual(['berbintang', 'masuk'])
    expect(subjects(await list(sari, '?folder=starred'))).toEqual(['berbintang'])
    expect(subjects(await list(sari, '?folder=archive'))).toEqual(['arsip'])
    expect(subjects(await list(sari, '?folder=trash'))).toEqual(['sampah'])
    expect(a).toBeTruthy()
  })
})

describe('ownership', () => {
  it("answers 404 to a member for another account's email, attachment, and alias, and leaks nothing in counts", async () => {
    const { sari, ids } = await world()
    const alias = await aliasOf('rahasia', ids.budi)
    const email = await receive('rahasia', { attachments: [{ name: 'a.txt', type: 'text/plain', body: 'rahasia' }], html: '<p>x</p>' })
    const attachment = await sql(db => db.exec<{ id: string }>('SELECT id FROM mailbox_attachments WHERE email_id = ?', email).one().id)
    for (const [path, method] of [
      [`/api/mailbox/emails/${email}`, 'GET'], [`/api/mailbox/emails/${email}`, 'PATCH'], [`/api/mailbox/emails/${email}`, 'DELETE'],
      [`/api/mailbox/emails/${email}/body`, 'GET'], [`/api/mailbox/emails/${email}/raw`, 'GET'], [`/api/mailbox/attachments/${attachment}`, 'GET'],
      [`/api/mailbox/aliases/${alias}`, 'PATCH'], [`/api/mailbox/aliases/${alias}`, 'DELETE'],
    ] as const) {
      const response = await call(path, { method, cookie: sari, body: method === 'GET' || method === 'DELETE' ? undefined : { starred: true, label: 'x' } })
      expect([method, path.replace(email, ':email').replace(alias, ':alias'), response.status]).toEqual([method, path.replace(email, ':email').replace(alias, ':alias'), 404])
    }
    expect(await (await call('/api/mailbox/counts', { cookie: sari })).json()).toEqual({ folders: { inbox: 0, starred: 0, archive: 0, trash: 0 }, aliases: {} })
    expect(await stateOf(email)).toMatchObject({ is_starred: 0, is_trashed: 0 })
  })

  it('lets an admin reach every account, but opening mail leaves it unread for its owner', async () => {
    const { admin, sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const email = await receive('sari', { subject: 'Untuk Sari' })

    const seen = await call(`/api/mailbox/emails/${email}`, { cookie: admin })
    expect(seen.status).toBe(200)
    expect(await seen.json<Detail>()).toMatchObject({ subject: 'Untuk Sari', owner: 'sari', is_read: false })
    expect(await stateOf(email)).toMatchObject({ is_read: 0 })
    // An explicit read from the admin does not change the owner's state either; the other flags do.
    const patched = await call(`/api/mailbox/emails/${email}`, { method: 'PATCH', cookie: admin, body: { read: true, starred: true } })
    expect(await patched.json<Row>()).toMatchObject({ is_read: false, is_starred: true })
    expect(subjects(await list(sari, '?folder=starred'))).toEqual(['Untuk Sari'])

    const opened = await call(`/api/mailbox/emails/${email}`, { cookie: sari })
    expect(await opened.json<Detail>()).toMatchObject({ is_read: true })
    expect(await stateOf(email)).toMatchObject({ is_read: 1 })
  })

  it('keeps an admin out of mail for an account that is not in the list they asked for', async () => {
    const { admin, ids } = await world()
    await aliasOf('sari', ids.sari)
    await receive('sari')
    expect((await (await call(`/api/mailbox/counts?account=${ids.sari}`, { cookie: admin })).json<{ folders: { inbox: number } }>()).folders.inbox).toBe(1)
    expect((await (await call('/api/mailbox/counts', { cookie: admin })).json<{ folders: { inbox: number } }>()).folders.inbox).toBe(0)
  })
})

describe('flags, trash and deletion', () => {
  it('stamps trashed_at when trashing, clears it on restore, and deletes for good only from the trash', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', { attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }], html: '<p>halo</p>' })
    const keys = await sql(db => db.exec<{ key: string }>('SELECT raw_key AS key FROM mailbox_emails WHERE id = ? UNION ALL SELECT html_key FROM mailbox_emails WHERE id = ? UNION ALL SELECT r2_key FROM mailbox_attachments WHERE email_id = ?', id, id, id).toArray().map(row => row.key))
    expect(keys).toHaveLength(3)

    const trash = (trashed: boolean) => call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie: sari, body: { trashed } })
    expect((await call(`/api/mailbox/emails/${id}`, { method: 'DELETE', cookie: sari })).status).toBe(409)
    expect((await trash(true)).status).toBe(200)
    const first = (await stateOf(id))!.trashed_at
    expect(first).toBeGreaterThan(0)
    await trash(true)
    expect((await stateOf(id))!.trashed_at).toBe(first)
    await trash(false)
    expect(await stateOf(id)).toMatchObject({ is_trashed: 0, trashed_at: null })

    await trash(true)
    expect((await call(`/api/mailbox/emails/${id}`, { method: 'DELETE', cookie: sari })).status).toBe(200)
    expect(await stateOf(id)).toBeUndefined()
    expect(await sql(db => db.exec('SELECT 1 FROM mailbox_attachments').toArray().length)).toBe(0)
    for (const key of keys) expect(await env.MAIL.head(key)).toBeNull()
    expect((await call(`/api/mailbox/emails/${id}`, { cookie: sari })).status).toBe(404)
  })

  it('refuses a patch with nothing to change or a value that is not a boolean', async () => {
    const { sari, ids } = await world()
    const id = await mailRow(await aliasOf('sari', ids.sari), ids.sari, 1)
    for (const body of [{}, { starred: 'yes' }, { read: 1 }]) {
      expect((await call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie: sari, body })).status).toBe(400)
    }
  })

  it('counts unread mail per folder and per alias', async () => {
    const { sari, ids } = await world()
    const one = await aliasOf('satu', ids.sari)
    const two = await aliasOf('dua', ids.sari)
    const a = await mailRow(one, ids.sari, 1)
    await mailRow(one, ids.sari, 2)
    await mailRow(two, ids.sari, 3)
    const trashed = await mailRow(two, ids.sari, 4)
    await call(`/api/mailbox/emails/${trashed}`, { method: 'PATCH', cookie: sari, body: { trashed: true } })
    await call(`/api/mailbox/emails/${a}`, { method: 'PATCH', cookie: sari, body: { starred: true } })
    expect(await (await call('/api/mailbox/counts', { cookie: sari })).json()).toEqual({
      folders: { inbox: 3, starred: 1, archive: 0, trash: 1 },
      aliases: { [one]: 2, [two]: 1 },
    })
    await call(`/api/mailbox/emails/${a}`, { cookie: sari }) // opening marks it read
    expect((await (await call('/api/mailbox/counts', { cookie: sari })).json<{ folders: { inbox: number } }>()).folders.inbox).toBe(2)
  })
})

describe('body, raw message, and attachments', () => {
  const html = '<p>Halo <img src="cid:logo"> <img src="cid:ikon"> <img src="https://jauh.example/a.png"> <a href="https://situs.example/" rel="opener" target="_self">tautan</a></p>'
  const withImages = { html, attachments: [
    { name: 'logo.png', type: 'image/png', body: 'PNGDATA', cid: 'logo' },
    { name: 'ikon.svg', type: 'image/svg+xml', body: '<svg onload="x()"/>', cid: 'ikon' },
    { name: 'laporan.txt', type: 'text/plain', body: 'isi laporan' },
  ] }

  it('serves the stored HTML under the CSP, inlines cid images but not SVG, and opens links in a new tab', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', withImages)
    const response = await call(`/api/mailbox/emails/${id}/body`, { cookie: sari })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    const csp = response.headers.get('content-security-policy')!
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("img-src 'self' data:")
    expect(csp).not.toContain('https:')
    expect(csp).toMatch(/sandbox allow-popups/)
    expect(csp).not.toContain('allow-scripts')
    const body = await response.text()
    expect(body).toContain(`src="data:image/png;base64,${btoa('PNGDATA')}"`)
    expect(body).toContain('src="cid:ikon"') // SVG stays a reference
    expect(body).not.toContain('data:image/svg')
    expect(body).toContain('target="_blank" rel="noopener noreferrer"')
    expect(body).not.toContain('rel="opener"')
  })

  it('widens img-src only with ?images=1', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', withImages)
    const csp = (await call(`/api/mailbox/emails/${id}/body?images=1`, { cookie: sari })).headers.get('content-security-policy')!
    expect(csp).toContain("img-src 'self' data: https: http:")
    expect(csp).not.toContain('allow-scripts')
    expect((await call(`/api/mailbox/emails/${id}/body?images=0`, { cookie: sari })).headers.get('content-security-policy')).not.toContain('https:')
  })

  it('answers 404 for the body of a text-only message', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', { text: 'hanya teks' })
    expect((await call(`/api/mailbox/emails/${id}/body`, { cookie: sari })).status).toBe(404)
    expect(await (await call(`/api/mailbox/emails/${id}`, { cookie: sari })).json<Detail>()).toMatchObject({ has_html: false, body_text: 'hanya teks' })
  })

  it('downloads the raw message and attachments as files, never inline', async () => {
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', withImages)
    const raw = await call(`/api/mailbox/emails/${id}/raw`, { cookie: sari })
    expect(raw.headers.get('content-disposition')).toBe(`attachment; filename="${id}.eml"; filename*=UTF-8''${id}.eml`)
    expect(raw.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new TextDecoder().decode(await raw.arrayBuffer())).toContain('Subject: Notulen rapat')

    const detail = await (await call(`/api/mailbox/emails/${id}`, { cookie: sari })).json<Detail>()
    const report = detail.attachments.find(file => file.filename === 'laporan.txt')!
    const file = await call(`/api/mailbox/attachments/${report.id}`, { cookie: sari })
    expect(file.status).toBe(200)
    expect(file.headers.get('content-disposition')).toContain('attachment; filename="laporan.txt"')
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')
    expect(file.headers.get('content-security-policy')).toContain('sandbox')
    expect(await file.text()).toBe('isi laporan')
  })

  it('makes a hostile file name safe in the header', async () => {
    expect(attachmentHeader('a"b\\c;d\r\ne.txt')).toBe("attachment; filename=\"a_b_c_d__e.txt\"; filename*=UTF-8''a%22b%5Cc%3Bd%0D%0Ae.txt")
    expect(attachmentHeader('Laporan é.pdf')).toBe("attachment; filename=\"Laporan _.pdf\"; filename*=UTF-8''Laporan%20%C3%A9.pdf")
    const { sari, ids } = await world()
    await aliasOf('sari', ids.sari)
    const id = await receive('sari', { attachments: [{ name: 'a;b.txt', type: 'text/html', body: '<script>x</script>' }] })
    const [file] = (await (await call(`/api/mailbox/emails/${id}`, { cookie: sari })).json<Detail>()).attachments
    const response = await call(`/api/mailbox/attachments/${file!.id}`, { cookie: sari })
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="a_b.txt"; filename*=UTF-8''a%3Bb.txt`)
  })
})

describe('aliases', () => {
  const create = (cookie: string, body: unknown) => call('/api/mailbox/aliases', { method: 'POST', cookie, body })

  it('creates an alias on the mail domain for the caller, lowercased, and refuses a taken or invalid one', async () => {
    const { sari, budi } = await world()
    const made = await create(sari, { local_part: ' Belanja ', label: 'Toko' })
    expect(made.status).toBe(201)
    expect(await made.json<Alias>()).toMatchObject({ address: 'belanja@contoh.id', owner: 'sari', label: 'Toko', is_enabled: true, email_count: 0 })
    expect((await create(budi, { local_part: 'belanja' })).status).toBe(409)
    for (const bad of [{}, { local_part: '-x' }, { local_part: 'a b' }, { local_part: 'ok', label: 'x'.repeat(61) }, { local_part: 'ok', account: 'x' }]) {
      expect((await create(sari, bad)).status).toBe(400)
    }
  })

  it('refuses to create one while the mail domain is empty', async () => {
    const { sari } = await world()
    await setting('mailbox.domain', '')
    expect((await create(sari, { local_part: 'belanja' })).status).toBe(409)
  })

  it('lists a member only their own aliases, with the mail domain, and an admin by account', async () => {
    const { admin, sari, budi, ids } = await world()
    await create(sari, { local_part: 'sari1' })
    await create(budi, { local_part: 'budi1' })
    const mine = async (cookie: string, query = '') => (await (await call(`/api/mailbox/aliases${query}`, { cookie })).json<{ items: Alias[] }>()).items.map(alias => alias.address)
    expect((await (await call('/api/mailbox/aliases', { cookie: sari })).json<{ domain: string }>()).domain).toBe('contoh.id')
    expect(await mine(sari)).toEqual(['sari1@contoh.id'])
    expect(await mine(sari, '?account=all')).toEqual(['sari1@contoh.id'])
    expect(await mine(admin)).toEqual([])
    expect(await mine(admin, '?account=all')).toEqual(['budi1@contoh.id', 'sari1@contoh.id'])
    expect(await mine(admin, `?account=${ids.sari}`)).toEqual(['sari1@contoh.id'])
  })

  it('lets only an admin create for another account', async () => {
    const { admin, sari, ids } = await world()
    expect((await create(sari, { local_part: 'tamu', account: ids.budi })).status).toBe(404)
    expect((await create(sari, { local_part: 'tamu', account: ids.sari })).status).toBe(201)
    const made = await create(admin, { local_part: 'untuk-budi', account: ids.budi })
    expect(await made.json<Alias>()).toMatchObject({ owner: 'budi' })
    expect((await create(admin, { local_part: 'hantu', account: 9999 })).status).toBe(404)
  })

  it('lets an admin disable any alias, and mail to a disabled alias is refused afterwards', async () => {
    const { admin, sari } = await world()
    const alias = await (await create(sari, { local_part: 'belanja' })).json<Alias>()
    expect(await deliver('belanja@contoh.id')).toEqual([])
    const patched = await call(`/api/mailbox/aliases/${alias.id}`, { method: 'PATCH', cookie: admin, body: { enabled: false, note: 'dimatikan' } })
    expect(await patched.json<Alias>()).toMatchObject({ is_enabled: false, email_count: 1 })
    expect(await deliver('belanja@contoh.id')).toEqual(['Address not found'])
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'PATCH', cookie: sari, body: {} })).status).toBe(400)
  })

  it('deletes an alias with its mail and its files', async () => {
    const { sari } = await world()
    const alias = await (await create(sari, { local_part: 'belanja' })).json<Alias>()
    const id = await receive('belanja', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    expect((await env.MAIL.list()).objects).toHaveLength(3)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'DELETE', cookie: sari })).status).toBe(200)
    expect(await stateOf(id)).toBeUndefined()
    expect((await env.MAIL.list()).objects).toHaveLength(0)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'DELETE', cookie: sari })).status).toBe(404)
  })
})
