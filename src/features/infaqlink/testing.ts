import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { vi } from 'vitest'
import { DEFAULT_BRAND, type Brand } from './brand'
import { saveBrand, saveDuitku } from './config'
import { type TxRow, getTx } from './payments'
import type { Sql } from './sql'
import { call } from '../../../tests/helpers'

export const inDb = <R>(body: (sql: Sql, state: DurableObjectState) => R | Promise<R>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => body(state.storage.sql as unknown as Sql, state))

export const setBrand = (brand: Partial<Brand>) => inDb(sql => { saveBrand(sql, { ...DEFAULT_BRAND, ...brand }) })

/** Sandbox credentials and a fake Duitku that accepts every payment; returns the spy. Restore mocks after the test. */
export async function fakeDuitku() {
  await inDb(sql => saveDuitku(sql, env, { merchantCode: 'TEST01', apiKey: '0123456789abcdef', mode: 'sandbox', paymentMethod: 'SP' }))
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ statusCode: '00', reference: 'REF', qrString: 'QR' }))
}

export const pay = (body: Record<string, unknown>, ip?: string) =>
  call('/api/create-payment', { method: 'POST', body: { amount: 10000, flow: 'qris', ...body }, ...(ip ? { ip } : {}) })

/** Starts a payment and returns its stored row. */
export async function paid(body: Record<string, unknown>): Promise<TxRow> {
  const response = await pay(body)
  if (response.status !== 200) throw new Error(`create-payment: ${response.status} ${await response.text()}`)
  const { merchantOrderId } = await response.json<{ merchantOrderId: string }>()
  return (await inDb(sql => getTx(sql, merchantOrderId)))!
}
