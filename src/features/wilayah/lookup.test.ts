import { describe, expect, it } from 'vitest'
import { parseSearchQuery, type SearchQuery } from './contract'
import { input } from './fixture'
import { generate } from './generate'
import { search } from './lookup'

const dataset = generate(input({
  regions: {
    meta: input().regions.meta,
    rows: [
      ['32', 'Jawa Barat'], ['32.04', 'Kabupaten Bandung'], ['32.04.01', 'Ciwidey'], ['32.04.01.2001', 'Lebakmuncang'],
      ['32.73', 'Kota Bandung'], ['32.73.01', 'Sukasari'], ['32.73.01.1001', 'Gegerkalong'],
      ['36', 'Banten'], ['36.04', 'Kabupaten Serang'], ['36.04.34', 'Bandung'], ['36.04.34.2001', 'Bandung'],
    ],
  },
  postal: {
    meta: input().postal.meta,
    rows: [['32.04.01.2001', '40973'], ['32.73.01.1001', '40153'], ['36.04.34.2001', '42176']],
  },
}))
const read = async <T>(path: string) => {
  const body = dataset.files.get(path)
  return body === undefined ? null : JSON.parse(body) as T
}
const query = (q: string) => parseSearchQuery(new URLSearchParams({ q, limit: '10' })) as SearchQuery

describe('search ranking', () => {
  it('treats Kota and Kabupaten as part of the level, not of the name', async () => {
    const { data } = await search(read, query('bandung'))
    expect(data.map(hit => hit.code)).toEqual(['32.73', '32.04', '36.04.34', '36.04.34.2001'])
  })

  it('still puts a region whose name holds every word first', async () => {
    const { data } = await search(read, query('kota bandung'))
    expect(data[0].code).toBe('32.73')
  })
})
