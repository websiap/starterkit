// Tulisan (SPEC section 15), the dashboard's side, against fake sites: TC-60, TC-61, TC-64, TC-66, TC-68 to TC-70, and the
// dashboard's half of TC-04 and TC-63. The stored document and its blocks are in richtext.test.ts; what WordPress makes of a
// sent article is tried on a real one in wordpress/jagawp-connector/tests/articles.ts.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import { SITE_MESSAGES, type ActivityEntry } from '@/features/sites/contract'
import { addSite, connect, drain, fakeSite, main, member, raw, retry } from '@/features/sites/test-helpers'
import { ARTICLE_LIMITS, ARTICLE_MESSAGES, type Article, type ArticleInput, type ArticleList, type SendAs, type SendOptions, type SendTarget } from './article'

afterEach(() => { vi.restoreAllMocks() })

type Fake = ReturnType<typeof fakeSite>
/** `count` connected sites (s0.example.com, ...) whose connector takes articles and answers a send with post 100 + index. */
async function ready(count = 1, connector = '0.6.0') {
  const { cookie } = await bootstrapAdmin()
  const sites: (Fake & { site: number })[] = []
  for (let i = 0; i < count; i++) {
    const host = `s${i}.example.com`, fake = fakeSite(host), ticket = await addSite(cookie, `Situs ${String(i).padStart(2, '0')}`)
    await connect(fake, ticket, host)
    fake.state = { ...fake.state, connector }
    await retry(cookie, ticket.site.id)
    fake.commands.length = 0
    fake.handle.article_create = ({ status }) => Response.json({ ok: true, post: { id: 100 + i, status, link: status === 'publish' ? `https://${host}/tulisan/` : null } })
    sites.push(Object.assign(fake, { site: ticket.site.id }))
  }
  return { cookie, sites }
}

