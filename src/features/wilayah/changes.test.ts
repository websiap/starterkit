import { describe, expect, it } from 'vitest'
import { changelogFiles, diffSnapshots, diffStats, isEmpty, snapshotOf, statsSnapshotOf, summaryOf, type ChangeEntry } from './changes'

const list = (data: object[]) => JSON.stringify({ data, meta: {} })

describe('snapshotOf', () => {
  it('reads codes, names, and desa postal codes from the list files only', () => {
    const snapshot = snapshotOf([
      ['provinces.json', list([{ code: '35', name: 'Jawa Timur' }])],
      ['districts/35.78.json', list([{ code: '35.78.01', name: 'Karang Pilang', postal_codes: ['60221'] }])],
      ['villages/35.78.01.json', list([{ code: '35.78.01.1001', name: 'Karang Pilang', postal_code: '60221' }])],
      ['_index/names.json', '{"99":"Not a list"}'],
    ])
    expect([...snapshot]).toEqual([
      ['35', { name: 'Jawa Timur' }],
      ['35.78.01', { name: 'Karang Pilang' }],
      ['35.78.01.1001', { name: 'Karang Pilang', postal: '60221' }],
    ])
  })
})

describe('diffSnapshots', () => {
  it('lists codes added, removed, renamed, and desa postal codes changed, by code', () => {
    const before = new Map([
      ['35.79', { name: 'Kota Batu' }],
      ['35.78', { name: 'Kota Surabaya' }],
      ['35.78.01.1001', { name: 'Karang Pilang', postal: '60221' }],
      ['35.78.01.1002', { name: 'Kebraon', postal: '60222' }],
    ])
    const after = new Map([
      ['35.80', { name: 'Kota Baru' }],
      ['35.78', { name: 'Kota Surabaya Raya' }],
      ['35.78.01.1001', { name: 'Karangpilang', postal: '60229' }],
      ['35.78.01.1002', { name: 'Kebraon', postal: '60222' }],
    ])
    const diff = diffSnapshots(before, after)
    expect(diff).toEqual({
      added: [['35.80', 'Kota Baru']],
      removed: [['35.79', 'Kota Batu']],
      renamed: [['35.78', 'Kota Surabaya', 'Kota Surabaya Raya'], ['35.78.01.1001', 'Karang Pilang', 'Karangpilang']],
      postal: [['35.78.01.1001', '60221', '60229']],
    })
    expect(isEmpty(diff)).toBe(false)
    expect(isEmpty(diffSnapshots(after, after))).toBe(true)
  })
})

describe('changelogFiles', () => {
  const entry = (version: string, previous: string | null, added: [string, string][] = []): ChangeEntry => ({
    version, previous,
    source_edited: { wilayah: '2026-02-13 16:45:21', wilayah_kodepos: null },
    source_commits: { wilayah: 'cahyadsn/wilayah@a', wilayah_kodepos: 'cahyadsn/wilayah_kodepos@b' },
    counts: { province: 1, regency: 1, district: 1, village: 1, postal_codes: 1 },
    added, removed: [], renamed: [], postal: [],
  })

  it('writes an index, newest first, and one file per version', () => {
    const files = changelogFiles([entry('20260101-00000001', null), entry('20260213-0000000a', '20260101-00000001', [['35.80', 'Kota Baru']])])
    expect([...files.keys()]).toEqual(['changes.json', 'changes/20260213-0000000a.json', 'changes/20260101-00000001.json'])
    const index = JSON.parse(files.get('changes.json')!)
    expect(index.data.map((item: { version: string }) => item.version)).toEqual(['20260213-0000000a', '20260101-00000001'])
    expect(index.data[0]).toMatchObject({ previous: '20260101-00000001', changes: { added: 1, removed: 0, renamed: 0, postal: 0 } })
    expect(index.data[0]).not.toHaveProperty('added')
    expect(JSON.parse(files.get('changes/20260213-0000000a.json')!).added).toEqual([['35.80', 'Kota Baru']])
  })

  it('refuses a malformed or repeated version', () => {
    expect(() => changelogFiles([entry('latest', null)])).toThrow('tidak valid')
    expect(() => changelogFiles([entry('20260101-00000001', null), entry('20260101-00000001', null)])).toThrow('dua kali')
  })
})

describe('area and population changes', () => {
  const stats = (data: unknown[][]) => [['stats.json', JSON.stringify({ data })], ['provinces.json', list([])]] as [string, string][]
  it('lists the regions whose figures changed, appeared, or went, by code', () => {
    const before = statsSnapshotOf(stats([['35', 'Jawa Timur', 1, 2, 3, 5], ['35.78', 'Kota Surabaya', 1, 1, 1, 2], ['11', 'Aceh', 9, 1, 1, 2]]))
    const after = statsSnapshotOf(stats([['35', 'Jawa Timur', 1, 2, 3, 5], ['35.78', 'Kota Surabaya', 1, 1, 2, 3], ['36', 'Banten', 4, 1, 1, 2]]))
    expect(diffStats(before, after)).toEqual([['11', 'Aceh'], ['35.78', 'Kota Surabaya'], ['36', 'Banten']])
    expect(diffStats(new Map(), after)).toHaveLength(3)
    expect(diffStats(after, after)).toEqual([])
  })

  it('counts them in the summary, and leaves the count out of entries from before', () => {
    const entry = { added: [], removed: [], renamed: [], postal: [] } as unknown as ChangeEntry
    expect(summaryOf({ ...entry, stats: [['35', 'Jawa Timur']] }).changes).toEqual({ added: 0, removed: 0, renamed: 0, postal: 0, stats: 1 })
    expect(summaryOf(entry).changes).toEqual({ added: 0, removed: 0, renamed: 0, postal: 0 })
  })
})
