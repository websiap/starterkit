// Faults an ordinary family would meet, kept from coming back.
import { describe, expect, it } from 'vitest'
import { IMPORT_ROWS_WARN, importRows } from '../contract'
import { mergeForm } from '../shared/mergeForm'
import { ROLE_GROUPS } from '../shared/relationshipRoles'
import type { Person } from '../shared/types'
import { birthDateOf, birthDateProblem, EMPTY, FIELD_GROUPS, payload, type Values } from './edit/personForm'
import { dateText } from './dateText'
import { attachPhotos, exportArchive, exportGedcomText, importProblem, readImportFile, type TreeSnapshot } from './transfer/adapters'
import { personLifeSummary } from './tree/lifeSummary'

const form = (patch: Partial<Values>): Values => ({ ...EMPTY, displayName: 'A', ...patch })
const person = (patch: Partial<Person>): Person => ({
  id: 'p1', displayName: 'Mbah Karto', gender: 'male', createdAt: '2026-01-01T00:00:00.000Z', birthDatePrecision: 'exact',
  notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '', ...patch,
})

describe('a birth year typed digit by digit', () => {
  it('keeps each digit, and sends 1 January of a full year', () => {
    for (const typed of ['1', '19', '198']) {
      expect(birthDateOf({ birthDate: typed, precision: 'year' })).toBe(typed)
      expect(birthDateProblem({ birthDate: typed, precision: 'year' })).toContain('4 angka')
    }
    expect(birthDateProblem({ birthDate: '1985', precision: 'year' })).toBeNull()
    expect(payload(form({ precision: 'year', birthDate: '1985' }), undefined)).toMatchObject({ birthDate: '1985-01-01', birthDatePrecision: 'year' })
    expect(birthDateOf({ birthDate: '1990-08', precision: 'month' })).toBe('1990-08-01')
  })
})

describe('saving after someone else saved first', () => {
  const base = form({ displayName: 'Siti', city: '', notes: '' })
  const mine = { ...base, displayName: 'Siti Aminah' }
  const stored = { ...base, city: 'Yogyakarta', notes: 'Guru' }

  it('keeps what was typed, takes over the rest, and sends only what was typed', () => {
    const merged = mergeForm(base, mine, stored, FIELD_GROUPS)
    expect(merged.values).toMatchObject({ displayName: 'Siti Aminah', city: 'Yogyakarta', notes: 'Guru' })
    expect(merged.clashes).toEqual([])
    expect(payload(merged.values, stored)).toEqual({ displayName: 'Siti Aminah' })
  })

  it('names the field both changed, and keeps this one', () => {
    const merged = mergeForm(base, { ...base, city: 'Solo' }, stored, FIELD_GROUPS)
    expect(merged.values.city).toBe('Solo')
    expect(merged.clashes).toEqual([['city']])
  })

  it('moves a date and its precision together', () => {
    const merged = mergeForm(base, { ...base, precision: 'year' as const, birthDate: '1950' }, { ...base, birthDate: '1951-02-03' }, FIELD_GROUPS)
    expect(merged.values).toMatchObject({ precision: 'year', birthDate: '1950' })
    expect(merged.clashes).toEqual([['birthDate', 'precision']])
  })
})

describe('relatives that can be added', () => {
  it('offers a brother and a sister among the common ones', () => {
    expect(ROLE_GROUPS.find((group) => group.id === 'common')!.roles).toEqual(expect.arrayContaining(['brother', 'sister']))
  })
})

