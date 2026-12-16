import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { MESSAGES, type Block, type Editor, type Page } from './contract'
import { forgetStorefront } from './public-cache'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// The storefront's Worker cache lives across tests in this isolate; each test starts with an empty database.
let admin = ''
beforeEach(async () => { forgetStorefront(); admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown, cookie = admin) => call(`/api/admin/kios${path}`, { method, cookie, body: method === 'GET' ? undefined : body })
const json = async <T>(response: Response) => response.json<T>()
const editor = async () => json<Editor>(await api('/halaman'))
const home = async () => (await editor()).pages.find((p) => p.home)!
const html = async (path: string) => { const r = await call(path, { headers: { 'Content-Type': 'text/html' } }); return { status: r.status, text: await r.text() } }

async function addBlock(pageId: number, type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const response = await api('/blok', 'POST', { pageId, type, data, ...extra })
  expect(response.status, JSON.stringify(await response.clone().json())).toBe(201)
  return json<Block>(response)
}
const link = (title: string, extra: Record<string, unknown> = {}) => ({ title, url: `https://contoh.id/${encodeURIComponent(title)}`, ...extra })

describe('pages (TC-02)', () => {
  it('adds pages with an address from the title, up to 10', async () => {
    const response = await api('/halaman', 'POST', { title: 'Kelas Online' })
    expect(response.status).toBe(201)
    expect(await json<Page>(response)).toMatchObject({ slug: 'kelas-online', title: 'Kelas Online', visible: true, home: false })
    expect(await json<Page>(await api('/halaman', 'POST', { title: 'Kelas  online!' }))).toMatchObject({ slug: 'kelas-online-2' })
    expect(await json<Page>(await api('/halaman', 'POST', { title: 'Beranda' }))).toMatchObject({ slug: 'beranda-2' })
    expect(await json<Page>(await api('/halaman', 'POST', { title: '🎁' }))).toMatchObject({ slug: 'halaman' })
    // Beranda and four pages so far: five more make ten.
    for (let i = 6; i <= 10; i++) expect((await api('/halaman', 'POST', { title: `H${i}` })).status).toBe(201)
    const eleventh = await api('/halaman', 'POST', { title: 'Sebelas' })
    expect(eleventh.status).toBe(422)
    expect(await eleventh.json()).toEqual({ error: MESSAGES.pages })
  })

  it('refuses an empty or long title', async () => {
    expect(await json(await api('/halaman', 'POST', { title: '  ' }))).toEqual({ error: MESSAGES.pageTitleRequired })
    expect(await json(await api('/halaman', 'POST', { title: 'x'.repeat(41) }))).toEqual({ error: MESSAGES.pageTitleTooLong })
  })

  it('never hides or deletes the home page', async () => {
    const beranda = await home()
    const hide = await api(`/halaman/${beranda.id}`, 'PATCH', { visible: false })
    expect(hide.status).toBe(422)
    expect(await hide.json()).toEqual({ error: MESSAGES.homeHidden })
    const remove = await api(`/halaman/${beranda.id}`, 'DELETE')
    expect(remove.status).toBe(422)
    expect(await remove.json()).toEqual({ error: MESSAGES.homeDeleted })
    expect(await json<Page>(await api(`/halaman/${beranda.id}`, 'PATCH', { title: 'Utama' }))).toMatchObject({ title: 'Utama', slug: 'beranda', visible: true })
  })

  it('renames, hides, and deletes another page with its blocks; a missing page answers 404', async () => {
    const page = await json<Page>(await api('/halaman', 'POST', { title: 'Promo' }))
    await addBlock(page.id, 'link', link('A'))
    expect(await json<Page>(await api(`/halaman/${page.id}`, 'PATCH', { title: 'Promo Akhir Tahun', visible: false })))
      .toMatchObject({ title: 'Promo Akhir Tahun', slug: 'promo', visible: false })
    expect((await api(`/halaman/${page.id}`, 'DELETE')).status).toBe(200)
    expect((await editor()).blocks).toEqual([])
    expect((await api(`/halaman/${page.id}`, 'DELETE')).status).toBe(404)
    expect((await api('/halaman/999', 'PATCH', { title: 'x' })).status).toBe(404)
    expect((await api('/halaman/abc', 'PATCH', { title: 'x' })).status).toBe(400)
  })
})

describe('blocks', () => {
  it('adds blocks at the end of a page and reads them back in order', async () => {
    const page = await home()
    const a = await addBlock(page.id, 'link', link('A'))
    const b = await addBlock(page.id, 'text', { html: '<p>Halo</p>', color: '#ffffff', background: '#296c4e' })
    expect([a.position, b.position]).toEqual([0, 1])
    expect(b.data).toEqual({ html: '<p>Halo</p>', color: '#ffffff', background: '#296c4e' })
    expect((await editor()).blocks.map((x) => x.id)).toEqual([a.id, b.id])
  })

  it('applies the block rules through the route (TC-03, TC-04)', async () => {
    const page = await home()
    const refused = async (type: string, data: Record<string, unknown>) => {
      const response = await api('/blok', 'POST', { pageId: page.id, type, data })
      expect(response.status).toBe(422)
      return (await response.json<{ error: string }>()).error
    }
    expect(await refused('link', { title: 'A', url: 'contoh.id' })).toBe(MESSAGES.url)
    expect(await refused('video', { url: 'https://vimeo.com/1' })).toBe(MESSAGES.video)
    expect(await refused('text', { html: '<script>alert(1)</script>' })).toBe(MESSAGES.textRequired)
    expect(await refused('product', {})).toBe(MESSAGES.productBlock)
    expect(await refused('banner', {})).toBe(MESSAGES.type)
    const text = await addBlock(page.id, 'text', { html: '<p onclick="x()">a<iframe src="https://x.test"></iframe><a href="javascript:alert(1)">b</a></p><form><input></form>' })
    expect(text.data.html).toBe('<p>ab</p>')
    const window = await api('/blok', 'POST', { pageId: page.id, type: 'link', data: link('A'), showFrom: 2000, showUntil: 1000 })
    expect(await window.json()).toEqual({ error: MESSAGES.window })
    expect((await api('/blok', 'POST', { pageId: 999, type: 'link', data: link('A') })).status).toBe(404)
  })

  it('changes a block but not its type', async () => {
    const page = await home()
    const block = await addBlock(page.id, 'link', link('A'))
    const changed = await api(`/blok/${block.id}`, 'PUT', { type: 'link', data: { title: 'B', url: 'https://b.id', layout: 'besar' }, showFrom: 5, showUntil: null })
    expect(await json<Block>(changed)).toMatchObject({ data: { title: 'B', url: 'https://b.id', layout: 'besar', thumbnailKey: '' }, showFrom: 5, showUntil: null })
    expect((await api(`/blok/${block.id}`, 'PUT', { type: 'video', data: { url: 'https://youtu.be/dQw4w9WgXcQ' } })).status).toBe(404)
    expect((await api('/blok/999', 'PUT', { type: 'link', data: link('A') })).status).toBe(404)
  })

  it('runs the block menu: show/hide, highlight, wiggle, duplicate below, move, delete', async () => {
    const page = await home()
    const other = await json<Page>(await api('/halaman', 'POST', { title: 'Lain' }))
    const [a, b] = [await addBlock(page.id, 'link', link('A')), await addBlock(page.id, 'link', link('B'))]
    const action = (id: number, body: unknown) => api(`/blok/${id}/aksi`, 'POST', body)
    expect(await json<Block>(await action(a.id, { kind: 'toggle', field: 'visible' }))).toMatchObject({ visible: false })
    expect(await json<Block>(await action(a.id, { kind: 'toggle', field: 'highlight' }))).toMatchObject({ highlight: true })
    expect(await json<Block>(await action(a.id, { kind: 'toggle', field: 'wiggle' }))).toMatchObject({ wiggle: true })
    expect((await action(a.id, { kind: 'toggle', field: 'position' })).status).toBe(400)
    const copy = await action(a.id, { kind: 'duplicate' })
    expect(copy.status).toBe(201)
    const copied = await json<Block>(copy)
    expect(copied).toMatchObject({ position: 1, visible: false, highlight: true, wiggle: true, data: a.data })
    expect((await editor()).blocks.map((x) => x.id)).toEqual([a.id, copied.id, b.id])
    expect(await json<Block>(await action(b.id, { kind: 'move', pageId: other.id }))).toMatchObject({ pageId: other.id, position: 0 })
    expect(await json(await action(b.id, { kind: 'move', pageId: other.id }))).toEqual({ error: MESSAGES.samePage })
    expect((await action(b.id, { kind: 'move', pageId: 999 })).status).toBe(404)
    expect((await api(`/blok/${a.id}`, 'DELETE')).status).toBe(200)
    expect((await api(`/blok/${a.id}`, 'DELETE')).status).toBe(404)
    expect((await editor()).blocks.map((x) => x.id)).toEqual([copied.id, b.id])
  })

  it('reorders a page only with exactly its blocks', async () => {
    const page = await home()
    const ids = [(await addBlock(page.id, 'link', link('A'))).id, (await addBlock(page.id, 'link', link('B'))).id, (await addBlock(page.id, 'link', link('C'))).id]
    expect((await api(`/halaman/${page.id}/urutan`, 'PUT', { ids: [ids[2], ids[0], ids[1]] })).status).toBe(200)
    expect((await editor()).blocks.map((x) => x.id)).toEqual([ids[2], ids[0], ids[1]])
    for (const wrong of [[ids[0], ids[1]], [ids[0], ids[0], ids[1]], [...ids, 999], 'x'])
      expect(await json(await api(`/halaman/${page.id}/urutan`, 'PUT', { ids: wrong })), JSON.stringify(wrong)).toEqual({ error: MESSAGES.order })
  })

  it('deletes an uploaded image when no block uses it any more', async () => {
    const page = await home()
    const key = `m-${'ab'.repeat(16)}.png`
    await env.FILES.put(key, new Uint8Array([1]))
    const block = await addBlock(page.id, 'image', { imageKey: key, title: 'Promo' })
    const copy = await json<Block>(await api(`/blok/${block.id}/aksi`, 'POST', { kind: 'duplicate' }))
    await api(`/blok/${block.id}`, 'DELETE')
    expect(await env.FILES.head(key)).not.toBeNull() // the copy still uses it
    await api(`/blok/${copy.id}`, 'PUT', { type: 'image', data: { imageKey: `m-${'cd'.repeat(16)}.png` } })
    await new Promise((resolve) => setTimeout(resolve, 50)) // deleted after the answer (waitUntil)
    expect(await env.FILES.head(key)).toBeNull()
  })
})

describe('admin APIs refuse visitors and other accounts (TC-20)', () => {
  it('answers 401 without a session and 403 for a member', async () => {
    const member = await accountSession(admin, 'anggota')
    const page = await home()
    for (const [path, method] of [['/halaman', 'GET'], ['/halaman', 'POST'], [`/halaman/${page.id}`, 'PATCH'], [`/halaman/${page.id}`, 'DELETE'],
      [`/halaman/${page.id}/urutan`, 'PUT'], ['/blok', 'POST'], ['/blok/1', 'PUT'], ['/blok/1', 'DELETE'], ['/blok/1/aksi', 'POST']] as const) {
      expect((await api(path, method, {}, '')).status, `${method} ${path}`).toBe(401)
      expect((await api(path, method, {}, member)).status, `${method} ${path}`).toBe(403)
    }
  })
})

describe('storefront (TC-01)', () => {
  it('shows visible blocks inside their window, in order, on visible pages', async () => {
    const page = await home()
    const now = Date.now()
    await addBlock(page.id, 'link', link('Pertama'))
    const hidden = await addBlock(page.id, 'link', link('Tersembunyi'))
    await api(`/blok/${hidden.id}/aksi`, 'POST', { kind: 'toggle', field: 'visible' })
    await addBlock(page.id, 'link', link('Nanti'), { showFrom: now + 3_600_000 })
    await addBlock(page.id, 'link', link('Lewat'), { showUntil: now - 1000 })
    await addBlock(page.id, 'link', link('Sekarang'), { showFrom: now - 1000, showUntil: now + 3_600_000 })
    await addBlock(page.id, 'text', { html: '<p>Halo <strong>semua</strong></p>', color: '#ff0000' })
    const { status, text } = await html('/')
    expect(status).toBe(200)
    for (const absent of ['Tersembunyi', 'Nanti', 'Lewat']) expect(text).not.toContain(absent)
    expect(text.indexOf('Pertama')).toBeLessThan(text.indexOf('Sekarang'))
    expect(text.indexOf('Sekarang')).toBeLessThan(text.indexOf('Halo <strong>semua</strong>'))
    expect(text).toContain('style="color:#ff0000"')
  })

  it('shows tabs for visible pages and answers 404 for hidden or missing ones', async () => {
    const page = await json<Page>(await api('/halaman', 'POST', { title: 'Kelas' }))
    await addBlock(page.id, 'link', link('Daftar kelas'))
    let shown = await html('/')
    expect(shown.text).toContain('href="/h/kelas"')
    expect(shown.text).not.toContain('Daftar kelas')
    const tab = await html('/h/kelas')
    expect(tab.status).toBe(200)
    expect(tab.text).toContain('Daftar kelas')
    expect(tab.text).toContain('aria-current="page"')
    await api(`/halaman/${page.id}`, 'PATCH', { visible: false })
    expect((await html('/h/kelas')).status).toBe(404)
    shown = await html('/')
    expect(shown.text).not.toContain('/h/kelas')
    expect((await html('/h/tidak-ada')).status).toBe(404)
  })

  it('renders each basic block safely', async () => {
    const page = await home()
    const image = `m-${'ab'.repeat(16)}.webp`
    await addBlock(page.id, 'image', { imageKey: image, title: 'Promo "akhir"', url: 'https://contoh.id/promo' })
    await addBlock(page.id, 'link', { title: '<b>Kelas</b>', url: 'https://contoh.id/?a=1&b=2', layout: 'besar', thumbnailKey: image })
    await addBlock(page.id, 'video', { url: 'https://youtu.be/dQw4w9WgXcQ' })
    await addBlock(page.id, 'video', { url: 'https://www.tiktok.com/@kios/video/7301234567890123456' })
    const { text } = await html('/')
    expect(text).toContain(`src="/media/${image}" alt="Promo &quot;akhir&quot;"`)
    expect(text).toContain('href="https://contoh.id/?a=1&amp;b=2"')
    expect(text).toContain('&lt;b&gt;Kelas&lt;/b&gt;')
    expect(text).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"')
    expect(text).toContain('src="https://www.tiktok.com/embed/v2/7301234567890123456"')
  })

  it('is cached publicly and shows a change right after an admin write', async () => {
    const page = await home()
    const first = await call('/', { headers: { 'Content-Type': 'text/html' } })
    expect(first.headers.get('cache-control')).toContain('public')
    await first.text()
    await addBlock(page.id, 'link', link('Baru'))
    expect((await html('/')).text).toContain('Baru')
  })
})
