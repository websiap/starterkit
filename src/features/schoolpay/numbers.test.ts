import { describe, expect, it } from 'vitest'
import { formatProblem, periodOf, renderNumber } from './numbers'

describe('transaction number formats', () => {
  it('accepts formats with one sequence and safe characters', () => {
    expect(formatProblem('TRX/{YYYY}/{MM}/{NNNNNN}')).toBeNull()
    expect(formatProblem('KW-{YY}{NNNN}')).toBeNull()
    expect(formatProblem('TRX/{YYYY}')).toMatch(/nomor urut/)
    expect(formatProblem('{NNN}{NNN}')).toMatch(/nomor urut/)
    expect(formatProblem('TRX {NNNNNN}')).toMatch(/hanya huruf/)
    expect(formatProblem('{NN}')).toMatch(/4 sampai 40|nomor urut/)
  })

  it('renders the date parts and the zero-padded sequence', () => {
    expect(renderNumber('TRX/{YYYY}/{MM}/{NNNNNN}', '2026-12-04', 7)).toBe('TRX/2026/12/000007')
    expect(renderNumber('KW-{YY}{NNNN}', '2026-12-04', 12345)).toBe('KW-2612345')
  })

  it('restarts monthly with a month, yearly with only a year, never without either', () => {
    expect(periodOf('TRX/{YYYY}/{MM}/{NNNNNN}', '2026-12-04')).toBe('2026-12')
    expect(periodOf('TRX/{YY}/{NNNNNN}', '2026-12-04')).toBe('2026')
    expect(periodOf('TRX-{NNNNNN}', '2026-12-04')).toBe('')
  })
})
