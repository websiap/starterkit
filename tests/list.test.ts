import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { readListState, writeListState } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'

const spec: ListSpec = {
  search: 'name',
  sort: { name: 'name COLLATE NOCASE', kind: 'kind' },
  defaultSort: '-name',
  facets: { kind: { column: 'kind', values: { fruit: 'fruit', veg: 'veg' } }, live: { column: 'live', values: { yes: 1, no: 0 } } },
}

/** A scratch table inside a fresh Durable Object, so the helper runs on real SQLite. */
function withRows<R>(callback: (sql: SqlStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => {
    state.storage.sql.exec('CREATE TABLE item (id INTEGER PRIMARY KEY, name TEXT, kind TEXT, live INTEGER)')
    const rows = [['apple', 'fruit', 1], ['Banana', 'fruit', 0], ['carrot', 'veg', 1], ['50%_off', 'veg', 1], ['date', 'fruit', 1]]
    for (const [name, kind, live] of rows) state.storage.sql.exec('INSERT INTO item (name, kind, live) VALUES (?, ?, ?)', name!, kind!, live!)
    return callback(state.storage.sql)
  })
}
const query = (search: string) => parseListQuery(new URLSearchParams(search), spec)
const names = (page: { items: { name: string }[] }) => page.items.map((item) => item.name)

describe('list URL state', () => {
  it('falls back to defaults for malformed parameters', () => {
    const state = readListState(new URLSearchParams('page=0&size=9999&sort=DROP%20TABLE&q=%20x%20&kind=a;b,fruit,12,Bad,none-2'), ['kind'])
    expect(state).toEqual({ q: 'x', sort: '', page: 1, size: 20, filters: { kind: ['fruit', '12', 'none-2'] } })
  })

  it('writes only non-default values and round-trips', () => {
    expect(writeListState(readListState(new URLSearchParams(), ['kind'])).toString()).toBe('')
    const url = 'q=bu&sort=-name&page=2&size=50&kind=fruit%2Cveg'
    expect(writeListState(readListState(new URLSearchParams(url), ['kind'])).toString()).toBe(url)
  })
})

describe('listPage', () => {
  it('sorts by the default and breaks ties by id', async () => {
    const page = await withRows((sql) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query('')))
    expect(page.total).toBe(5)
    expect(names(page)).toEqual(['date', 'carrot', 'Banana', 'apple', '50%_off'])
  })

  it('ignores unknown sort keys and facet values instead of failing', async () => {
    const page = await withRows((sql) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query('sort=password&kind=bogus')))
    expect(page.total).toBe(5)
    expect(names(page)[0]).toBe('date')
  })

  it('pages with LIMIT/OFFSET and reports the total', async () => {
    const page = await withRows((sql) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query('sort=name&size=2&page=2')))
    expect(page.total).toBe(5)
    expect(names(page)).toEqual(['Banana', 'carrot'])
  })

  it('searches case-insensitively and treats % and _ literally', async () => {
    const [bananas, percent, wild] = await withRows((sql) => ['q=ANAN', 'q=%25_', 'q=%25'].map((search) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query(search))))
    expect(names(bananas!)).toEqual(['Banana'])
    expect(names(percent!)).toEqual(['50%_off'])
    expect(wild!.total).toBe(1)
  })

  it('combines facets with AND across facets and OR within one', async () => {
    const [both, either] = await withRows((sql) => ['kind=fruit&live=yes', 'kind=fruit,veg&live=no'].map((search) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query(search))))
    expect(names(both!)).toEqual(['date', 'apple'])
    expect(names(either!)).toEqual(['Banana'])
  })

  it('applies the base condition to count and items alike', async () => {
    const page = await withRows((sql) => listPage<{ name: string }>(sql, 'item', 'id, name', spec, query('size=10'), { where: 'kind = ?', params: ['veg'] }))
    expect(page.total).toBe(2)
    expect(names(page).sort()).toEqual(['50%_off', 'carrot'])
  })
})
