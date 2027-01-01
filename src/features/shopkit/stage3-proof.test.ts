// Paket B Stage 3 (16n Part 2): Full stage proof — upgrade from 0.4.0 (0055-0058), off parity,
// TC-62 HTTP permission matrix, backup/restore holding all 11 Stage 3 tables, exports with formula escaping
// and bank privacy, Komisi Dicairkan email (with/without tax, none on cancel/dup/refused/deleted), and TC-63 deletion hygiene.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { putSetting } from '@/features/settings/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { adjustCommission } from './commissions'
import { readyStore } from './order.sample'
import { createPayoutBatch } from './payouts'
import plugin from './plugin'
import { inMain } from './po.sample'

const STAGE3_MIGS = new Set([
  'shopkit_0055_affiliates',
  'shopkit_0056_order_affiliates',
  'shopkit_0057_commissions',
  'shopkit_0058_affiliate_payouts',
])

const STAGE3_TABLES = [
  'shopkit_affiliate_terms',
  'shopkit_affiliates',
  'shopkit_affiliate_agreements',
  'shopkit_affiliate_retired_codes',
  'shopkit_order_affiliates',
  'shopkit_commissions',
  'shopkit_commission_entries',
  'shopkit_commission_counts',
  'shopkit_affiliate_balances',
  'shopkit_commission_jobs',
  'shopkit_affiliate_payouts',
] as const

const TERMS = 'Syarat afiliasi versi 1.'
const DEFAULT_AFF = {
  enabled: true,
  queryCode: 'affiliate',
  separator: '-' as const,
  name: 'Program Afiliasi',
  days: 30,
  rate: 10,
  countReseller: false,
  minPayout: 50_000,
  payoutDay: 25,
  payoutMode: 'both' as const,
  signupOpen: true,
  autoApprove: true,
  terms: TERMS,
}

let admin = ''

