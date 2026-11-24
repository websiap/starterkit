import { describe, expect, it } from 'vitest'
import {
  checkRelationshipDates, createsAncestorCycle, isCalendarDate, parsePersonFields, parseRelationshipChange, parseRelationshipCreate,
  relationshipEndpoints, relationshipSignature,
} from './validation'

describe('isCalendarDate', () => {
  it('accepts real dates and refuses impossible ones', () => {
    expect(isCalendarDate('2024-02-29')).toBe(true)
    expect(isCalendarDate('2023-02-29')).toBe(false)
    expect(isCalendarDate('2023-13-01')).toBe(false)
    expect(isCalendarDate('2023-1-1')).toBe(false)
    expect(isCalendarDate(20230101)).toBe(false)
  })
})

describe('parsePersonFields', () => {
  const ok = (value: unknown, options?: Parameters<typeof parsePersonFields>[1]) => {
    const result = parsePersonFields(value, options)
    if (!result.ok) throw new Error(result.error)
    return result.value
  }

  it('requires a trimmed name on create and limits it', () => {
    expect(parsePersonFields({}).ok).toBe(false)
    expect(parsePersonFields({ displayName: '   ' }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'a'.repeat(201) }).ok).toBe(false)
    expect(ok({ displayName: '  Siti  ' }).displayName).toBe('Siti')
  })

  it('lets an update leave the name out', () => {
    expect(ok({ city: ' Solo ' }, { partial: true })).toEqual({ city: 'Solo' })
  })

  it('refuses death before birth, also against the stored birth date', () => {
    expect(parsePersonFields({ displayName: 'A', birthDate: '2000-05-01', deathDate: '1999-01-01' }).ok).toBe(false)
    expect(parsePersonFields({ deathDate: '1990-01-01' }, { partial: true, current: { birthDate: '2000-05-01', deathDate: null } }).ok).toBe(false)
    expect(parsePersonFields({ birthDate: '2001-01-01' }, { partial: true, current: { birthDate: null, deathDate: '2000-01-01' } }).ok).toBe(false)
  })

  it('marks a person with a death date as deceased', () => {
    expect(ok({ displayName: 'A', deathDate: '2020-01-01' }).isDeceased).toBe(true)
  })

  it('clears optional fields with null or an empty date', () => {
    expect(ok({ birthDate: null, deathDate: '', birthOrderOverride: null }, { partial: true })).toEqual({ birthDate: null, deathDate: null, birthOrderOverride: null })
  })

  it('checks gender, precision, birth order, and text types', () => {
    expect(parsePersonFields({ displayName: 'A', gender: 'x' }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', birthDatePrecision: 'day' }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', birthOrderOverride: 0 }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', birthOrderOverride: 1.5 }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', birthOrderOverride: Number.MAX_SAFE_INTEGER + 1 }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', city: 5 }).ok).toBe(false)
    expect(parsePersonFields({ displayName: 'A', notes: 'x'.repeat(20_001) }).ok).toBe(false)
    expect(parsePersonFields('nope').ok).toBe(false)
    expect(parsePersonFields([]).ok).toBe(false)
  })
})

describe('relationship endpoints and signature', () => {
  it('points parent links from parent to child', () => {
    expect(relationshipEndpoints('child', 'dad', 'father')).toMatchObject({ fromPersonId: 'dad', toPersonId: 'child', kind: 'parent', subtype: 'biologicalParent' })
    expect(relationshipEndpoints('dad', 'child', 'son')).toMatchObject({ fromPersonId: 'dad', toPersonId: 'child', kind: 'parent' })
  })

  it('orders the ends of symmetric kinds and gives equal signatures either way', () => {
    expect(relationshipEndpoints('b', 'a', 'wife')).toMatchObject({ fromPersonId: 'a', toPersonId: 'b', kind: 'partner', subtype: 'spouse' })
    expect(relationshipSignature('sibling', 'a', 'b')).toBe(relationshipSignature('sibling', 'b', 'a'))
    expect(relationshipSignature('parent', 'a', 'b')).not.toBe(relationshipSignature('parent', 'b', 'a'))
  })
})