const DRAFT: ArticleInput = {
  title: 'Lima cara merawat kain', excerpt: 'Ringkas', tags: ['kain'], alt: 'Kain batik',
  doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cuci dengan air dingin.' }] }] },
}
const paragraph = (text: string): ArticleInput['doc'] => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const api = (cookie: string, method = 'GET', path = '', body?: unknown) => call(`/api/articles${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })
const get = async (cookie: string, id: number) => (await api(cookie, 'GET', `/${id}`)).json<Article>()
const save = (cookie: string, id: number, version: number, over: Record<string, unknown> = {}) => api(cookie, 'PUT', `/${id}`, { version, ...DRAFT, ...over })
/** A saved draft, ready to send. */
async function write(cookie: string, over: Partial<ArticleInput> = {}) {
  const { id } = await (await api(cookie, 'POST', '', {})).json<{ id: number }>()
  const response = await save(cookie, id, (await get(cookie, id)).version, over)
  expect(response.status).toBe(200)
  return id
}
const choice = (site: number, as: SendAs = 'publish') => ({ site, author: { id: 7, name: 'Sekar' }, categories: [{ id: 3, name: 'Kabar' }], as })
const send = (cookie: string, id: number, sites: ReturnType<typeof choice>[], at: string | null = null) => api(cookie, 'POST', `/${id}/send`, { sites, at })
const failed = (code: string, message = '') => Response.json({ ok: false, error: 'failed', code, message }, { status: 422 })
const refused = async (response: Response) => [response.status, (await response.json<{ error?: string }>()).error]
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
const jpeg = (size = 2000, first = 0xFF) => { const data = new Uint8Array(size); data.set([first, 0xD8, 0xFF, 0xE0]); return data }
function putImage(cookie: string, id: number, data: Uint8Array<ArrayBuffer>) {
  const body = new FormData()
  body.set('file', new File([data], 'gambar.jpg', { type: 'image/jpeg' }))
  // `call` sends JSON.
  return exports.default.fetch(new Request(`${ORIGIN}/api/articles/${id}/upload`, { method: 'PUT', headers: { Origin: ORIGIN, Cookie: cookie }, body }))
}
const sends = (site: Fake) => site.commands.filter(command => command.action === 'article_create')
const statuses = async (cookie: string, id: number) => (await get(cookie, id)).publications.map(p => p.status)
const LONG = { timeout: 30_000 }

describe('Tulisan: the draft', () => {
  it('refuses a save from an old version, and keeps what is stored (TC-60)', LONG, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await write(cookie), { version } = await get(cookie, id)
    const responses = [await save(cookie, id, version, { title: 'Tab satu' }), await save(cookie, id, version, { title: 'Tab dua' })]
    expect(responses.map(response => response.status)).toEqual([200, 409])
    expect(await responses[1].json()).toEqual({ error: ARTICLE_MESSAGES.stale })
    expect((await get(cookie, id)).title).toBe('Tab satu')
  })

  it('gives each limit its message (TC-60)', LONG, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await write(cookie), { version } = await get(cookie, id)
    const cases: [Record<string, unknown>, string][] = [
      [{ title: 'a'.repeat(301) }, ARTICLE_MESSAGES.longTitle], [{ excerpt: 'a'.repeat(501) }, ARTICLE_MESSAGES.longExcerpt], [{ alt: 'a'.repeat(301) }, ARTICLE_MESSAGES.longAlt],
      [{ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, ARTICLE_MESSAGES.tooManyTags], [{ tags: ['a'.repeat(201)] }, ARTICLE_MESSAGES.longTag],
      [{ doc: paragraph('a'.repeat(40_000)) }, ARTICLE_MESSAGES.tooLong], [{ doc: { type: 'doc', content: [{ type: 'iframe' }] } }, ARTICLE_MESSAGES.badInput], [{ tags: 'a' }, ARTICLE_MESSAGES.badInput],
    ]
    for (const [over, message] of cases) expect(await refused(await save(cookie, id, version, over))).toEqual([400, message])
    const most = { title: '🙂'.repeat(300), excerpt: 'a'.repeat(500), alt: 'a'.repeat(300), tags: Array.from({ length: 20 }, (_, i) => `t${i}`) }
    expect((await save(cookie, id, version, most)).status).toBe(200)
    expect(await get(cookie, id)).toMatchObject(most)
  })

  it('answers 404 to a member, everywhere', LONG, async () => {
    const { cookie, sites: [{ site }] } = await ready()
    const id = await write(cookie), other = await member(cookie)
    await putImage(cookie, id, jpeg())
    const responses = await Promise.all([
      api(other), api(other, 'POST', '', {}), api(other, 'GET', `/${id}`), save(other, id, 1), api(other, 'DELETE', `/${id}`), api(other, 'POST', `/${id}/duplicate`, {}),
      api(other, 'GET', `/${id}/image`), putImage(other, id, jpeg()), api(other, 'DELETE', `/${id}/image`), api(other, 'GET', `/${id}/sites`),
      api(other, 'GET', `/${id}/sites/${site}`), api(other, 'POST', `/${id}/sites/${site}/check`, {}), send(other, id, [choice(site)]),
    ])
    expect(responses.map(response => response.status)).toEqual(Array(13).fill(404))
    expect((await (await api(cookie)).json<ArticleList>()).articles).toHaveLength(1)
  })
})

describe('Tulisan: the image', () => {
  it('is kept without S3 settings, and refuses another type or size (TC-61)', LONG, async () => {
    const { cookie } = await bootstrapAdmin()
    const id = await write(cookie), data = jpeg(ARTICLE_LIMITS.image)
    for (const wrong of [jpeg(2000, 0x89), jpeg(ARTICLE_LIMITS.image + 1), new Uint8Array()]) expect(await refused(await putImage(cookie, id, wrong))).toEqual([400, ARTICLE_MESSAGES.badImage])
    expect((await putImage(cookie, id, data)).status).toBe(200)
    const stored = await api(cookie, 'GET', `/${id}/image`)
    expect(stored.headers.get('content-type')).toBe('image/jpeg')
    expect(new Uint8Array(await stored.arrayBuffer())).toEqual(data)
    expect((await (await api(cookie)).json<ArticleList>()).image_bytes).toBe(data.length)

    // A copy has its own; removing the first's leaves it.
    const copy = await (await api(cookie, 'POST', `/${id}/duplicate`, {})).json<{ id: number }>()
    await api(cookie, 'DELETE', `/${id}/image`)
    expect([(await api(cookie, 'GET', `/${id}/image`)).status, (await api(cookie, 'GET', `/${copy.id}/image`)).status]).toEqual([404, 200])
    expect([(await get(cookie, id)).image, (await get(cookie, copy.id)).image?.missing]).toEqual([null, false])

    await raw('UPDATE pst_articles SET image_bytes = ? WHERE id = ?', ARTICLE_LIMITS.images - 1000, copy.id)
    expect(await refused(await putImage(cookie, id, jpeg()))).toEqual([409, ARTICLE_MESSAGES.imagesFull])
  })

  it('reaches a site with the token of its one running send, and leaves no trace of the token (TC-61, TC-04)', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await write(cookie), data = jpeg()
    await putImage(cookie, id, data)
    type Sent = { id: number; token: string; bytes: number; sha256: string; alt: string }
    const fetchImage = (publication: number, token?: string) => call(`/api/article-image/${publication}`, { headers: token ? { 'X-Jagawp-Token': token } : {} })
    let sent: Sent | null = null
    fake.handle.article_create = args => {
      sent = args.image as Sent
      return Response.json({ ok: true, post: { id: 9, status: 'publish', link: 'https://s0.example.com/x/' } })
    }
    expect((await send(cookie, id, [choice(fake.site)])).status).toBe(202)
    await drain()
    const image = sent! as Sent
    expect(image).toMatchObject({ bytes: data.length, alt: 'Kain batik' })
    expect(image.token).toMatch(/^[a-f0-9]{64}$/)
    // Once settled the token is worth nothing.
    expect((await fetchImage(image.id, image.token)).status).toBe(404)

    // The same token on a send that runs: only with it, only for that send, only for 15 minutes.
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(image.token))), b => b.toString(16).padStart(2, '0')).join('')
    const run = (expires: number) => raw("UPDATE pst_publications SET status = 'running', token_hash = ?, token_expires_at = ? WHERE id = ?", hash, new Date(Date.now() + expires).toISOString(), image.id)
    await run(60_000)
    const good = await fetchImage(image.id, image.token)
    expect([good.status, new Uint8Array(await good.arrayBuffer())]).toEqual([200, data])
    expect((await Promise.all([fetchImage(image.id), fetchImage(image.id, 'a'.repeat(64)), fetchImage(image.id + 1, image.token)])).map(r => r.status)).toEqual([404, 404, 404])
    await run(-1)
    expect((await fetchImage(image.id, image.token)).status).toBe(404)

    const seen = [await (await api(cookie, 'GET', `/${id}`)).text(), await (await call('/api/activity', { cookie })).text(), JSON.stringify(await raw('SELECT * FROM sit_jobs')), JSON.stringify(await raw('SELECT * FROM sit_activity'))].join()
    expect(seen).not.toContain(image.token)
    expect(seen).not.toContain(hash)
  })

  it('that did not come back with a restored backup stops a send, until it is chosen again or removed', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await write(cookie)
    await putImage(cookie, id, jpeg())
    await raw('DELETE FROM pst_images')
    expect((await get(cookie, id)).image?.missing).toBe(true)
    expect(await refused(await send(cookie, id, [choice(fake.site)]))).toEqual([409, ARTICLE_MESSAGES.noImage])
    await api(cookie, 'DELETE', `/${id}/image`)
    expect((await send(cookie, id, [choice(fake.site)])).status).toBe(202)
  })
})

describe('Tulisan: sending', () => {
  it('sends each site its own choices, and one failure does not touch the others (TC-63, TC-64)', LONG, async () => {
    const { cookie, sites } = await ready(3)
    const [one, two, three] = sites, id = await write(cookie)
    const answers = two.handle.article_create
    two.handle.article_create = () => failed('no_category')
    expect((await send(cookie, id, [choice(one.site), { ...choice(two.site, 'draft'), author: { id: 8, name: 'Bima' } }, choice(three.site)])).status).toBe(202)
    expect(await statuses(cookie, id)).toEqual(['queued', 'queued', 'queued'])
    await drain()

    const article = await get(cookie, id)
    expect(article.publications.map(p => [p.site_name, p.status, p.post_id, p.link])).toEqual([
      ['Situs 00', 'sent', 100, 'https://s0.example.com/tulisan/'], ['Situs 01', 'failed', null, null], ['Situs 02', 'sent', 102, 'https://s2.example.com/tulisan/'],
    ])
    expect(article.publications[1].message).not.toBe('')
    const [first, second] = [sends(one)[0].args, sends(two)[0].args]
    expect(first).toMatchObject({ user: 'admin', title: DRAFT.title, excerpt: 'Ringkas', tags: ['kain'], author: 7, categories: [3], status: 'publish', at: null, image: null })
    expect(new TextDecoder().decode(Uint8Array.from(atob(String(first.content)), c => c.charCodeAt(0)))).toBe('<!-- wp:paragraph -->\n<p>Cuci dengan air dingin.</p>\n<!-- /wp:paragraph -->')
    expect(second).toMatchObject({ author: 8, status: 'draft' })
    expect(first.key).not.toBe(second.key)

    // Kirim ulang: only the failed one, with the same key. A site that has it is refused.
    expect(await refused(await send(cookie, id, [choice(two.site), choice(one.site)]))).toEqual([409, `Situs 00: ${ARTICLE_MESSAGES.alreadySent}`])
    two.handle.article_create = answers
    expect((await send(cookie, id, [choice(two.site)])).status).toBe(202)
    await drain()
    expect(await statuses(cookie, id)).toEqual(['sent', 'sent', 'sent'])
    expect(sites.map(site => sends(site).length)).toEqual([1, 2, 1])
    expect(sends(two)[1].args).toMatchObject({ key: second.key, author: 7, status: 'publish' })

    const log = (await (await call(`/api/sites/${two.site}/activity`, { cookie })).json<ActivityEntry[]>()).filter(entry => entry.action === 'Kirim tulisan')
    expect(log.map(entry => entry.result)).toEqual(['berhasil', 'gagal'])
  })

  it('refuses what cannot be sent before any site is called', LONG, async () => {
    const { cookie, sites: [one, two] } = await ready(2)
    const id = await write(cookie), empty = await write(cookie, { doc: paragraph('  ') }), untitled = await write(cookie, { title: '' })
    const cases: [Response, number, string][] = [
      [await send(cookie, id, []), 400, ARTICLE_MESSAGES.noSites],
      [await send(cookie, id, Array.from({ length: 21 }, (_, i) => choice(i + 1))), 400, ARTICLE_MESSAGES.tooManySites],
      [await send(cookie, id, [choice(one.site), choice(one.site)]), 400, ARTICLE_MESSAGES.badSend],
      [await send(cookie, id, [{ ...choice(one.site), categories: [] }]), 400, ARTICLE_MESSAGES.noCategory],
      [await send(cookie, id, [{ ...choice(one.site), as: 'private' as SendAs }]), 400, ARTICLE_MESSAGES.badSend],
      [await send(cookie, id, [choice(999)]), 409, SITE_MESSAGES.notFound],
      [await send(cookie, empty, [choice(one.site)]), 409, ARTICLE_MESSAGES.noText],
      [await send(cookie, untitled, [choice(one.site)]), 409, ARTICLE_MESSAGES.noTitle],
    ]
    for (const [response, status, message] of cases) expect(await refused(response)).toEqual([status, message])

    // One site that cannot take it stops the whole send, and the dialog says why.
    await call(`/api/sites/${two.site}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await refused(await send(cookie, id, [choice(one.site), choice(two.site)]))).toEqual([409, `Situs 01: ${SITE_MESSAGES.paused}`])
    expect((await (await api(cookie, 'GET', `/${id}/sites`)).json<SendTarget[]>()).map(target => target.problem)).toEqual([null, SITE_MESSAGES.paused])
    await drain()
    expect([...one.commands, ...two.commands]).toEqual([])
    expect(await raw('SELECT id FROM pst_publications')).toEqual([])
  })

  it('does not call a connector older than 0.6.0', LONG, async () => {
    const { cookie, sites: [fake] } = await ready(1, '0.5.0')
    const id = await write(cookie)
    const [{ problem }] = await (await api(cookie, 'GET', `/${id}/sites`)).json<SendTarget[]>()
    expect(problem).toContain('0.5.0')
    expect([await refused(await send(cookie, id, [choice(fake.site)])), await refused(await api(cookie, 'GET', `/${id}/sites/${fake.site}`))]).toEqual([[409, `Situs 00: ${problem}`], [409, problem]])
    expect(fake.commands).toEqual([])
  })

  it('offers a site’s authors, starting from the last article sent there', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    fake.handle.article_options = ({ author, categories }) => Response.json({
      ok: true, authors: [{ id: 1, name: 'Admin' }, { id: 7, name: 'Sekar' }], author: author || 1,
      categories: (categories as number[]).length ? [{ id: 3, name: 'Kabar' }] : [{ id: 1, name: 'Umum' }], timezone: 'Asia/Jakarta', cron_late: false,
    })
    const options = async (id: number) => (await api(cookie, 'GET', `/${id}/sites/${fake.site}`)).json<SendOptions>()
    const first = await write(cookie)
    expect(await options(first)).toMatchObject({ author: { id: 1, name: 'Admin' }, categories: [{ id: 1, name: 'Umum' }], as: 'publish', at: null })
    await send(cookie, first, [choice(fake.site, 'draft')])
    await drain()
    expect(await options(await write(cookie))).toMatchObject({ author: { id: 7, name: 'Sekar' }, categories: [{ id: 3, name: 'Kabar' }], as: 'draft', at: null })
    expect(fake.commands.filter(c => c.action === 'article_options').map(c => c.args)).toEqual([{ user: 'admin', author: 0, categories: [] }, { user: 'admin', author: 7, categories: [3] }])
    fake.handle.article_options = () => Response.json({ ok: true, authors: 'x' })
    expect((await api(cookie, 'GET', `/${await write(cookie)}/sites/${fake.site}`)).status).toBe(409)
  })

  it('schedules one moment on every site, and refuses one that has passed (TC-68)', LONG, async () => {
    const { cookie, sites } = await ready(2)
    const id = await write(cookie), both = sites.map(({ site }) => choice(site, 'future'))
    expect(await refused(await send(cookie, id, both, new Date(Date.now() - 1000).toISOString()))).toEqual([400, ARTICLE_MESSAGES.pastTime])
    expect(await refused(await send(cookie, id, both))).toEqual([400, ARTICLE_MESSAGES.noTime])
    const at = Math.floor(Date.now() / 1000) + 86_400
    expect((await send(cookie, id, both, new Date(at * 1000).toISOString())).status).toBe(202)
    await drain()
    for (const site of sites) expect(sends(site)[0].args).toMatchObject({ status: 'future', at })
  })
})