const adminCall = (path: string, method = 'GET', body?: unknown, cookie = admin) =>
  call(`/api/admin/shopkit/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })

const joinAff = async (name: string, email: string, phone: string, payoutMethod: 'bank' | 'balance' = 'bank', bankNumber = '1234567890') => {
  const su = await call('/api/shopkit/account/signup', {
    method: 'POST',
    body: { name, email, password: 'Password123!', phone },
  })
  expect(su.status).toBe(201)
  const cookie = su.headers.get('Set-Cookie')!.split(';')[0]!
  const j = await call('/api/shopkit/affiliate/join', {
    method: 'POST',
    cookie,
    body: {
      payoutMethod,
      bankName: payoutMethod === 'bank' ? 'BCA' : '',
      bankNumber: payoutMethod === 'bank' ? bankNumber : '',
      bankOwner: payoutMethod === 'bank' ? name : '',
      agreed: true,
      termsVersion: 1,
    },
  })
  expect(j.status).toBe(200)
  const data = await j.json<{ id: number; code: string }>()
  return { id: data.id, code: data.code, cookie }
}

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  await readyStore(admin, 500)
})

describe('16n part 2: upgrade from 0.4.0, off parity, backup/restore', () => {
  it('upgrades a 0.4.0 database (up to 0054) cleanly through 0055-0058 with zero data loss and holds all 11 tables in backups', async () => {
    const rowless = new Set(plugin.rowlessTables ?? [])
    for (const t of STAGE3_TABLES) expect(rowless.has(t), `${t} must not be rowless`).toBe(false)

    const migs040 = migrations.filter((m) => !STAGE3_MIGS.has(m.name))
    const t0 = Date.parse('2026-12-20T03:00:00Z')
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      applyMigrations(storage, migs040)
      storage.sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-040', 'Budi', 'Lama', 'budi@040.test', '0812', 0, 'login', ?, ?)", t0, t0)
      storage.sql.exec(
        `INSERT INTO shopkit_orders (id, number, secret, customer_id, source, email, name, phone, district, region_label, address, postal_code,
          pickup, shipping_name, shipping_estimate, shipping_cost, grams, payment_method, unique_code, subtotal, discount, total,
          payment_status, shipping_status, stock_status, paid_at, created_at, updated_at)
         VALUES (1, 'U40-1', 'sec1', 1, 'store', 'budi@040.test', 'Budi Lama', '0812', '35.78.01', 'Surabaya', 'Jl. A', '60222',
          0, 'JNE', '', 10000, 200, 'transfer', 0, 50000, 0, 60000, 'paid', 'delivered', 'reduced', ?, ?, ?)`,
        t0, t0, t0,
      )
      const beforeCust = storage.sql.exec('SELECT * FROM shopkit_customers WHERE id = 1').one()
      const beforeOrd = storage.sql.exec('SELECT * FROM shopkit_orders WHERE id = 1').one()

      applyMigrations(storage)
      expect(storage.sql.exec('SELECT * FROM shopkit_customers WHERE id = 1').one()).toEqual(beforeCust)
      expect(storage.sql.exec('SELECT * FROM shopkit_orders WHERE id = 1').one()).toEqual(beforeOrd)
      for (const t of STAGE3_TABLES) {
        const exists = storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t).toArray().length
        expect(exists, `table ${t} missing`).toBe(1)
      }
      const dump = [...dumpChunks(storage.sql, { appName: 'Shopkit', username: 'admin', now: new Date(t0), mode: 'full' })].join('')
      for (const t of STAGE3_TABLES) expect(dump, `backup missing ${t}`).toContain(t)
    })
  })

  it('off parity: hides affiliate script, email templates, and exports while program is off', async () => {
    const home = await (await call('/')).text()
    expect(home).not.toContain('shopkit.afiliasi')

    const tpls = await (await adminCall('email-templates')).json<{ templates: { key: string }[] }>()
    for (const k of ['affiliate_approved', 'affiliate_rejected', 'affiliate_paid', 'staff_affiliate_application']) {
      expect(tpls.templates.some((t) => t.key === k)).toBe(false)
    }

    expect((await adminCall('export/affiliate_transactions?format=csv')).status).toBe(404)
    expect((await adminCall('export/affiliate_payouts?format=csv')).status).toBe(404)
  })
})

describe('16n part 2: exports, Komisi Dicairkan email, TC-62 matrix & TC-63 deletion hygiene', () => {
  it('exports Transaksi Afiliasi & Pencairan with formula escaping, tax columns, Penyesuaian, and bank privacy', async () => {
    await adminCall('balance', 'PUT', { enabled: true, months: 12 })
    await adminCall('affiliate', 'PUT', DEFAULT_AFF)
    const rina = await joinAff('Rina Exp', 'rina-exp@example.com', '081211111111', 'bank', '5566778899')

    await inMain((sql) => {
      // Formula-injection attempt in reason must be prefixed with `'` in CSV/XLSX
      adjustCommission(sql, rina.id, 1, { delta: 100_000, reason: '=SUM(1+1) bonus', seenBalance: 0 }, Date.parse('2026-12-15T03:00:00Z'))
      const s = { sql, transactionSync: <T,>(f: () => T) => f() }
      createPayoutBatch(s, 1, {
        items: [{ affiliateId: rina.id, seenAmount: 100_000, taxAmount: 10_000, seenMethod: 'bank', seenBankName: 'BCA', seenBankNumber: '5566778899', seenBankOwner: 'Rina Exp' }],
        paidDate: '2027-01-01',
        note: '@cmd note',
        idempotencyKey: 'exp-pay-1',
      }, Date.parse('2027-01-01T03:00:00Z'))
    })

    // Setup staff permissions
    const cNone = await accountSession(admin, 'expnone', 'admin')
    const cExpView = await accountSession(admin, 'expview', 'admin')
    const cExpPay = await accountSession(admin, 'exppay', 'admin')
    const staff = await (await adminCall('staff')).json<{ id: number; username: string }[]>()
    const idOf = (u: string) => staff.find((s) => s.username === u)!.id
    await adminCall(`staff/${idOf('expnone')}`, 'PUT', { full: false, permissions: ['data.export'] })
    await adminCall(`staff/${idOf('expview')}`, 'PUT', { full: false, permissions: ['data.export', 'affiliate.view'] })
    await adminCall(`staff/${idOf('exppay')}`, 'PUT', { full: false, permissions: ['data.export', 'affiliate.payout'] })

    // Anonymous & missing affiliate.view -> refused
    expect((await call('/api/admin/shopkit/export/affiliate_transactions?format=csv')).status).toBe(401)
    expect((await call('/api/admin/shopkit/export/affiliate_payouts?format=csv')).status).toBe(401)
    expect((await adminCall('export/affiliate_transactions?format=csv', 'GET', undefined, cNone)).status).toBe(403)
    expect((await adminCall('export/affiliate_payouts?format=csv', 'GET', undefined, cNone)).status).toBe(403)

    // Transaksi Afiliasi CSV includes Penyesuaian and defuses formula
    const txRes = await adminCall('export/affiliate_transactions?format=csv', 'GET', undefined, cExpView)
    expect(txRes.status).toBe(200)
    const txCsv = await txRes.text()
    expect(txCsv).toContain('Penyesuaian')
    expect(txCsv).toContain("'=SUM(1+1) bonus")
    expect(txCsv).toContain('Pencairan')

    // R2: Pencairan Afiliasi requires affiliate.payout (plus data.export); affiliate.view alone is refused (403)
    expect((await adminCall('export/affiliate_payouts?format=csv', 'GET', undefined, cExpView)).status).toBe(403)
    expect((await adminCall('export/affiliate_payouts?format=xlsx', 'GET', undefined, cExpView)).status).toBe(403)

    // Pencairan CSV with affiliate.payout: full bank account & owner, tax columns, formula defused
    const payFullCsv = await (await adminCall('export/affiliate_payouts?format=csv', 'GET', undefined, cExpPay)).text()
    expect(payFullCsv).toContain('Komisi;Potongan Pajak;Ditransfer')
    expect(payFullCsv).toContain('100000;10000;90000')
    expect(payFullCsv).toContain("'@cmd note")
    expect(payFullCsv).toContain('5566778899')
    expect(payFullCsv).toContain('Rina Exp')

    // XLSX also succeeds
    expect((await adminCall('export/affiliate_transactions?format=xlsx', 'GET', undefined, cExpView)).status).toBe(200)
    expect((await adminCall('export/affiliate_payouts?format=xlsx', 'GET', undefined, cExpPay)).status).toBe(200)
  })

  it('queues Komisi Dicairkan email once per payout (tax split / plain / Saldo), none on dup/cancel/deleted, and cleans all PII on delete (TC-63)', async () => {
    await inMain((sql) => {
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) {
        putSetting(sql, key, value, null)
      }
      putSetting(sql, 'shopkit.affiliateOrigin', 'https://toko.test', 1)
    })
    await adminCall('balance', 'PUT', { enabled: true, months: 12 })
    await adminCall('affiliate', 'PUT', DEFAULT_AFF)

    const rina = await joinAff('Rina Mail', 'rina-mail@example.com', '081233334444', 'bank', '1122334455')
    const budi = await joinAff('Budi Saldo', 'budi-mail@example.com', '081255556666', 'balance')
    await inMain((sql) => {
      adjustCommission(sql, rina.id, 1, { delta: 100_000, reason: 'Komisi Desember', seenBalance: 0 }, Date.parse('2026-12-10T03:00:00Z'))
      adjustCommission(sql, budi.id, 1, { delta: 60_000, reason: 'Komisi Desember', seenBalance: 0 }, Date.parse('2026-12-10T03:00:00Z'))
    })

    // R1: ensure no alarm is set before payout so we prove the route triggers mailDeliverSoon + alarm scheduling
    await inMain((_sql, storage) => storage.deleteAlarm())
    expect(await inMain((_sql, storage) => storage.getAlarm())).toBeNull()

    // Payout Rina (with tax 10k) and Budi (Saldo)
    const payRes = await adminCall('affiliate-payouts', 'POST', {
      items: [
        { affiliateId: rina.id, seenAmount: 100_000, taxAmount: 10_000, seenMethod: 'bank', seenBankName: 'BCA', seenBankNumber: '1122334455', seenBankOwner: 'Rina Mail' },
        { affiliateId: budi.id, seenAmount: 60_000, taxAmount: 0, seenMethod: 'balance' },
      ],
      paidDate: '2027-01-01',
      note: 'Transfer pribadi Rina Mail',
      idempotencyKey: 'mail-batch-1',
    })
    expect(payRes.status).toBe(200)
    const payData = await payRes.json<{ results: { affiliateId: number; payoutId: number; ok: boolean }[] }>()
    const rinaPayoutId = payData.results.find((r) => r.affiliateId === rina.id)!.payoutId

    // R1: wait briefly for waitUntil(mailDeliverSoon) — mails must have been tried OR alarm scheduled for retry
    let delivered = false
    for (let i = 0; i < 40; i++) {
      const state = await inMain(async (sql, storage) => ({
        attempts: sql.exec<{ attempts: number }>("SELECT attempts FROM mail_outbox WHERE ref LIKE '%affiliate_paid%'").toArray().map((r) => r.attempts),
        alarm: await storage.getAlarm(),
      }))
      if (state.attempts.length === 2 && (state.attempts.every((a) => a > 0) || state.alarm !== null)) {
        delivered = true
        break
      }
      await new Promise((r) => setTimeout(r, 25))
    }
    expect(delivered, 'R1: affiliate_paid mail must be tried or alarm scheduled after POST /affiliate-payouts').toBe(true)

    // Repeat same idempotencyKey -> NO second email!
    await adminCall('affiliate-payouts', 'POST', {
      items: [{ affiliateId: rina.id, seenAmount: 100_000, taxAmount: 10_000, seenMethod: 'bank', seenBankName: 'BCA', seenBankNumber: '1122334455', seenBankOwner: 'Rina Mail' }],
      paidDate: '2027-01-01',
      note: 'Ulang',
      idempotencyKey: 'mail-batch-1',
    })

    const mails = await inMain((sql) =>
      sql.exec<{ to_address: string; subject: string; text_body: string }>(
        "SELECT to_address, subject, text_body FROM mail_outbox WHERE ref LIKE '%affiliate_paid%' ORDER BY id ASC",
      ).toArray(),
    )
    expect(mails).toHaveLength(2)
    // Rina: 3 amounts + masked bank (no full number)
    expect(mails[0]!.to_address).toBe('rina-mail@example.com')
    expect(mails[0]!.text_body).toContain('Komisi: Rp100.000')
    expect(mails[0]!.text_body).toContain('Potongan pajak: Rp10.000')
    expect(mails[0]!.text_body).toContain('Ditransfer: Rp90.000')
    expect(mails[0]!.text_body).toContain('4455')
    expect(mails[0]!.text_body).not.toContain('1122334455')
    // Budi: plain amount + Saldo toko
    expect(mails[1]!.to_address).toBe('budi-mail@example.com')
    expect(mails[1]!.text_body).toContain('Jumlah: Rp60.000')
    expect(mails[1]!.text_body).not.toContain('Potongan pajak')
    expect(mails[1]!.text_body).toContain('Saldo toko')

    // Batalkan Pencairan sends NO email (count stays 2)
    expect((await adminCall(`affiliate-payouts/${rinaPayoutId}/cancel`, 'POST', { reason: 'Batal uji Rina Mail' })).status).toBe(200)
    expect(await inMain((sql) => sql.exec<{ n: number }>("SELECT count(*) AS n FROM mail_outbox WHERE ref LIKE '%affiliate_paid%'").one().n)).toBe(2)

    // TC-63: zero out Rina's commission balance, delete customer -> zero PII in ALL affiliate tables
    await inMain((sql) => adjustCommission(sql, rina.id, 1, { delta: -100_000, reason: 'Dilunasi manual', seenBalance: 100_000 }, Date.parse('2027-01-01T04:00:00Z')))
    const rinaCust = await inMain((sql) => sql.exec<{ code: string }>('SELECT c.code FROM shopkit_customers c JOIN shopkit_affiliates a ON a.customer_id = c.id WHERE a.id = ?', rina.id).one().code)
    expect((await adminCall(`customers/${rinaCust}`, 'DELETE')).status).toBe(200)

    const piiLeft = await inMain((sql) => ({
      aff: sql.exec('SELECT bank_name, bank_number, bank_owner, reason, customer_id FROM shopkit_affiliates WHERE id = ?', rina.id).one(),
      agreements: sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_affiliate_agreements WHERE affiliate_id = ?', rina.id).one().n,
      payout: sql.exec('SELECT bank_name, bank_number, bank_owner, note, cancel_reason FROM shopkit_affiliate_payouts WHERE id = ?', rinaPayoutId).one(),
      ledgerReasons: sql.exec<{ reason: string }>("SELECT reason FROM shopkit_commission_entries WHERE affiliate_id = ? AND kind IN ('payout', 'payout_cancel')", rina.id).toArray(),
    }))
    expect(piiLeft.aff).toEqual({ bank_name: null, bank_number: null, bank_owner: null, reason: '', customer_id: null })
    expect(piiLeft.agreements).toBe(0)
    expect(piiLeft.payout).toEqual({ bank_name: null, bank_number: null, bank_owner: null, note: '', cancel_reason: null })
    expect(piiLeft.ledgerReasons.every((r) => r.reason === '')).toBe(true)
  })

  it('TC-62: refuses every Stage 3 route for anonymous callers and staff without the required permission', async () => {
    await adminCall('affiliate', 'PUT', DEFAULT_AFF)
    const cNone = await accountSession(admin, 's3none', 'admin')
    const staff = await (await adminCall('staff')).json<{ id: number; username: string }[]>()
    await adminCall(`staff/${staff.find((s) => s.username === 's3none')!.id}`, 'PUT', { full: false, permissions: [] })

    const checks: [string, string, unknown?][] = [
      ['GET', 'affiliate'],
      ['PUT', 'affiliate', DEFAULT_AFF],
      ['GET', 'affiliates'],
      ['POST', 'affiliates', { customerCode: 'C-X1234' }],
      ['GET', 'affiliates/1'],
      ['POST', 'affiliates/1', { action: 'approve' }],
      ['GET', 'affiliates/1/commissions'],
      ['POST', 'affiliates/1/commission', { delta: 1000, reason: 'Uji izin', seenBalance: 0 }],
      ['GET', 'commissions'],
      ['POST', 'commissions/1/refuse', { reason: 'Uji izin tolak' }],
      ['GET', 'affiliate-payouts'],
      ['GET', 'affiliate-payouts/preview'],
      ['POST', 'affiliate-payouts', { items: [], paidDate: '2027-01-01', note: '', idempotencyKey: 'perm-1' }],
      ['POST', 'affiliate-payouts/1/cancel', { reason: 'Uji izin batal' }],
      ['GET', 'customers/C-X1234/affiliate'],
      ['GET', 'export/affiliate_transactions?format=csv'],
      ['GET', 'export/affiliate_payouts?format=csv'],
    ]
    for (const [method, path, body] of checks) {
      expect((await call(`/api/admin/shopkit/${path}`, { method, ...(body === undefined ? {} : { body }) })).status, `anon ${method} ${path}`).toBe(401)
      expect((await adminCall(path, method, body, cNone)).status, `none ${method} ${path}`).toBe(403)
    }
    // Storefront affiliate endpoints refuse guests cleanly
    for (const path of ['commissions', 'adjustments', 'payouts']) {
      expect((await call(`/api/shopkit/affiliate/${path}`)).status, `guest ${path}`).toBe(404)
    }
  })
})
