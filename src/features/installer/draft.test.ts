import { describe as group, expect, it } from 'vitest'
import bimbel from '/docs/installer/content/bimbel.md?raw'
import vaultkit from '/docs/installer/content/vaultkit.md?raw'
import { changesFor, describe, nothingToDo, parseDraft, type Draft } from '../../../scripts/lib/app-draft'
import { siteOf } from '../../../scripts/lib/site-address'
import { EMPTY_PAGE, type AdminApp, type AppSettings, type Release, type Screenshot } from './contract'

// scripts/enter-draft.ts: what it reads from docs/installer/content/ and what it would change.

const files = Object.keys(import.meta.glob('/docs/installer/content/*/*', { query: '?url' }))
const drafts = Object.entries(import.meta.glob<string>(['/docs/installer/content/*.md', '!**/README.md'], { query: '?raw', import: 'default', eager: true }))
  .map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1, -3), text] as const)
const read = (usecase: string, text: string): Draft => {
  const parsed = parseDraft(usecase, text)
  if ('problems' in parsed) throw new Error(parsed.problems.join('\n'))
  return parsed.draft
}
const problems = (text: string) => {
  const parsed = parseDraft('kasir', text)
  return 'problems' in parsed ? parsed.problems.join('\n') : ''
}
const settings = (change: Partial<AppSettings> = {}): AppSettings => ({
  usecase: 'bimbel', visible: true, offered_version: '0.4.0', follow_latest: true, title: 'Bimbel Kita', description: 'Punya admin', sort: 7, featured: true,
  icon: 'book-open', tags: ['pendidikan', 'keuangan'], screenshot_key: '_media/bimbel/kartu.webp', page: EMPTY_PAGE, screenshots: [], updated_at: '', ...change,
})
const app = (change: Partial<AdminApp> = {}): AdminApp => ({
  usecase: 'bimbel', versions: ['0.5.0', '0.4.0', '0.3.0', '0.2.1', '0.2.0', '0.1.0'], latest: { version: '0.5.0' } as Release, latestCompleteVersion: '0.5.0', settings: settings(), notes: {}, ...change,
})
const shot = (id: number, caption: string, kind: Screenshot['kind'] = 'hp'): Screenshot => ({ id, key: `_media/bimbel/${id}.webp`, caption, kind, sort: id })

group('reading a draft', () => {
  it.each(drafts)('reads the draft of %s, with a summary and pictures that exist', (usecase, text) => {
    const { page, pictures } = read(usecase, text)
    expect(page.summary).toBeTruthy()
    for (const { file } of pictures) expect(files).toContain(`/docs/installer/content/${file}`)
    // A picture nobody entered in the table would be forgotten at the installer (`contoh-*`: material for the example data).
    expect(files.filter(file => file.startsWith(`/docs/installer/content/${usecase}/`) && /\/(?!contoh-)[^/]+\.(png|jpe?g|webp)$/.test(file)).length).toBe(pictures.length)
  })

  it('reads the whole Bimbel draft, and its pictures exist', () => {
    const { page, notes, pictures } = read('bimbel', bimbel)
    expect(Object.keys(page).sort()).toEqual(['audience', 'data_sent', 'data_sent_version', 'features', 'summary', 'tagline'])
    expect(page.data_sent_version).toBe('0.5.0')
    expect(page.data_sent!.map(row => row.when)).toEqual(['selalu', 'tombol', 'nyala', 'nyala', 'nyala'])
    expect(Object.keys(notes)).toEqual(['0.5.0', '0.4.0', '0.3.0', '0.2.1', '0.2.0', '0.1.0'])
    expect(pictures).toHaveLength(7)
    expect(pictures[0]).toEqual({ file: 'bimbel/1-beranda-laptop.webp', kind: 'laptop', caption: 'Ringkasan semua cabang: siswa, guru, pemasukan, dan tunggakan' })
    for (const { file } of pictures) expect(files).toContain(`/docs/installer/content/${file}`)
  })

  it('reads the whole VaultKit draft, and its pictures exist', () => {
    const { page, notes, pictures } = read('vaultkit', vaultkit)
    expect(page.data_sent_version).toBe('0.6.0')
    expect(page.data_sent!.map(row => row.when)).toEqual(['nyala', 'nyala'])
    expect(page.features!.join('\n')).toContain('bukan buatan Bitwarden')
    expect(Object.keys(notes)).toHaveLength(7)
    expect(notes['0.6.0']).toMatch(/^Sebelum memperbarui, buka Sampah[^]*dua langkah\.$/)
    expect(pictures).toHaveLength(7)
    for (const { file } of pictures) expect(files).toContain(`/docs/installer/content/${file}`)
  })

  it('reads a draft with only release notes', () => {
    expect(read('kasir', '# Catatan rilis\n\n## 1.0.0\n\n```text\n- Versi pertama.\n```\n')).toEqual({ page: {}, notes: { '1.0.0': '- Versi pertama.' }, pictures: [] })
  })

  it('tells every problem at once', () => {
    const fence = (text: string) => `\n\n\`\`\`text\n${text}\n\`\`\`\n\n`
    const all = problems(`## Ringkasan satu baris${fence('x'.repeat(81))}## Ringkasan${fence('salah judul')}## 1.0.0${fence('n'.repeat(2001))}## 1.1.0\n\n## 1.2.0${fence('a')}## 1.2.0${fence('b')}`
      + '## Dikirim ke mana\n\n| Layanan | Data yang dikirim | Kapan |\n|---|---|---|\n| WA | Nomor | Kadang |\n\n'
      + '## Tangkapan layar\n\n| File | Kind | Caption |\n|---|---|---|\n| `../rahasia.png` | hp | A |\n| `kasir/a.png` | tablet | B |\n')
    for (const part of ['Ringkasan maksimal 80', '"Ringkasan" tidak dikenal', 'Catatan 1.0.0: 2001 karakter', 'Catatan 1.1.0 kosong', '"1.2.0" ada dua kali', '"Kadang" tidak dikenal', 'tulis versi yang diperiksa', '"../rahasia.png"', 'Pilih layar HP atau laptop']) expect(all).toContain(part)
    expect(problems('# Kosong')).toContain('tidak berisi apa pun')
    expect(problems('## 1.0.0\n\n```text\nisi')).toContain('tidak ditutup')
  })
})

