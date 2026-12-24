import { describe, expect, it } from 'vitest'
import { IMPORT_LIMITS, MAX_ARCHIVE_BYTES, TransferError } from '../../contract'
import { PHOTO_MAX_BYTES } from '../../photo-file'
import type { Person } from '../../shared/types'
import { exportArchive, importProblem, photoExportTooLarge, readImportFile } from './adapters'
import { encodeHeritgZip } from './heritgArchive'

const person = (index: number): Person => ({
  id: `p${index}`, displayName: `Orang ${index}`, gender: 'female', createdAt: '2026-01-01T00:00:00.000Z',
  birthDatePrecision: 'exact', notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '',
})

/** A JPEG header and filler; different per person, so no two share one file entry. */
function photo(index: number, size: number): string {
  const bytes = new Uint8Array(size).fill(index)
  bytes.set([0xff, 0xd8, 0xff, index])
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`
}

describe('the size limit of export and import', () => {
  it('brings back a file above 32 MB, sealed, with every photo', async () => {
    const people = Array.from({ length: 5 }, (_, index) => ({ ...person(index), photoUrl: photo(index, 7 * 1024 * 1024) }))
    const archive = await exportArchive({ title: 'Besar', people, relationships: [] }, 'rahasia')
    expect(archive.byteLength).toBeGreaterThan(32 * 1024 * 1024)

    const read = await readImportFile(archive, 'rahasia')
    expect(read.people.map((item) => item.photoUrl)).toEqual(people.map((item) => item.photoUrl))
  }, 60_000)

  it('holds every photo an import takes, and refuses more before loading any', () => {
    const withPhotos = (count: number) => Array.from({ length: count }, (_, index) => ({ ...person(index), photoKey: `photos/${index}.jpg` }))
    expect(IMPORT_LIMITS.people * PHOTO_MAX_BYTES).toBeLessThan(MAX_ARCHIVE_BYTES)
    expect(photoExportTooLarge(withPhotos(IMPORT_LIMITS.people))).toBeNull()
    expect(photoExportTooLarge(withPhotos(4_000))).toMatch(/4\.000 foto.*234 MB.*tanpa foto/)
  })

  it('stops an oversize ZIP before allocating it, with a message in Indonesian', () => {
    const block = new Uint8Array(8 * 1024 * 1024)
    const entries = new Map(Array.from({ length: MAX_ARCHIVE_BYTES / block.byteLength + 1 }, (_, index) => [`media/${index}`, block] as const))
    let caught: unknown
    try { encodeHeritgZip(entries) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(TransferError)
    expect(importProblem(caught, false).message).toMatch(/^Berkas \.heritg paling besar 234 MB/)
  })

  it('never shows a parser message to the person', async () => {
    const error = await readImportFile(new TextEncoder().encode('PK\u0003\u0004 rusak')).then(() => null, (failure: unknown) => failure)
    expect(importProblem(error, false).message).toMatch(/^Berkas ini tidak bisa dibaca/)
  })
})
