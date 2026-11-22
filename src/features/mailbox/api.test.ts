import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { PAGE_SIZE, parseMailQuery } from './contract'
import { attachmentHeader } from './http'
import { aliasOf, deliver, emptyBucket, list, mailRow, receive, setting, sql, stateOf, subjects, world, type Alias, type Detail } from './fixtures'

// The mail API (docs/mailbox/SPEC.md "API"). The inbox is shared: every signed-in user reads and organises all of it;
// only the aliases are admin-only. Mail comes in through the email handler or, for volume, straight into the table.

afterEach(emptyBucket)

describe('parseMailQuery', () => {
  it('defaults to the inbox and refuses what it does not know', () => {
    expect(parseMailQuery(new URLSearchParams())).toEqual({ folder: 'inbox', alias: null, label: null, search: null, cursor: null })
    expect(parseMailQuery(new URLSearchParams('folder=trash'))).toMatchObject({ folder: 'trash' })
    for (const bad of ['folder=spam', 'alias=1', 'label=1', 'cursor=abc']) expect(parseMailQuery(new URLSearchParams(bad))).toBeNull()
  })
})

describe('mail list', () => {
  it('needs a session and refuses a bad filter', async () => {
    const { admin } = await world()
    expect((await call('/api/mailbox/emails')).status).toBe(401)
    expect((await call('/api/mailbox/emails?folder=spam', { cookie: admin })).status).toBe(400)
  })

  it('shows every user the same mail, newest first', async () => {
    const { admin, sari, budi } = await world()
    const one = await aliasOf('kerja')
    const two = await aliasOf('belanja')
    await mailRow(one, 100, 'lama')
    await mailRow(two, 300, 'baru')
    await mailRow(one, 200, 'tengah')
    for (const cookie of [admin, sari, budi]) expect(subjects(await list(cookie))).toEqual(['baru', 'tengah', 'lama'])
    expect(subjects(await list(sari, `?alias=${one}`))).toEqual(['tengah', 'lama'])
    expect((await list(sari)).items[0]).toMatchObject({ alias: 'belanja@contoh.id' })
  })

  it('pages with a cursor, newest first, without skipping or repeating a row', async () => {
    const { sari } = await world()
    const alias = await aliasOf('sari')
    const total = PAGE_SIZE + 5
    for (let i = 0; i < total; i++) await mailRow(alias, 1000 + (i % 3), `email ${i}`) // equal times: ties broken by id
    const first = await list(sari)
    expect(first.items).toHaveLength(PAGE_SIZE)
    expect(first.next).not.toBeNull()
    const second = await list(sari, `?cursor=${first.next}`)
    expect(second.items).toHaveLength(5)
    expect(second.next).toBeNull()
    expect(new Set([...first.items, ...second.items].map(row => row.id)).size).toBe(total)
  })

  it('sorts mail into folders', async () => {
    const { sari } = await world()
    const alias = await aliasOf('sari')
    await mailRow(alias, 1, 'masuk')
    const b = await mailRow(alias, 2, 'berbintang')
    const c = await mailRow(alias, 3, 'arsip')
    const d = await mailRow(alias, 4, 'sampah')
    for (const [id, patch] of [[b, { starred: true }], [c, { archived: true }], [d, { trashed: true }]] as const) {
      expect((await call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie: sari, body: patch })).status).toBe(200)
    }
    expect(subjects(await list(sari))).toEqual(['berbintang', 'masuk'])
    expect(subjects(await list(sari, '?folder=starred'))).toEqual(['berbintang'])
    expect(subjects(await list(sari, '?folder=archive'))).toEqual(['arsip'])
    expect(subjects(await list(sari, '?folder=trash'))).toEqual(['sampah'])
    expect(subjects(await list(sari, '?folder=all'))).toEqual(['arsip', 'berbintang', 'masuk'])
  })
})

