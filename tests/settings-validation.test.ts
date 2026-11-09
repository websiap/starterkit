import { describe, expect, it } from 'vitest'
import type { SettingDefinition } from '@/features/settings/define'
import { validateSetting } from '@/features/settings/contract'

const base = { section: 's', label: 'L' } as const
const ok = (definition: SettingDefinition, value: unknown) => {
  const result = validateSetting(definition, value)
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`)
  return result.value
}
const fails = (definition: SettingDefinition, value: unknown) => {
  const result = validateSetting(definition, value)
  expect(result.ok).toBe(false)
  return result.ok ? '' : result.error
}

describe('text', () => {
  const text: SettingDefinition = { ...base, type: 'text', default: '', required: true, maxLength: 5 }
  it('trims, requires, and limits length', () => {
    expect(ok(text, '  abc ')).toBe('abc')
    fails(text, '   ')
    fails(text, 'abcdef')
    fails(text, 3)
  })
  it('allows empty when not required, and applies defaults for maxLength', () => {
    expect(ok({ ...base, type: 'text', default: '' }, '')).toBe('')
    fails({ ...base, type: 'text', default: '' }, 'x'.repeat(201))
    ok({ ...base, type: 'text', default: '' }, 'x'.repeat(200))
  })
  it('checks the pattern', () => {
    const slug: SettingDefinition = { ...base, type: 'text', default: '', pattern: /^[a-z]+$/ }
    ok(slug, 'abc')
    fails(slug, 'ab1')
  })
})

describe('textarea', () => {
  it('trims and limits to 10,000 characters by default', () => {
    const area: SettingDefinition = { ...base, type: 'textarea', default: '' }
    expect(ok(area, ' a\nb ')).toBe('a\nb')
    fails(area, 'x'.repeat(10_001))
    fails({ ...area, required: true } as SettingDefinition, ' ')
  })
})

describe('number', () => {
  const number: SettingDefinition = { ...base, type: 'number', default: 1, min: 1, max: 10, integer: true }
  it('checks type, finiteness, range, and integers', () => {
    expect(ok(number, 5)).toBe(5)
    fails(number, '5')
    fails(number, Number.NaN)
    fails(number, Number.POSITIVE_INFINITY)
    fails(number, 0)
    fails(number, 11)
    fails(number, 2.5)
    expect(ok({ ...base, type: 'number', default: 0 }, 2.5)).toBe(2.5)
  })
})

describe('boolean', () => {
  it('accepts only booleans', () => {
    const flag: SettingDefinition = { ...base, type: 'boolean', default: false }
    expect(ok(flag, true)).toBe(true)
    fails(flag, 'true')
    fails(flag, 1)
  })
})

describe('select', () => {
  const select: SettingDefinition = { ...base, type: 'select', default: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }
  it('accepts only listed options', () => {
    expect(ok(select, 'b')).toBe('b')
    fails(select, 'c')
    fails(select, 1)
  })
})

describe('multiselect', () => {
  const multi: SettingDefinition = {
    ...base, type: 'multiselect', default: [], min: 1, max: 2,
    options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }],
  }
  it('checks options, duplicates, and count', () => {
    expect(ok(multi, ['a', 'c'])).toEqual(['a', 'c'])
    fails(multi, [])
    fails(multi, ['a', 'b', 'c'])
    fails(multi, ['a', 'a'])
    fails(multi, ['z'])
    fails(multi, 'a')
    fails(multi, [1])
  })
})

describe('time', () => {
  const time: SettingDefinition = { ...base, type: 'time', default: '08:00', min: '06:00', max: '20:00' }
  it('checks 24-hour HH:MM and range', () => {
    expect(ok(time, '08:30')).toBe('08:30')
    fails(time, '8:30')
    fails(time, '24:00')
    fails(time, '12:60')
    fails(time, '05:59')
    fails(time, '20:01')
    ok(time, '06:00')
    ok(time, '20:00')
  })
})

describe('secret', () => {
  const secret: SettingDefinition = { ...base, type: 'secret' }
  it('is a non-empty string within the limit', () => {
    expect(ok(secret, ' sk-123 ')).toBe('sk-123')
    fails(secret, '  ')
    fails(secret, 'x'.repeat(4_097))
    ok(secret, 'x'.repeat(4_096))
    fails({ ...secret, maxLength: 3 } as SettingDefinition, 'abcd')
    fails(secret, 5)
  })
})

describe('validate hook', () => {
  it('runs after the built-in checks on the normalized value and its message is returned', () => {
    const seen: string[] = []
    const text: SettingDefinition = {
      ...base, type: 'text', default: '',
      validate: value => { seen.push(value); return value === 'bad' ? 'Nilai ini tidak boleh dipakai.' : null },
    }
    expect(ok(text, ' good ')).toBe('good')
    expect(fails(text, ' bad ')).toBe('Nilai ini tidak boleh dipakai.')
    fails(text, 5)
    expect(seen).toEqual(['good', 'bad'])
  })
})
