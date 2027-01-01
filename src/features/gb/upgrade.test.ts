import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'

const NEW_SINCE_0_1_3 = [
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  'mcp_0004_token_names',
]

const V0_1_3_TABLES_TO_DROP = [
  'auth_google_waiting',
  'auth_verified_emails',
  'auth_recovery_codes',
  'auth_google_flows',
  'auth_google_identities',
  'backup_export_codes',
  'brand_assets',
  'mail_outbox',
  'mcp_native_clients',
  'mcp_codes',
  'mcp_consents',
  'mcp_refresh_tokens',
  'mcp_access_tokens',
  'mcp_grants',
]

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('database upgrade from qris-bridge/v0.1.3', () => {
  it('applies all starter migrations added since 0.1.3 without losing existing bridge data', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      for (const table of V0_1_3_TABLES_TO_DROP) sql.exec(`DROP TABLE IF EXISTS ${table}`)
      for (const col of ['profile_email', 'display_name_custom', 'avatar_url', 'display_name']) {
        sql.exec(`ALTER TABLE users DROP COLUMN ${col}`)
      }
      for (const name of NEW_SINCE_0_1_3) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      // Seed representative qris-bridge/v0.1.3 data.
      sql.exec("INSERT INTO users (username, password_hash, role) VALUES ('owner', 'hash-owner', 'admin')")
      sql.exec("INSERT INTO gb_merchants (id, name, active, api_key_hash, api_key_prefix, callback_url, created_at, updated_at) VALUES ('m-upgrade1', 'Toko Lama', 1, 'hash1', 'qb_live_1234', 'https://toko.example/cb', 1000, 1000)")
      sql.exec("UPDATE gb_connection SET qris_payload = '00020101', outlet_id = 'G123', outlet_name = 'Warung Lama', updated_at = 2000 WHERE id = 1")
      sql.exec("INSERT INTO gb_invoices (id, merchant_id, outlet_id, label, base_amount, unique_code, total, qr_payload, status, created_via, created_at, expires_at) VALUES ('inv-up001', 'm-upgrade1', 'G123', 'Kopi', 20000, 15, 20015, '00020102', 'paid', 'api', 3000, 4000)")
      sql.exec("INSERT INTO gb_callbacks (delivery_id, merchant_id, invoice_id, event, payload, attempts, delivered_at, last_status, created_at) VALUES ('dlv-up001', 'm-upgrade1', 'inv-up001', 'invoice.paid', '{}', 1, 3500, 200, 3100)")

      applyMigrations(storage)

      const applied = sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(r => r.name)
      const owner = sql.exec<{ username: string; role: string; display_name: string; profile_email: string }>("SELECT username, role, display_name, profile_email FROM users WHERE username = 'owner'").one()
      const merchant = sql.exec<{ id: string; name: string }>("SELECT id, name FROM gb_merchants WHERE id = 'm-upgrade1'").one()
      const connection = sql.exec<{ outlet_id: string; qris_payload: string }>('SELECT outlet_id, qris_payload FROM gb_connection WHERE id = 1').one()
      const invoice = sql.exec<{ id: string; total: number; status: string }>("SELECT id, total, status FROM gb_invoices WHERE id = 'inv-up001'").one()
      const callback = sql.exec<{ delivery_id: string; last_status: number }>("SELECT delivery_id, last_status FROM gb_callbacks WHERE delivery_id = 'dlv-up001'").one()
      const tables = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map(r => r.name)

      return { applied, owner, merchant, connection, invoice, callback, tables }
    })

    expect([...result.applied].sort()).toEqual(migrations.map(m => m.name).sort())
    expect(result.owner).toEqual({ username: 'owner', role: 'admin', display_name: '', profile_email: '' })
    expect(result.merchant).toEqual({ id: 'm-upgrade1', name: 'Toko Lama' })
    expect(result.connection).toEqual({ outlet_id: 'G123', qris_payload: '00020101' })
    expect(result.invoice).toEqual({ id: 'inv-up001', total: 20015, status: 'paid' })
    expect(result.callback).toEqual({ delivery_id: 'dlv-up001', last_status: 200 })
    for (const table of V0_1_3_TABLES_TO_DROP) {
      expect(result.tables).toContain(table)
    }
  })
})
