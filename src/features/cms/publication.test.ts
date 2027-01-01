// The publication date (SPEC §7.1, CMS-12): set by the first publish, kept through republish and unpublish, what lists
// sort by, and what templates bind as `published_at`.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry, EntrySummary } from '@/features/cms/entries/contract'
import type { Template } from '@/features/cms/templates/contract'
import type { ListPage } from '@/features/list/contract'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const html = async (path: string) => (await call(path, { cookie: admin })).text()
const create = async (slug: string, judul: string) =>
  json<Entry>(await api('types/artikel/entries', 'POST', { slug, parent: null, data: { judul, isi: 'Isi' } }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const unpublish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: entry.revision }))
const edit = async (entry: Entry, judul: string) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: entry.draft.slug, parent: null, data: { judul, isi: 'Isi' } }))
/** Publications in one test must not share a millisecond. */
const tick = () => new Promise(resolve => setTimeout(resolve, 5))
const stub = () => env.DB.get(env.DB.idFromName('main'))
const inOrder = (body: string, ...texts: string[]) => texts.map(text => body.indexOf(text))

describe('publication date', () => {
  it('is set by the first publish and kept through republish and unpublish', async () => {
    const old = await publish(await create('lama', 'Artikel lama'))
    expect(old.publishedAt).toBeTruthy()
    await tick()
    await publish(await create('baru', 'Artikel baru'))
    await tick()

    const fixed = await publish(await edit(old, 'Artikel lama diperbaiki'))
    expect(fixed.publishedAt).toBe(old.publishedAt)
    let [newer, older] = inOrder(await html('/'), 'Artikel baru', 'Artikel lama diperbaiki')
    expect(newer).toBeGreaterThan(-1)
    expect(older).toBeGreaterThan(newer!)

    const hidden = await unpublish(fixed)
    expect(hidden).toMatchObject({ status: 'draft', publishedRevision: null, publishedAt: old.publishedAt })
    await tick()
    const back = await publish(hidden)
    expect(back.publishedAt).toBe(old.publishedAt)
    ;[newer, older] = inOrder(await html('/'), 'Artikel baru', 'Artikel lama diperbaiki')
    expect(older).toBeGreaterThan(newer!)

    const list = await json<ListPage<EntrySummary>>(await api('types/artikel/entries'))
    expect(list.items.find(item => item.id === old.id)?.publishedAt).toBe(old.publishedAt)
    expect(await database(env).cmsFindPublishedEntry('artikel', 'lama')).toMatchObject({ publishedAt: old.publishedAt })
  })

  it('is bindable as a date in detail and list templates, in WIB', async () => {
    const article = await publish(await create('cerita', 'Cerita'))
    await create('rahasia', 'Belum terbit')
    // 18:30 UTC on 1 January is already 2 January in Jakarta.
    await runInDurableObject(stub(), (_, state) => state.storage.sql.exec(
      "UPDATE cms_entries SET published_at = '2026-01-01T18:30:00.000Z', first_published_at = '2026-01-01T18:30:00.000Z' WHERE id = ?", article.id))

    const detail = await json<Template>(await api('templates/artikel-detail'))
    const saved = await json<Template>(await api('templates/artikel-detail', 'PUT', {
      expectedRevision: detail.revision,
      document: {
        formatVersion: 1, id: 'artikel-detail', source: { type: 'artikel', view: 'detail' },
        layout: { type: 'section', children: [
          { type: 'text', props: { format: 'date' }, bind: { text: 'entry.published_at' }, when: 'entry.published_at' },
          { type: 'text', bind: { text: 'entry.published_at' }, when: 'entry.published_at' },
        ] },
      },
    }))
    await json(await api('templates/artikel-detail/publish', 'POST', { expectedRevision: saved.revision }))
    const page = await html('/posts/cerita')
    expect(page).toContain('>2 Januari 2026</p>')
    expect(page).toContain('>2026-01-02</p>')

    const list = await json<Template>(await api('templates/artikel-daftar'))
    const listed = await json<Template>(await api('templates/artikel-daftar', 'PUT', {
      expectedRevision: list.revision,
      document: {
        formatVersion: 1, id: 'artikel-daftar', source: { type: 'artikel', view: 'list' },
        layout: { type: 'list', bind: { items: 'items' }, children: [{ type: 'text', props: { format: 'date' }, bind: { text: 'item.published_at' } }] },
      },
    }))
    await json(await api('templates/artikel-daftar/publish', 'POST', { expectedRevision: listed.revision }))
    expect(await html('/')).toContain('>2 Januari 2026</p>')
  })

  it('orders public lists through an index, newest and oldest', async () => {
    await publish(await create('a', 'A'))
    for (const order of ['newest', 'oldest']) {
      const current = await json<Template>(await api('templates/artikel-daftar'))
      const saved = await json<Template>(await api('templates/artikel-daftar', 'PUT', {
        expectedRevision: current.revision,
        document: {
          formatVersion: 1, id: 'artikel-daftar', source: { type: 'artikel', view: 'list' },
          layout: { type: 'list', props: { order }, bind: { items: 'items' }, children: [{ type: 'text', bind: { text: 'item.judul' } }] },
        },
      }))
      await json(await api('templates/artikel-daftar/publish', 'POST', { expectedRevision: saved.revision }))
      // The queries the public list runs, explained as it ran them.
      const plans = await runInDurableObject(stub(), async (instance, state) => {
        const sql = state.storage.sql
        const exec = sql.exec
        const seen: { query: string; params: unknown[] }[] = []
        sql.exec = ((query: string, ...params: unknown[]) => { seen.push({ query, params }); return exec.call(sql, query, ...params) }) as typeof sql.exec
        try {
          await (instance as unknown as { cmsResolvePath(path: string): unknown }).cmsResolvePath('/')
        } finally {
          sql.exec = exec
        }
        return seen.filter(({ query }) => /ORDER BY e\.first_published_at/.test(query)).map(({ query, params }) =>
          exec.call(sql, `EXPLAIN QUERY PLAN ${query}`, ...params).toArray().map(row => String(row.detail)).join('; '))
      })
      expect(plans, order).toHaveLength(1)
      expect(plans[0], order).toContain('cms_entries_public_date')
      expect(plans[0], order).not.toContain('TEMP B-TREE')
    }
  })
})
