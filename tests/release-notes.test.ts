import { describe, expect, it } from 'vitest'
import { INSTALLER_FILE, missingNotes, notesToRelease, releaseNotes, RELEASE_NOTES_FILE, RELEASE_NOTES_MAX } from '../scripts/lib/release-notes'

const FILE = `Catatan untuk penulis.

## 0.3.1

Perbaikan kecil.
- Tombol simpan
- Judul <b>tebal</b>

### Lainnya
- Cetak

## 0.3.0
- Versi lama
`

describe('releaseNotes', () => {
  it('gives the trimmed text of the asked version only, as written', () => {
    expect(releaseNotes(FILE, '0.3.1')).toBe('Perbaikan kecil.\n- Tombol simpan\n- Judul <b>tebal</b>\n\n### Lainnya\n- Cetak')
    expect(releaseNotes(FILE, '0.3.0')).toBe('- Versi lama')
  })

  it('gives LF line endings', () => {
    expect(releaseNotes('## 1.0.0\r\n- satu\r\n- dua\r\n', '1.0.0')).toBe('- satu\n- dua')
  })

  it('gives null for a missing file, a missing section, and an empty section', () => {
    expect(releaseNotes('', '1.0.0')).toBeNull()
    expect(releaseNotes(FILE, '0.3.2')).toBeNull()
    expect(releaseNotes('## 1.1.0\n \n\n## 1.0.0\n- satu', '1.1.0')).toBeNull()
  })

  it('refuses a version that comes twice, also when another one is released', () => {
    expect(() => releaseNotes('## 1.0.0\n- a\n## 1.0.0\n- b', '1.1.0')).toThrow(`${RELEASE_NOTES_FILE} line 3: version 1.0.0`)
  })

  it.each(['## v1.0.0', '## 1.0', '## 1.0.0 (baru)', '## Perbaikan', '##'])('refuses the heading "%s"', (heading) => {
    expect(() => releaseNotes(`## 1.1.0\n- a\n${heading}\n- b`, '1.1.0')).toThrow('line 3: the heading')
  })

  it('refuses a text over the limit, for the released version only', () => {
    const text = `## 1.1.0\n${'a'.repeat(RELEASE_NOTES_MAX)}\n## 1.0.0\n${'a'.repeat(RELEASE_NOTES_MAX + 1)}`
    expect(releaseNotes(text, '1.1.0')).toHaveLength(RELEASE_NOTES_MAX)
    expect(() => releaseNotes(text, '1.0.0')).toThrow(`${RELEASE_NOTES_MAX + 1} characters`)
  })
})

// The rule of both scripts/release.ts (files on disk) and scripts/tag-release.ts (files of a commit).
describe('notesToRelease', () => {
  const reader = (files: Record<string, string>) => (path: string) => files[path] ?? null
  const listed = { [INSTALLER_FILE]: '{ "title": "Kasir" }' }

  it('gives the notes of the version, for an app of the catalog and for another project', () => {
    expect(notesToRelease(reader({ ...listed, [RELEASE_NOTES_FILE]: FILE }), '0.3.0')).toBe('- Versi lama')
    expect(notesToRelease(reader({ [RELEASE_NOTES_FILE]: FILE }), '0.3.0')).toBe('- Versi lama')
  })

  it('refuses an app of the catalog without the file, the section, or a text in it', () => {
    expect(() => notesToRelease(reader(listed), '1.0.0')).toThrow(missingNotes('1.0.0'))
    expect(() => notesToRelease(reader({ ...listed, [RELEASE_NOTES_FILE]: FILE }), '1.0.0')).toThrow(missingNotes('1.0.0'))
    expect(() => notesToRelease(reader({ ...listed, [RELEASE_NOTES_FILE]: '## 1.0.0\n \n## 0.9.0\n- a' }), '1.0.0')).toThrow(missingNotes('1.0.0'))
  })

  it('counts an empty installer.json as an app of the catalog', () => {
    expect(() => notesToRelease(reader({ [INSTALLER_FILE]: '' }), '1.0.0')).toThrow(missingNotes('1.0.0'))
  })

  it('gives null for a project without installer.json that has no notes', () => {
    expect(notesToRelease(reader({}), '1.0.0')).toBeNull()
    expect(notesToRelease(reader({ [RELEASE_NOTES_FILE]: FILE }), '1.0.0')).toBeNull()
  })
})

it('missingNotes names the file and the heading to add', () => {
  expect(missingNotes('1.2.3')).toContain(RELEASE_NOTES_FILE)
  expect(missingNotes('1.2.3')).toContain('"## 1.2.3"')
})
