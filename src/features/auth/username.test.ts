import { describe, expect, it } from 'vitest'
import { LOGIN, NORMALIZE_USERNAME } from '@/app.config'
import { loginValue } from '@/features/auth/server'

// ProjectConfig `username.normalize`: a phone number typed in any common way becomes the stored digits.
const phone = (typed: string) => /^[\d\s()+.-]+$/.test(typed) ? typed.replace(/\D/g, '').replace(/^0/, '62') : typed

describe.skipIf(LOGIN === 'email')('ProjectConfig username.normalize', () => {
  it('runs before the username check', () => {
    expect(loginValue('0812-3456 7890', phone)).toBe('6281234567890')
    expect(loginValue('+62 812 3456 7890', phone)).toBe('6281234567890')
    expect(loginValue('Kasir_1', phone)).toBe('kasir_1')
  })

  it('cannot make an invalid username valid', () => {
    expect(loginValue('+62 8!', phone)).toBeNull()
    expect(loginValue(' ', () => '')).toBeNull()
    expect(loginValue('ok', () => 'not valid')).toBeNull()
    expect(loginValue('1'.repeat(81), () => 'kasir')).toBeNull()
    expect(loginValue(42, () => 'kasir')).toBeNull()
  })

  it.skipIf(NORMALIZE_USERNAME !== undefined)('leaves the username as typed by default', () => {
    expect(loginValue('0812 3456 7890')).toBeNull()
    expect(loginValue('Kasir_1')).toBe('kasir_1')
  })
})