describe('the shared inbox', () => {
  it('lets any user open, change, and delete any email, and what one does the others see', async () => {
    const { admin, sari, budi } = await world()
    await aliasOf('kerja')
    const email = await receive('kerja', { subject: 'Untuk semua', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }], html: '<p>x</p>' })
    for (const cookie of [admin, sari, budi]) {
      expect((await call(`/api/mailbox/emails/${email}/raw`, { cookie })).status).toBe(200)
      expect((await call(`/api/mailbox/emails/${email}/body`, { cookie })).status).toBe(200)
    }
    const attachment = (await (await call(`/api/mailbox/emails/${email}`, { cookie: budi })).json<Detail>()).attachments[0]!
    expect((await call(`/api/mailbox/attachments/${attachment.id}`, { cookie: sari })).status).toBe(200)

    expect((await call(`/api/mailbox/emails/${email}`, { method: 'PATCH', cookie: sari, body: { starred: true } })).status).toBe(200)
    expect(subjects(await list(budi, '?folder=starred'))).toEqual(['Untuk semua'])
    expect(subjects(await list(admin, '?folder=starred'))).toEqual(['Untuk semua'])
    await call(`/api/mailbox/emails/${email}`, { method: 'PATCH', cookie: budi, body: { trashed: true } })
    expect(subjects(await list(admin))).toEqual([])
    expect((await call(`/api/mailbox/emails/${email}`, { method: 'DELETE', cookie: sari })).status).toBe(200)
    expect(await stateOf(email)).toBeUndefined()
  })

  it('marks an email read for everyone when anyone opens it', async () => {
    const { admin, sari } = await world()
    await aliasOf('kerja')
    const email = await receive('kerja')
    expect((await list(admin)).items[0]).toMatchObject({ is_read: false })
    const first = await (await call(`/api/mailbox/emails/${email}`, { cookie: sari })).json<Detail & { marked_read: boolean }>()
    expect(first).toMatchObject({ is_read: true, marked_read: true })
    expect((await list(admin)).items[0]).toMatchObject({ is_read: true })
    // A second opening changes nothing, which is what keeps the live updates from looping.
    expect((await (await call(`/api/mailbox/emails/${email}`, { cookie: admin })).json<{ marked_read: boolean }>()).marked_read).toBe(false)
    await call(`/api/mailbox/emails/${email}`, { method: 'PATCH', cookie: admin, body: { read: false } })
    expect((await list(sari)).items[0]).toMatchObject({ is_read: false })
  })

  it('answers 404 for an email, attachment, or alias that does not exist', async () => {
    const { sari, admin } = await world()
    const missing = crypto.randomUUID()
    for (const [path, method] of [
      [`/api/mailbox/emails/${missing}`, 'GET'], [`/api/mailbox/emails/${missing}`, 'PATCH'], [`/api/mailbox/emails/${missing}`, 'DELETE'],
      [`/api/mailbox/emails/${missing}/body`, 'GET'], [`/api/mailbox/emails/${missing}/raw`, 'GET'], [`/api/mailbox/attachments/${missing}`, 'GET'],
    ] as const) {
      expect([method, path.replace(missing, ':id'), (await call(path, { method, cookie: sari, body: method === 'PATCH' ? { starred: true } : undefined })).status]).toEqual([method, path.replace(missing, ':id'), 404])
    }
    expect((await call(`/api/mailbox/aliases/${missing}`, { method: 'PATCH', cookie: admin, body: { enabled: false } })).status).toBe(404)
    expect((await call(`/api/mailbox/aliases/${missing}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })
})

describe('flags, trash and deletion', () => {
  it('stamps trashed_at when trashing, clears it on restore, and deletes for good only from the trash', async () => {
    const { sari } = await world()
    await aliasOf('sari')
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
    const { sari } = await world()
    const id = await mailRow(await aliasOf('sari'), 1)
    for (const body of [{}, { starred: 'yes' }, { read: 1 }]) {
      expect((await call(`/api/mailbox/emails/${id}`, { method: 'PATCH', cookie: sari, body })).status).toBe(400)
    }
  })

  it('counts unread mail per folder and per alias, for everyone alike', async () => {
    const { sari, admin } = await world()
    const one = await aliasOf('satu')
    const two = await aliasOf('dua')
    const a = await mailRow(one, 1)
    await mailRow(one, 2)
    await mailRow(two, 3)
    const trashed = await mailRow(two, 4)
    await call(`/api/mailbox/emails/${trashed}`, { method: 'PATCH', cookie: sari, body: { trashed: true } })
    await call(`/api/mailbox/emails/${a}`, { method: 'PATCH', cookie: sari, body: { starred: true } })
    const expected = { folders: { inbox: 3, starred: 1, archive: 0, trash: 1 }, aliases: { [one]: 2, [two]: 1 }, labels: {} }
    expect(await (await call('/api/mailbox/counts', { cookie: sari })).json()).toEqual(expected)
    expect(await (await call('/api/mailbox/counts', { cookie: admin })).json()).toEqual(expected)
    await call(`/api/mailbox/emails/${a}`, { cookie: sari }) // opening marks it read
    expect((await (await call('/api/mailbox/counts', { cookie: admin })).json<{ folders: { inbox: number } }>()).folders.inbox).toBe(2)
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
    const { sari } = await world()
    await aliasOf('sari')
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
    const { sari } = await world()
    await aliasOf('sari')
    const id = await receive('sari', withImages)
    const csp = (await call(`/api/mailbox/emails/${id}/body?images=1`, { cookie: sari })).headers.get('content-security-policy')!
    expect(csp).toContain("img-src 'self' data: https: http:")
    expect(csp).not.toContain('allow-scripts')
    expect((await call(`/api/mailbox/emails/${id}/body?images=0`, { cookie: sari })).headers.get('content-security-policy')).not.toContain('https:')
  })

  it('answers 404 for the body of a text-only message', async () => {
    const { sari } = await world()
    await aliasOf('sari')
    const id = await receive('sari', { text: 'hanya teks' })
    expect((await call(`/api/mailbox/emails/${id}/body`, { cookie: sari })).status).toBe(404)
    expect(await (await call(`/api/mailbox/emails/${id}`, { cookie: sari })).json<Detail>()).toMatchObject({ has_html: false, body_text: 'hanya teks' })
  })

  it('downloads the raw message and attachments as files, never inline', async () => {
    const { sari } = await world()
    await aliasOf('sari')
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
    const { sari } = await world()
    await aliasOf('sari')
    const id = await receive('sari', { attachments: [{ name: 'a;b.txt', type: 'text/html', body: '<script>x</script>' }] })
    const [file] = (await (await call(`/api/mailbox/emails/${id}`, { cookie: sari })).json<Detail>()).attachments
    const response = await call(`/api/mailbox/attachments/${file!.id}`, { cookie: sari })
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="a_b.txt"; filename*=UTF-8''a%3Bb.txt`)
  })
})