describe('Tulisan: a send without an answer (TC-66)', () => {
  /** Runs what is due now, and nothing that waits. */
  const alarm = async () => {
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    await runDurableObjectAlarm(main())
  }
  const lose = async (cookie: string, fake: Fake & { site: number }) => {
    const id = await write(cookie)
    fake.handle.article_create = timeout
    await send(cookie, id, [choice(fake.site)])
    await alarm()
    const [publication] = (await get(cookie, id)).publications
    expect([publication.status, publication.message]).toEqual(['unknown', ARTICLE_MESSAGES.lost])
    return id
  }
  const check = async (cookie: string, id: number, site: number) => api(cookie, 'POST', `/${id}/sites/${site}/check`, {})

  it('is looked up by its key, never sent again', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await lose(cookie, fake)
    expect(await refused(await send(cookie, id, [choice(fake.site)]))).toEqual([409, `Situs 00: ${ARTICLE_MESSAGES.alreadyOpen}`])
    fake.handle.article_find = () => Response.json({ ok: true, post: { id: 9, status: 'publish', link: 'javascript:alert(1)' } })
    await drain()
    expect((await get(cookie, id)).publications[0]).toMatchObject({ status: 'sent', post_id: 9, link: null, message: '' })
    expect(fake.commands.map(c => c.action)).toEqual(['article_create', 'article_find'])
    expect(fake.commands[1].args).toEqual({ key: fake.commands[0].args.key })
  })

  it('has failed when the site says there is no post, and can then be sent again', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await lose(cookie, fake)
    fake.handle.article_find = () => Response.json({ ok: true, post: null })
    expect(await (await check(cookie, id, fake.site)).json()).toEqual({ status: 'failed', message: ARTICLE_MESSAGES.absent })
    await drain()
    // The queued look-up found it settled, and asked nothing.
    expect(fake.commands.map(c => c.action)).toEqual(['article_create', 'article_find'])
    expect((await send(cookie, id, [choice(fake.site)])).status).toBe(202)
  })

  it('is looked up three times, then left to Periksa lagi', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await lose(cookie, fake)
    fake.handle.article_find = timeout
    await drain()
    expect(fake.commands.map(c => c.action)).toEqual(['article_create', ...Array(3).fill('article_find')])
    expect((await get(cookie, id)).publications[0]).toMatchObject({ status: 'unknown', message: ARTICLE_MESSAGES.lostForGood })
    expect((await (await check(cookie, id, fake.site)).json<{ status: string }>()).status).toBe('unknown')
    fake.handle.article_find = () => Response.json({ ok: true, post: { id: 9, status: 'trash', link: null } })
    expect(await (await check(cookie, id, fake.site)).json()).toEqual({ status: 'sent', message: ARTICLE_MESSAGES.inTrash })
    expect(await refused(await check(cookie, id, fake.site))).toEqual([409, ARTICLE_MESSAGES.notUnknown])
  })

  it('counts an answer that is not one, and a try still at work, as no answer', LONG, async () => {
    const { cookie, sites } = await ready(2)
    const id = await write(cookie)
    sites[0].handle.article_create = () => Response.json({ ok: true, post: { id: 'x' } })
    sites[1].handle.article_create = () => failed('busy')
    await send(cookie, id, sites.map(({ site }) => choice(site)))
    await alarm()
    expect(await statuses(cookie, id)).toEqual(['unknown', 'unknown'])
  })

  it('does not hang on a site that is paused or removed before or during its send', LONG, async () => {
    const { cookie, sites: [one, two, three] } = await ready(3)
    const id = await write(cookie)
    await send(cookie, id, [choice(one.site), choice(two.site), choice(three.site)])
    await call(`/api/sites/${one.site}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect((await call(`/api/sites/${two.site}`, { method: 'DELETE', cookie, body: { name: 'Situs 01' } })).status).toBeLessThan(300)
    await raw("UPDATE pst_publications SET status = 'running' WHERE site_id = ?", three.site)
    await raw('DELETE FROM sit_jobs WHERE site_id = ?', three.site)
    const { publications } = await get(cookie, id)
    expect(publications.map(p => [p.site_name, p.status, p.site_id === null, p.message !== ''])).toEqual([['Situs 00', 'failed', false, true], ['Situs 01', 'failed', true, true], ['Situs 02', 'unknown', false, true]])
    await drain()
    expect([one, two, three].flatMap(sends)).toEqual([])
  })
})

describe('Tulisan: after a send', () => {
  it('locks the article but not its copy, and deleting it calls no site (TC-69)', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await write(cookie)
    await putImage(cookie, id, jpeg())
    await send(cookie, id, [choice(fake.site)])
    expect(await refused(await api(cookie, 'DELETE', `/${id}`))).toEqual([409, ARTICLE_MESSAGES.sending])
    await drain()
    const { version } = await get(cookie, id)
    for (const response of [await save(cookie, id, version), await putImage(cookie, id, jpeg()), await api(cookie, 'DELETE', `/${id}/image`)]) expect(await refused(response)).toEqual([409, ARTICLE_MESSAGES.locked])

    const copy = await (await api(cookie, 'POST', `/${id}/duplicate`, {})).json<{ id: number }>(), second = await get(cookie, copy.id)
    expect(second).toMatchObject({ title: `${DRAFT.title} (salinan)`, doc: DRAFT.doc, publications: [] })
    expect((await save(cookie, copy.id, second.version, { title: 'Baru' })).status).toBe(200)

    fake.commands.length = 0
    expect((await api(cookie, 'DELETE', `/${id}`)).status).toBe(200)
    await drain()
    expect([(await api(cookie, 'GET', `/${id}`)).status, fake.commands]).toEqual([404, []])
    expect(await raw('SELECT article_id FROM pst_images')).toEqual([{ article_id: copy.id }])
    expect(await raw('SELECT id FROM pst_publications')).toEqual([])
  })

  it('can be edited again once every send has failed', LONG, async () => {
    const { cookie, sites: [fake] } = await ready()
    const id = await write(cookie)
    fake.handle.article_create = () => failed('bad_author')
    await send(cookie, id, [choice(fake.site)])
    await drain()
    expect((await save(cookie, id, (await get(cookie, id)).version, { title: 'Diperbaiki' })).status).toBe(200)
  })
})

describe('Tulisan: budget (TC-70)', () => {
  it('sends to 20 sites within 40 requests per alarm and 450 rows written', { timeout: 120_000 }, async () => {
    const { cookie, sites } = await ready(20)
    const id = await write(cookie)
    await putImage(cookie, id, jpeg())
    const requests = vi.mocked(globalThis.fetch)
    let written = 0
    await runInDurableObject(main(), (_, state) => {
      const proto = Object.getPrototypeOf(state.storage.sql) as SqlStorage, { exec } = proto
      vi.spyOn(proto, 'exec').mockImplementation(function (this: SqlStorage, ...args: Parameters<SqlStorage['exec']>) {
        const cursor = exec.apply(this, args)
        written += cursor.rowsWritten
        return cursor
      })
    })
    expect((await send(cookie, id, sites.map(({ site }) => choice(site)))).status).toBe(202)
    let busiest = 0
    for (let i = 0; i < 20 && (await raw("SELECT id FROM sit_jobs WHERE kind = 'article_send' AND status IN ('queued', 'running')")).length; i++) {
      const before = requests.mock.calls.length
      await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
      await runDurableObjectAlarm(main())
      busiest = Math.max(busiest, requests.mock.calls.length - before)
    }
    console.info('TC-70', { busiest, written })
    expect(await statuses(cookie, id)).toEqual(Array(20).fill('sent'))
    expect(busiest).toBeLessThanOrEqual(40)
    expect(written).toBeLessThanOrEqual(450)
  })
})