group('what changes', () => {
  const draft = read('bimbel', bimbel)

  it('fills an empty page and sends back everything the draft does not hold', () => {
    const changes = changesFor(draft, app({ settings: settings({ page: { ...EMPTY_PAGE, demo_url: 'https://demo.contoh.id' } }) }))
    expect(changes.save).toEqual({
      visible: true, offered_version: '0.4.0', follow_latest: true, title: 'Bimbel Kita', description: 'Punya admin', sort: 7, featured: true, icon: 'book-open', tags: ['pendidikan', 'keuangan'],
      page: { ...draft.page, demo_url: 'https://demo.contoh.id' },
    })
    expect([changes.notes.length, changes.pictures.length, changes.otherPictures, changes.skipped]).toEqual([6, 7, [], []])
  })

  it('keeps an app nobody saved yet hidden', () => {
    expect(changesFor(draft, app({ settings: null })).save).toMatchObject({ visible: false, offered_version: '0.5.0', tags: [], featured: false })
  })

  it('shows what an admin wrote as a replacement', () => {
    const text = describe(changesFor(draft, app({ settings: settings({ page: { ...EMPTY_PAGE, summary: 'Tulisan\u001b[2J admin', features: ['Fitur lama'] } }), notes: { '0.5.0': '- Catatan lama' } }))).join('\n')
    expect(text).toContain('Ringkasan satu baris: Tulisan [2J admin -> Siswa, jadwal')
    expect(text).toMatch(/Yang bisa dilakukan: DIGANTI\n {4}- Fitur lama\n {4}\+ /)
    expect(text).toMatch(/0\.5\.0: DIGANTI\n {4}- - Catatan lama/)
    expect(text).toContain('0.4.0: (kosong) -> 7 baris')
  })

  it('finds nothing to do the second time', () => {
    const screenshots = draft.pictures.map((picture, index) => shot(index, picture.caption, picture.kind))
    const changes = changesFor(draft, app({ settings: settings({ page: { ...EMPTY_PAGE, ...draft.page }, screenshots }), notes: draft.notes }))
    expect(nothingToDo(changes)).toBe(true)
    expect(describe(changes)).toEqual([])
  })

  it('knows a picture by its content or its caption, and leaves the others', () => {
    const [first, second] = draft.pictures as [Draft['pictures'][0], Draft['pictures'][0]]
    const renamed = shot(1, 'Keterangan diubah admin', 'laptop'), same = shot(2, second.caption, second.kind), other = shot(3, 'Punya admin')
    const changes = changesFor(draft, app({ settings: settings({ screenshots: [renamed, same, other] }) }), new Map([[first.file, 'abc'], [renamed.key, 'abc'], [second.file, 'x'], [same.key, 'y']]))
    // Two are entered, one is the admin's own: five of the draft are left, and five places.
    expect(changes.pictures).toEqual(draft.pictures.slice(2))
    expect(changes.otherPictures).toEqual([other])
    const full = changesFor(draft, app({ settings: settings({ screenshots: [1, 2, 3, 4, 5, 6, 7].map(id => shot(id, `Lain ${id}`)) }) }))
    expect(full.pictures).toEqual([first])
    expect(full.skipped).toHaveLength(6)
  })

  it('leaves out a note the site already shows from the release, unless an admin wrote another', () => {
    const versions = (packageNotes?: Record<string, string>, notes: Record<string, string> = {}) => changesFor(draft, app({ packageNotes, notes })).notes.map(note => note.version)
    const all = Object.keys(draft.notes)
    expect(versions()).toEqual(all) // a site from before the field
    expect(versions(draft.notes)).toEqual([])
    expect(versions({ '0.5.0': draft.notes['0.5.0']!, '0.4.0': 'Lain.' })).toEqual(all.filter(version => version !== '0.5.0'))
    expect(versions(draft.notes, { '0.5.0': 'Dari admin.' })).toEqual(['0.5.0'])
  })

  it('skips notes and a check for a version the installer does not have', () => {
    const changes = changesFor(draft, app({ versions: ['0.4.0', '0.3.0', '0.2.1', '0.2.0', '0.1.0'] }))
    expect(changes.notes.map(note => note.version)).not.toContain('0.5.0')
    expect(changes.save!.page).toMatchObject({ data_sent: [], data_sent_version: null, summary: draft.page.summary })
    expect(changes.skipped).toEqual(['Dikirim ke mana: versi 0.5.0 tidak ada di WebSIAP.', 'Catatan 0.5.0: versi itu tidak ada di WebSIAP.'])
  })
})

it('signs in over https, or http on this computer only', () => {
  expect(siteOf('https://contoh.id')).toEqual({ base: 'https://contoh.id', local: false })
  expect(siteOf('http://localhost:5199/')).toEqual({ base: 'http://localhost:5199', local: true })
  for (const url of ['http://contoh.id', 'http://localhost.contoh.id', 'http://192.168.1.2', 'ftp://localhost', 'https://a:b@contoh.id', 'https://contoh.id/admin', 'contoh.id']) expect(siteOf(url), url).toHaveProperty('error')
})