describe('links between the two areas of the app', () => {
  const sources = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true })
  it('load the page, because the other area is not in this router', () => {
    for (const [file, source] of Object.entries(sources)) {
      expect(source, file).not.toMatch(/\bto=(["']|\{`)\/admin/)
    }
  })
})

describe('the complete copy', () => {
  const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg=='

  it('keeps someone who died on an unknown date as deceased', async () => {
    const snapshot = { title: 'Keluarga', people: [person({ isDeceased: true })], relationships: [] }
    for (const password of ['', 'rahasia-keluarga']) {
      const read = await readImportFile(await exportArchive(snapshot, password), password)
      expect(read.people[0]!.isDeceased).toBe(true)
    }
    const living = await readImportFile(await exportArchive({ ...snapshot, people: [person({ isDeceased: false })] }, ''))
    expect(living.people[0]!.isDeceased).toBeFalsy()
  })

  it('is refused, naming the person, when a photo could not be loaded', () => {
    const people = [person({ photoKey: 'photos/a.png' }), person({ id: 'p2', displayName: 'Siti' })]
    expect(() => attachPhotos(people, new Map())).toThrow('Berkas tidak dibuat: foto Mbah Karto tidak bisa dimuat.')
    expect(attachPhotos(people, new Map([['photos/a.png', photo]]))[0]!.photoUrl).toBe(photo)
  })
})

describe('a GEDCOM file', () => {
  const read = async (lines: string[]) => (await readImportFile(new TextEncoder().encode(['0 HEAD', ...lines, '0 TRLR', ''].join('\n')))).people

  it('keeps who has died without a date, notes, and the whole address', async () => {
    const [karto, siti] = await read([
      '0 @I1@ INDI', '1 NAME Karto /Wiryo/', '1 DEAT Y', '1 NOTE Petani di', '2 CONC  Solo', '2 CONT Suka wayang',
      '1 ADDR Jl. Mawar 1', '2 CITY Solo', '2 STAE Jawa Tengah', '2 POST 57111', '2 CTRY Indonesia',
      '0 @I2@ INDI', '1 NAME Siti', '1 NOTE @N1@', '0 @N1@ NOTE Guru', '1 CONT di desa',
    ])
    expect(karto).toMatchObject({ isDeceased: true, notes: 'Petani di Solo\nSuka wayang', addressLine: 'Jl. Mawar 1', city: 'Solo', province: 'Jawa Tengah', postalCode: '57111', country: 'Indonesia' })
    expect(karto!.deathDate).toBeUndefined()
    expect(siti).toMatchObject({ notes: 'Guru\ndi desa' })
    expect(siti!.isDeceased).toBeFalsy()
  })

  it('gives them back after an export', async () => {
    const stored = person({ isDeceased: true, notes: 'Baris satu\nBaris dua', addressLine: 'Jl. Mawar 1', city: 'Solo', province: 'Jawa Tengah', country: 'Indonesia', postalCode: '57111' })
    const snapshot: TreeSnapshot = { title: 'Uji', people: [stored], relationships: [] }
    const [back] = (await readImportFile(new TextEncoder().encode(exportGedcomText(snapshot)))).people
    expect(back).toMatchObject({ isDeceased: true, notes: stored.notes, addressLine: stored.addressLine, city: 'Solo', province: 'Jawa Tengah', country: 'Indonesia', postalCode: '57111' })
    const hidden = exportGedcomText(snapshot, { birthDates: true, relationshipDates: true, photos: true, ages: true, notesAndAddress: false })
    expect(hidden).not.toContain('Baris')
    expect(hidden).not.toContain('Mawar')
  })
})

describe('what people read', () => {
  it('says a wrong password and a broken file in words', async () => {
    const sealed = await exportArchive({ title: 'Uji', people: [person({})], relationships: [] }, 'kata-sandi')
    const fail = async (bytes: Uint8Array, password: string) => importProblem(await readImportFile(bytes, password).then(() => null, (error: unknown) => error), password !== '')
    expect(await fail(sealed, '')).toEqual({ password: true, message: 'Berkas ini dikunci. Masukkan kata sandinya.' })
    expect(await fail(sealed, 'salah-sekali')).toEqual({ password: true, message: 'Kata sandi salah, atau berkasnya rusak.' })
    expect((await fail(new Uint8Array([1, 2, 3]), '')).message).toContain('tidak bisa dibaca')
  })

  it('writes dates in words, no more exact than what is known', () => {
    expect(dateText('1985-01-01', 'year')).toBe('1985')
    expect(dateText('1990-08-01', 'month')).toBe('Agustus 1990')
    expect(dateText('1990-08-03')).toBe('3 Agu 1990')
  })

  it('gives no age to someone who died on an unknown date', () => {
    expect(personLifeSummary({ birthDate: '1920-01-01', birthDatePrecision: 'year', isDeceased: true }, 'id')).toBe('Lahir 1920 · wafat')
  })
})

describe('an import near the day\u2019s free writes', () => {
  it('is warned about, and an everyday one is not', () => {
    expect(importRows({ people: 3_000, relationships: 6_000, photos: 0 })).toBe(72_000)
    expect(importRows({ people: 3_000, relationships: 6_000, photos: 0 }, 9_000)).toBeGreaterThan(IMPORT_ROWS_WARN)
    expect(importRows({ people: 300, relationships: 700, photos: 300 })).toBeLessThan(IMPORT_ROWS_WARN)
  })
})
