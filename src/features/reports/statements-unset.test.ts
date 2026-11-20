import { expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'

it('answers 409 until the books are set up', async () => {
  const { cookie } = await bootstrapAdmin()
  expect((await call('/api/reports/profit-loss?from=2026-01-01&to=2026-01-31', { cookie })).status).toBe(409)
  expect((await call('/api/reports/balance-sheet?from=2026-01-01&to=2026-01-31', { cookie })).status).toBe(409)
  expect((await call('/api/reports/cash-flow?from=2026-01-01&to=2026-01-31', { cookie })).status).toBe(409)
  expect((await call('/api/reports/profit-loss?from=2026-01-01&to=2026-01-31')).status).toBe(401)
})
