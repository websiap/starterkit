// Faults an ordinary family would meet, kept from coming back.
import { describe, expect, it } from 'vitest'
import { mergeForm } from '../shared/mergeForm'
import { ROLE_GROUPS } from '../shared/relationshipRoles'
import type { Person } from '../shared/types'
import { birthDateOf, birthDateProblem, EMPTY, FIELD_GROUPS, payload, type Values } from './edit/personForm'
import { attachPhotos, exportArchive, readImportFile } from './transfer/adapters'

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
