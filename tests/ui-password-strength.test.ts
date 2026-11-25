import { describe, expect, it } from 'vitest'
import { nameToken, passwordChecks, passwordStrength } from '@/ui/password-strength'

describe('passwordStrength', () => {
  it('is "too short" below the minimum, whatever the characters', () => {
    expect(passwordStrength('Ab1!xY9#', 12).score).toBe(0)
    expect(passwordStrength('', 12).label).toBe('Terlalu pendek')
  })

  it('rewards length and variety', () => {
    expect(passwordStrength('hutanbambuku', 12).score).toBe(1)
    expect(passwordStrength('hutan bambu di lereng', 12).score).toBe(3)
    expect(passwordStrength('Hutan bambu di lereng 7', 12).score).toBe(4)
  })

  it('lowers repeated characters, sequences, and common words', () => {
    expect(passwordStrength('aaaaaaaaaaaaaaaaaaaa', 12).score).toBe(2)
    expect(passwordStrength('Password1234567890xyz', 12).score).toBeLessThan(passwordStrength('Kerbau7 merumput sore', 12).score)
  })

  it('stays weak when it contains the login name, or the local part of an email', () => {
    expect(passwordStrength('Budi santoso di lereng 7', 12, 'budi').score).toBe(1)
    expect(passwordStrength('Budi santoso di lereng 7', 12, 'budi@example.com').score).toBe(1)
    expect(passwordStrength('Budi santoso di lereng 7', 12, 'andi').score).toBe(4)
  })
})

describe('passwordChecks', () => {
  it('requires the minimum length', () => {
    expect(passwordChecks('short', 12)).toEqual([{ label: 'Minimal 12 karakter', ok: false, required: true }])
    expect(passwordChecks('long enough!', 12)[0]?.ok).toBe(true)
  })

  it('advises against the login name only when one is known', () => {
    expect(passwordChecks('', 12, 'ab')).toHaveLength(1)
    const [, name] = passwordChecks('budi-rahasia-123', 12, 'Budi', 'nama pengguna')
    expect(name).toEqual({ label: 'Tidak memuat nama pengguna', ok: false, required: false })
    expect(passwordChecks('kopi pagi di teras', 12, 'budi')[1]?.ok).toBe(true)
    expect(passwordChecks('', 12, 'budi')[1]?.ok).toBe(false)
  })

  it('takes the local part of an email as the name', () => {
    expect(nameToken('Budi.S@example.com')).toBe('budi.s')
    expect(nameToken('  ')).toBe('')
  })
})
