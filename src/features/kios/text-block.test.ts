import { env as testEnv, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { invalidateStorefront } from './cache'
import { blockName, LIMITS, MESSAGES, type Block, type Editor } from './contract'
import { formHtml } from './description'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// TC-65: a text block takes typed text like a description, and a block saved before that stays as it is until the
// creator changes its text.
let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await editor()).pages[0]!.id
})

const api = (path: string, method: string, body?: unknown) => call(`/api/admin/kios${path}`, { method, cookie: admin, body })
const editor = async () => (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()
const stored = async (id: number) => (await editor()).blocks.find((b) => b.id === id)!.data.html as string
const shown = async () => { forgetStorefront(); return [...(await (await call('/')).text()).matchAll(/<div class="k-text[^>]*>([^]*?)<\/div><\/div>/g)].map((m) => m[1]) }
async function add(html: string) {
  const r = await api('/blok', 'POST', { pageId: home, type: 'text', data: { html } })
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<Block>()
}
async function save(id: number, html: string, rest: Record<string, unknown> = {}, window: Record<string, unknown> = {}) {
  const r = await api(`/blok/${id}`, 'PUT', { type: 'text', data: { html, ...rest }, ...window })
  expect(r.status, await r.clone().text()).toBe(200)
  return (await r.json<Block>()).data
}
/** A block as version 1 stored it: the sanitiser's output, line breaks and entities as they were. */
async function old(html: string) {
  const { id } = await add('x')
  await runInDurableObject(testEnv.DB.get(testEnv.DB.idFromName('main')), (_, state) => {
    state.storage.sql.exec("UPDATE kios_blocks SET data = json_set(data, '$.html', ?) WHERE id = ?", html, id)
    invalidateStorefront(state.storage.sql)
  })
  return id
}

describe('typed text in a text block (TC-65)', () => {
  it('shows line breaks and special characters as typed', async () => {
    await add('Buka 08.00 < 17.00\nTom & Jerry\n\nTulis &amp;')
    await add('Halo <b>semua</b>\nApa kabar?\n<ul>\n<li>a</li>\n</ul>')
    expect(await shown()).toEqual([
      '<p>Buka 08.00 &lt; 17.00<br>\nTom &amp; Jerry<br>\n<br>\nTulis &amp;amp;</p>',
      'Halo <strong>semua</strong><br>\nApa kabar?\n<ul>\n<li>a</li>\n</ul>',
    ])
  })

  it('adds no line break when saved again, unchanged or with one more word', async () => {
    for (const typed of ['Satu\nDua & tiga\n\nEmpat', 'Satu <b>dua</b>\r\ntiga', '<p>Satu\ndua</p>\n<p>tiga</p>']) {
      const block = await add(typed)
      const first = await stored(block.id)
      expect(first.match(/<br>/g)!.length).toBe(typed.startsWith('Satu\nDua') ? 3 : 1)
      expect((await save(block.id, formHtml(first))).html).toBe(first)
      const longer = first.replace('Satu', 'Nol Satu')
      expect((await save(block.id, longer)).html).toBe(longer)
      expect((await save(block.id, longer)).html).toBe(longer)
    }
  })

  it('is still sanitised, and refuses what is empty or too long, also only after escaping', async () => {
    const block = await add('Halo\n<script>alert(1)</script><p onclick="x()">dunia</p>')
    expect(await stored(block.id)).not.toMatch(/script|alert|onclick/)
    for (const [html, error] of [[' \n ', MESSAGES.textRequired], ['x'.repeat(LIMITS.html + 1), MESSAGES.textTooLong], ['<'.repeat(20_000), MESSAGES.textTooLong]]) {
      const r = await api('/blok', 'POST', { pageId: home, type: 'text', data: { html } })
      expect([r.status, await r.json()]).toEqual([422, { error }])
    }
  })
})

describe('text blocks of version 1 (TC-65)', () => {
  const V1 = ['Tom &amp; Jerry', 'Satu\ndua &lt;b&gt;', '<p>Satu\ndua</p>\nakhir <strong>x</strong>\ny']

  it('stay as they are when anything but the text changes', async () => {
    for (const html of V1) {
      const id = await old(html)
      const before = await shown()
      // Saved from the form with another colour, and by a caller that sends the stored text back.
      expect(await save(id, formHtml(html), { color: '#ff0000' })).toMatchObject({ html, color: '#ff0000' })
      expect(await save(id, html, { background: '#ffffff' }, { showFrom: 1, showUntil: Date.now() + 3_600_000 })).toMatchObject({ html, background: '#ffffff' })
      for (const field of ['visible', 'visible', 'highlight', 'wiggle']) expect((await api(`/blok/${id}/aksi`, 'POST', { kind: 'toggle', field })).status).toBe(200)
      expect(await stored(id)).toBe(html)
      const copy = await (await api(`/blok/${id}/aksi`, 'POST', { kind: 'duplicate' })).json<Block>()
      expect(copy.data.html).toBe(html)
      const ids = (await editor()).blocks.map((b) => b.id).reverse()
      expect((await api(`/halaman/${home}/urutan`, 'PUT', { ids })).status).toBe(200)
      expect([await stored(id), await stored(copy.id)]).toEqual([html, html])
      expect((await api(`/blok/${copy.id}`, 'DELETE')).status).toBe(200)
      expect(before).toContain(html)
      expect((await shown()).sort()).toEqual(before.sort())
    }
  })

  it('open in the form as HTML, so an edit shows no escaped character', async () => {
    const id = await old('Tom &amp; Jerry &lt;3')
    const form = formHtml(await stored(id))
    expect(form).toBe('<p>Tom &amp; Jerry &lt;3</p>')
    await save(id, form.replace('Jerry', 'Jerry\ndan Spike'))
    expect(await shown()).toEqual(['<p>Tom &amp; Jerry<br>\ndan Spike &lt;3</p>'])
    expect(formHtml('<p>a</p>')).toBe('<p>a</p>')
    expect(formHtml('')).toBe('')
  })

  it('keep a text as long as the limit when only the colour changes', async () => {
    const html = 'a\n'.repeat(LIMITS.html / 2)
    const id = await old(html)
    expect(await save(id, formHtml(html), { color: '#000000' })).toMatchObject({ html, color: '#000000' })
  })
})

it('names a text block by its text, without entities', () => {
  expect(blockName('text', { html: '<p>Tom &amp; <strong>Jerry</strong><br>\n&lt;3</p>' }, null)).toBe('Tom & Jerry <3')
})