describe('checkRelationshipDates', () => {
  it('keeps dates to partners and divorce to former partners', () => {
    expect(checkRelationshipDates('sibling', 'sibling', '2000-01-01', null).ok).toBe(false)
    expect(checkRelationshipDates('partner', 'spouse', '2000-01-01', '2010-01-01').ok).toBe(false)
    expect(checkRelationshipDates('partner', 'formerSpouse', '2000-01-01', '2010-01-01').ok).toBe(true)
    expect(checkRelationshipDates('partner', 'formerSpouse', '2010-01-01', '2000-01-01').ok).toBe(false)
    expect(checkRelationshipDates('partner', 'spouse', '2000-02-30', null).ok).toBe(false)
    expect(checkRelationshipDates('parent', 'biologicalParent', undefined, undefined)).toEqual({ ok: true, value: { marriageDate: null, divorceDate: null } })
  })
})

describe('parseRelationshipCreate', () => {
  it('needs two different people and a known role', () => {
    expect(parseRelationshipCreate({ personId: 'a', relativeId: 'a', role: 'father' }).ok).toBe(false)
    expect(parseRelationshipCreate({ personId: 'a', relativeId: 'b', role: 'cousin' }).ok).toBe(false)
    expect(parseRelationshipCreate({ personId: 'a', relativeId: 'b', role: '__proto__' }).ok).toBe(false)
    expect(parseRelationshipCreate({ personId: 'a', relativeId: 'b', role: 'wife', marriageDate: '2001-01-01' }).ok).toBe(true)
  })

  it('ignores dates sent with a role that is not a partner', () => {
    const result = parseRelationshipCreate({ personId: 'a', relativeId: 'b', role: 'father', marriageDate: '2001-01-01' })
    expect(result).toMatchObject({ ok: true, value: { marriageDate: null } })
  })
})

describe('parseRelationshipChange', () => {
  const spouse = { kind: 'partner' as const, subtype: 'spouse' as const, marriageDate: '2000-01-01', divorceDate: null }

  it('accepts a subtype of the same kind only', () => {
    expect(parseRelationshipChange({ subtype: 'formerSpouse', divorceDate: '2010-01-01' }, spouse)).toMatchObject({ ok: true, value: { subtype: 'formerSpouse', divorceDate: '2010-01-01' } })
    expect(parseRelationshipChange({ subtype: 'halfSibling' }, spouse).ok).toBe(false)
  })

  it('drops a divorce date when the partner is current again', () => {
    const former = { ...spouse, subtype: 'formerSpouse' as const, divorceDate: '2010-01-01' }
    expect(parseRelationshipChange({ subtype: 'spouse' }, former)).toMatchObject({ ok: true, value: { divorceDate: null } })
  })
})

describe('createsAncestorCycle', () => {
  // grandparent → parent → child
  const parents: Record<string, string[]> = { child: ['parent'], parent: ['grandparent'], grandparent: [] }
  const parentsOf = (id: string) => parents[id] ?? []

  it('refuses a person as their own parent', () => {
    expect(createsAncestorCycle('a', 'a', parentsOf)).toBe(true)
  })

  it('refuses a descendant as parent of an ancestor', () => {
    expect(createsAncestorCycle('child', 'grandparent', parentsOf)).toBe(true)
    expect(createsAncestorCycle('parent', 'grandparent', parentsOf)).toBe(true)
  })

  it('allows an unrelated or upward link, and survives a loop in the data', () => {
    expect(createsAncestorCycle('stranger', 'child', parentsOf)).toBe(false)
    expect(createsAncestorCycle('grandparent', 'child', parentsOf)).toBe(false)
    expect(createsAncestorCycle('x', 'y', (id) => (id === 'x' ? ['z'] : id === 'z' ? ['x'] : []))).toBe(false)
  })
})
