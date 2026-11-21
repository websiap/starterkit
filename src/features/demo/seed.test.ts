import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { seedDemo, type Send } from './seed'
import type { BusinessKey } from './catalog'

async function signedIn(): Promise<Send> {
  const { cookie } = await bootstrapAdmin()
  return async (path, method = 'GET', body) => {
    const response = await call(path, { method, cookie, ...(body === undefined ? {} : { body }) })
    return { status: response.status, body: await response.json() }
  }
}

type TrialBalance = { rows: { debit: number; credit: number }[] }
type Valuation = { value: number; ledger: number; groups: { value: number; ledger: number }[] }

describe('demo seed', () => {
  for (const business of ['dagang', 'jasa', 'manufaktur'] as BusinessKey[]) {
    it(`${business}: fills the books through the API, and they balance`, async () => {
      const send = await signedIn()
      const summary = await seedDemo(send, { business, months: 2, today: '2026-03-18', seed: 7 })
      expect(summary.from).toBe('2026-01-01')
      expect(summary.counts.faktur).toBeGreaterThan(5)
      expect(summary.counts['pembayaran diterima']).toBeGreaterThan(0)
      expect(summary.counts.biaya).toBeGreaterThan(5)
      expect(summary.counts.rekonsiliasi).toBe(1)

      const trial = (await send('/api/ledger/reports/trial-balance?from=2026-01-01&to=2026-03-18')).body as TrialBalance
      const debit = trial.rows.reduce((sum, row) => sum + row.debit, 0)
      expect(debit).toBeGreaterThan(0)
      expect(debit).toBe(trial.rows.reduce((sum, row) => sum + row.credit, 0))
      const opening = await send('/api/ledger/opening-balances')
      expect((opening.body as { lines: unknown[] }).lines.length).toBeGreaterThan(3)
      if (business !== 'jasa') {
        const valuation = (await send('/api/inventory/reports/valuation?date=2026-03-18')).body as Valuation
        expect(valuation.value).toBeGreaterThan(0)
        expect(valuation.groups.map((group) => group.value)).toEqual(valuation.groups.map((group) => group.ledger))
      }
      // A second run refuses: the books are set up.
      await expect(seedDemo(send, { business, months: 2, today: '2026-03-18', seed: 7 })).rejects.toThrow('sudah disiapkan')
    }, 120_000)
  }
})
