import { describe, expect, it } from 'vitest'
import { parseSearchQuery, type SearchQuery } from './contract'
import { input, NO_STATS } from './fixture'
import { generate } from './generate'
import { correct, search } from './lookup'

const dataset = generate(input({
  ...NO_STATS,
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

describe('search with typos', () => {
  const typos = generate(input({
    ...NO_STATS,
    regions: {
      meta: input().regions.meta,
      rows: [
        ['35', 'Jawa Timur'], ['35.78', 'Kota Surabaya'], ['35.78.01', 'Karang Pilang'], ['35.78.01.1001', 'Karang Pilang'],
        ['35.78.01.1002', 'Kebraon'], ['35.78.02', 'Jambangan'], ['35.78.02.1001', 'Jambangan'],
        ['32', 'Jawa Barat'], ['32.73', 'Kota Bandung'], ['32.73.01', 'Sukasari'], ['32.73.01.1001', 'Gegerkalong'],
        ['32.73.02', 'Cicendo'], ['32.73.02.1001', 'Pajajaran'],
        ['34', 'Daerah Istimewa Yogyakarta'],
        ['35.78.03', 'Tanjung Perak'], ['35.78.03.1001', 'Tanjung'], ['35.78.03.1002', 'Tanyung'], // both spellings exist
      ],
    },
    postal: {
      meta: input().postal.meta,
      rows: [['35.78.01.1001', '60221'], ['35.78.01.1002', '60222'], ['35.78.02.1001', '60232'], ['32.73.01.1001', '40153'], ['32.73.02.1001', '40173'], ['35.78.03.1001', '60177'], ['35.78.03.1002', '60177']],
    },
  }))
  const readTypos = async <T>(path: string) => {
    const body = typos.files.get(path)
    return body === undefined ? null : JSON.parse(body) as T
  }
  const find = (q: string) => search(readTypos, query(q))

  it('answers as before, with no correction, when the words are found', async () => {
    const result = await find('karang pilang')
    expect(result.corrected).toBeUndefined()
    expect(result.data[0].code).toBe('35.78.01')
    expect((await find('pilan')).corrected).toBeUndefined() // a prefix is not a typo
  })

  it('corrects a letter missing, added, changed, or two swapped, and says what it searched', async () => {
    for (const [typed, fixed] of [['surabya', 'surabaya'], ['surabbaya', 'surabaya'], ['surabaja', 'surabaya'], ['suarbaya', 'surabaya'],
      ['karang pilnag', 'karang pilang'], ['jambanagn', 'jambangan']]) {
      const result = await find(typed)
      expect(result.corrected, typed).toBe(fixed)
      expect(result.data.length, typed).toBeGreaterThan(0)
    }
    expect((await find('surabya')).data[0].code).toBe('35.78')
  })

  it('allows two edits in a long word, one in a short one, none in a word under four letters', async () => {
    expect((await find('gegerklang')).corrected).toBe('gegerkalong') // 10 letters, 2 edits
    expect((await find('kebrron')).corrected).toBe('kebraon') // 7 letters, 1 edit
    expect((await find('kbrn')).data).toEqual([]) // 4 letters, 3 edits away
    expect((await find('sko')).corrected).toBeUndefined()
  })

  it('reads old spellings: oe for u, dj for j, tj for c, j for y', async () => {
    expect((await find('soerabaja')).corrected).toBe('surabaya')
    expect((await find('djambangan')).corrected).toBe('jambangan')
    expect((await find('tjitjendo')).corrected).toBe('cicendo')
    expect((await find('padjadjaran')).corrected).toBe('pajajaran')
    expect((await find('jogjakarta')).corrected).toBe('yogyakarta') // j was y, in one pass with dj → j
  })

  it('never rewrites a known word with an old spelling rule (nj in tanjung is current spelling)', async () => {
    expect(await correct(readTypos, 'tanjung')).toBe('tanjung')
    expect(await correct(readTypos, 'tanj')).toBe('tanj') // starts a known word
    expect((await find('tanjung zzzz')).corrected).toBeUndefined()
    expect((await find('tanjnug perak')).corrected).toBe('tanjung perak')
  })

  it('needs the first letter right, and answers nothing rather than a far guess', async () => {
    expect((await find('wurabaya')).data).toEqual([])
    expect((await find('zzzzzz')).data).toEqual([])
    expect((await find('zzzzzz')).corrected).toBeUndefined()
  })

  it('keeps the level filter and the parent words when it corrects', async () => {
    const result = await search(readTypos, parseSearchQuery(new URLSearchParams({ q: 'jambanagn surabya', level: 'village' })) as SearchQuery)
    expect(result.corrected).toBe('jambangan surabaya')
    expect(result.data.map(hit => hit.code)).toEqual(['35.78.02.1001'])
  })
})

