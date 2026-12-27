import { expect, it } from 'vitest'
import { releaseNotes } from '../../../scripts/lib/release-notes'
import notes from '../../project/release-notes.md?raw'

it('has release notes the installer package can read, with what to do first', () => {
  expect(releaseNotes(notes, '0.4.1')).toContain('kolom Kontak')
  expect(releaseNotes(notes, '0.4.0')).toContain('Unduh backup dulu dari menu Backup')
  expect(releaseNotes(notes, '0.3.2')).toContain('periksa daftar akun')
  expect(releaseNotes(notes, '0.3.3')).toContain('GelarEvent')
  for (const version of ['0.3.1', '0.3.0', '0.2.0', '0.1.1', '0.1.0']) expect(releaseNotes(notes, version)).toBeTruthy()
})
