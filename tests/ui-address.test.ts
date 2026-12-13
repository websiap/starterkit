import { describe, expect, it } from 'vitest'
import { addressed } from '@/app.config'

describe('addressed', () => {
  it('says Anda by default and kamu when the project asks', () => {
    expect(addressed(undefined, 'akun Anda', 'akunmu')).toBe('akun Anda')
    expect(addressed('Anda', 'akun Anda', 'akunmu')).toBe('akun Anda')
    expect(addressed('kamu', 'akun Anda', 'akunmu')).toBe('akunmu')
  })
})