describe('aliases', () => {
  const create = (cookie: string, body: unknown) => call('/api/mailbox/aliases', { method: 'POST', cookie, body })

  it('lets an admin create an alias on the mail domain, lowercased, and refuses a taken or invalid one', async () => {
    const { admin } = await world()
    const made = await create(admin, { local_part: ' Belanja ', label: 'Toko' })
    expect(made.status).toBe(201)
    expect(await made.json<Alias>()).toMatchObject({ address: 'belanja@contoh.id', label: 'Toko', is_enabled: true, is_auto: false, email_count: 0 })
    expect((await create(admin, { local_part: 'belanja' })).status).toBe(409)
    for (const bad of [{}, { local_part: '-x' }, { local_part: 'a b' }, { local_part: 'ok', label: 'x'.repeat(61) }]) {
      expect((await create(admin, bad)).status).toBe(400)
    }
  })

  it('refuses to create one while the mail domain is empty', async () => {
    const { admin } = await world()
    await setting('mailbox.domain', '')
    expect((await create(admin, { local_part: 'belanja' })).status).toBe(409)
  })

  it('lets everyone read the aliases and the mail domain, but only an admin change them', async () => {
    const { admin, sari } = await world()
    const alias = await (await create(admin, { local_part: 'kerja' })).json<Alias>()
    const read = await call('/api/mailbox/aliases', { cookie: sari })
    expect(await read.json()).toMatchObject({ domain: 'contoh.id', items: [{ address: 'kerja@contoh.id' }] })
    expect((await create(sari, { local_part: 'milik-sari' })).status).toBe(403)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'PATCH', cookie: sari, body: { enabled: false } })).status).toBe(403)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'DELETE', cookie: sari })).status).toBe(403)
    expect((await call('/api/mailbox/aliases')).status).toBe(401)
    expect((await (await call('/api/mailbox/aliases', { cookie: admin })).json<{ items: Alias[] }>()).items).toHaveLength(1)
  })

  it('lets an admin disable an alias, and mail to a disabled alias is refused afterwards', async () => {
    const { admin } = await world()
    const alias = await (await create(admin, { local_part: 'belanja' })).json<Alias>()
    expect(await deliver('belanja@contoh.id')).toEqual([])
    const patched = await call(`/api/mailbox/aliases/${alias.id}`, { method: 'PATCH', cookie: admin, body: { enabled: false, note: 'dimatikan' } })
    expect(await patched.json<Alias>()).toMatchObject({ is_enabled: false, email_count: 1 })
    expect(await deliver('belanja@contoh.id')).toEqual(['Address not found'])
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'PATCH', cookie: admin, body: {} })).status).toBe(400)
  })

  it('deletes an alias with its mail and its files', async () => {
    const { admin } = await world()
    const alias = await (await create(admin, { local_part: 'belanja' })).json<Alias>()
    const id = await receive('belanja', { html: '<p>x</p>', attachments: [{ name: 'a.txt', type: 'text/plain', body: 'isi' }] })
    expect((await env.MAIL.list()).objects).toHaveLength(3)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await stateOf(id)).toBeUndefined()
    expect((await env.MAIL.list()).objects).toHaveLength(0)
    expect((await call(`/api/mailbox/aliases/${alias.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })
})

describe('setup status (the Email Routing guide)', () => {
  it('is for admins only', async () => {
    const { admin, sari } = await world()
    expect((await call('/api/admin/mailbox-setup')).status).toBe(401)
    expect((await call('/api/admin/mailbox-setup', { cookie: sari })).status).toBe(403)
    expect((await call('/api/admin/mailbox-setup', { cookie: admin })).status).toBe(200)
  })

  it('tells how far the setup is: the domain, the catch-all, and the first message that arrived', async () => {
    const { admin } = await world()
    const status = async () => (await call('/api/admin/mailbox-setup', { cookie: admin })).json()
    await setting('mailbox.domain', '')
    expect(await status()).toEqual({ domain: '', catchAll: true, aliases: 0, emails: 0, lastReceivedAt: null })
    await setting('mailbox.domain', 'contoh.id')
    await setting('mailbox.catchAll', false)
    await aliasOf('kerja')
    await receive('kerja')
    expect(await status()).toMatchObject({ domain: 'contoh.id', catchAll: false, aliases: 1, emails: 1 })
    expect(((await status()) as { lastReceivedAt: number }).lastReceivedAt).toBeGreaterThan(Date.now() / 1000 - 60)
  })
})
