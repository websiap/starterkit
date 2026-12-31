// Upgrade check: rewinds a fresh database to the exact schema of vaultkit/v0.6.0, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters even though mcp is disabled), and every vaultkit
// table with realistic encrypted rows made by app/crypto.ts, applies the migrations added for 0.6.1, and proves:
// 1. every old row stays intact (mcp_grants gains name = ''),
// 2. the same master password still signs in, refreshes its old token, syncs through the Bitwarden API, and decrypts
//    old folders and items back to their exact original text,
// 3. changing or resetting a starter account password does not touch the vault or its master password.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { hashPassword as hashAccountPassword } from '@/features/auth/server'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { call, cookieOf } from '../../../tests/helpers'
import { decryptText, encryptText, makeVaultKeys, openUserKey, vaultKey } from './app/crypto'
import { hashPassword as hashVaultPassword, randomToken, sha256Hex } from './crypto'
import { refresh, token } from './testing'

const NEW_MIGRATIONS = [
  'auth_0007_google_waiting',
  'mcp_0004_token_names',
] as const

const V060_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'vaultkit_0001_init',
  'vaultkit_0002_user_key_id',
  'vaultkit_0003_accounts',
  'vaultkit_0004_trash',
] as const

// Every data table in vaultkit, plus mcp_grants (altered by mcp_0004_token_names even though mcp is disabled) and
// vaultkit_refresh_tokens (short-lived, seeded to prove live client sessions survive the upgrade).
const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'vaultkit_accounts', orderBy: 'id' },
  { name: 'vaultkit_refresh_tokens', orderBy: 'token_hash' },
  { name: 'vaultkit_folders', orderBy: 'id' },
  { name: 'vaultkit_ciphers', orderBy: 'id' },
]

// Dummy values for tests only — never real passwords.
const OWNER_EMAIL = 'pemilik@vaultkit.test'
const OWNER_ACCOUNT_PASSWORD = 'uji-akun-pemilik-lama-2026'
const OWNER_NEW_ACCOUNT_PASSWORD = 'uji-akun-pemilik-baru-2026'
const OWNER_RESET_ACCOUNT_PASSWORD = 'uji-akun-pemilik-reset-2026'
const ADMIN_EMAIL = 'admin2@vaultkit.test'
const ADMIN_ACCOUNT_PASSWORD = 'uji-akun-admin-kedua-2026'
const MASTER_PASSWORD = 'uji kalimat sandi utama brankas 2026'
const ITERATIONS = 100_000

const PLAIN_FOLDER = 'Pekerjaan'
const PLAIN_LOGIN = {
  name: 'Portal Contoh',
  notes: 'Catatan terenkripsi sebelum pembaruan 0.6.1',
  username: 'budi@contoh.test',
  password: 'uji-sandi-situs-rahasia-123',
  uri: 'https://portal.contoh.test/masuk',
}
const PLAIN_TRASHED = {
  name: 'Catatan Lama di Sampah',
  notes: 'Masih tersimpan karena belum lewat 30 hari',
}

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const hasTable = (sql: SqlStorage, name: string) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length === 1

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const vaultkitTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'vaultkit_%' ORDER BY name")
    .toArray().map(row => row.name)

const serializeValue = (value: SqlStorageValue) =>
  value instanceof ArrayBuffer ? { blob: Array.from(new Uint8Array(value)) } : value

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()
    .map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)])))

type SyncBody = {
  folders: { id: string; name: string }[]
  ciphers: {
    id: string
    folderId: string | null
    deletedDate: string | null
    name: string
    notes: string
    login?: { username: string; password: string; uris: { uri: string }[] }
  }[]
}

describe('upgrade from vaultkit/v0.6.0 to 0.6.1', () => {
  it('keeps every row, unlocks, syncs, decrypts old items, and isolates account password changes from the vault', async () => {
    const keys = await makeVaultKeys(MASTER_PASSWORD, OWNER_EMAIL, ITERATIONS)
    const userKey = await vaultKey(await openUserKey(keys.key, MASTER_PASSWORD, OWNER_EMAIL, ITERATIONS))
    const serverVaultHash = await hashVaultPassword(keys.masterPasswordHash)
    const ownerAccountHash = await hashAccountPassword(OWNER_ACCOUNT_PASSWORD, env.AUTH_PEPPER)
    const adminAccountHash = await hashAccountPassword(ADMIN_ACCOUNT_PASSWORD, env.AUTH_PEPPER)

    const accountId = crypto.randomUUID()
    const stamp = crypto.randomUUID()
    const userKeyId = '0123456789abcdef0123456789abcdef'
    const folderId = crypto.randomUUID()
    const loginId = crypto.randomUUID()
    const trashedId = crypto.randomUUID()
    const rawRefreshToken = randomToken()
    const refreshHash = await sha256Hex(rawRefreshToken)

    const encFolderName = await encryptText(PLAIN_FOLDER, userKey)
    const loginCipherData = JSON.stringify({
      type: 1,
      name: await encryptText(PLAIN_LOGIN.name, userKey),
      notes: await encryptText(PLAIN_LOGIN.notes, userKey),
      favorite: true,
      reprompt: 0,
      login: {
        username: await encryptText(PLAIN_LOGIN.username, userKey),
        password: await encryptText(PLAIN_LOGIN.password, userKey),
        uris: [{ match: null, uri: await encryptText(PLAIN_LOGIN.uri, userKey) }],
      },
    })
    const trashedCipherData = JSON.stringify({
      type: 2,
      name: await encryptText(PLAIN_TRASHED.name, userKey),
      notes: await encryptText(PLAIN_TRASHED.notes, userKey),
      favorite: false,
      reprompt: 0,
      secureNote: { type: 0 },
    })

    const nowMs = Date.now()
    const iso = new Date(nowMs - 10 * 86_400_000).toISOString()
    const recentTrashIso = new Date(nowMs - 5 * 86_400_000).toISOString()
    const hash = (ch: string) => ch.repeat(64)

    const result = await runInDurableObject(database(env), (_, state) => {
      const storage = state.storage
      const sql = storage.sql

      // Rewind a fresh database to the exact schema created by vaultkit/v0.6.0.
      sql.exec('DROP TABLE auth_google_waiting')
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeNewState = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting'),
        mcpGrantHasName: columnNames(sql, 'mcp_grants').includes('name'),
      }
      const vaultkitTables = vaultkitTablesIn(sql)

      // Starter accounts (owner + second admin to test admin password reset later), settings, Google identity,
      // recovery code, verified email, brand asset, and an older MCP grant row.
      sql.exec(
        `INSERT INTO users (id, username, email, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'pemilik', ?, ?, 'admin', 0, 1, ?, 'Pemilik Brankas', '', 1, ''),
                (2, 'admin2', ?, ?, 'admin', 0, 1, ?, 'Admin Cadangan', '', 1, 'admin2@contoh.test')`,
        OWNER_EMAIL, ownerAccountHash, iso, ADMIN_EMAIL, adminAccountHash, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by) VALUES
         ('site.title', '"VaultKit Uji"', ?, 1),
         ('auth.publicSignup', 'false', ?, 1)`,
        iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-vault-1', 2)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), nowMs)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('admin2@contoh.test', 2, 1)")
      sql.exec(
        'INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo', 'image/png', new Uint8Array([137, 80, 78, 71]), 1,
      )
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://contoh.test/client', 'https://vaultkit.test/mcp', 'read', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('b'), hash('c'), nowMs, nowMs + 86_400_000, nowMs + 604_800_000, nowMs,
      )

      // Every vaultkit table, filled with realistic encrypted data.
      sql.exec(
        `INSERT INTO vaultkit_accounts (id, user_id, email, name, password_hash, key, private_key, public_key, kdf, kdf_iterations, kdf_memory, kdf_parallelism, security_stamp, revision_date, created_at, user_key_id, disabled_at)
         VALUES (?, 1, ?, ?, ?, ?, ?, ?, 0, ?, NULL, NULL, ?, ?, ?, ?, NULL)`,
        accountId, OWNER_EMAIL, OWNER_EMAIL, serverVaultHash, keys.key, keys.keys.encryptedPrivateKey, keys.keys.publicKey,
        ITERATIONS, stamp, iso, iso, userKeyId,
      )
      sql.exec(
        'INSERT INTO vaultkit_refresh_tokens (token_hash, account_id, expires_at) VALUES (?, ?, ?)',
        refreshHash, accountId, nowMs + 7 * 86_400_000,
      )
      sql.exec(
        'INSERT INTO vaultkit_folders (id, account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        folderId, accountId, encFolderName, iso, iso,
      )
      sql.exec(
        `INSERT INTO vaultkit_ciphers (id, account_id, folder_id, data, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL),
                (?, ?, NULL, ?, ?, ?, ?)`,
        loginId, accountId, folderId, loginCipherData, iso, iso,
        trashedId, accountId, trashedCipherData, iso, recentTrashIso, recentTrashIso,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))

      // Apply the new migrations from 0.6.0 -> 0.6.1, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const newTables = {
        auth_google_waiting: hasTable(sql, 'auth_google_waiting') ? readRows(sql, 'auth_google_waiting', 'email').length : -1,
      }

      return { beforeMigrations, beforeNewState, afterMigrations, vaultkitTables, before, after, newTables }
    })

    // Guard against forgetting a vaultkit table when a future migration adds one.
    expect(result.vaultkitTables).toEqual(
      SEEDED_TABLES.map(t => t.name).filter(name => name.startsWith('vaultkit_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V060_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V060_MIGRATIONS.length)
    expect(result.beforeNewState).toEqual({
      auth_google_waiting: false,
      mcpGrantHasName: false,
    })
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.newTables).toEqual({ auth_google_waiting: 0 })

    // Old refresh token still works after the upgrade.
    const refreshed = await refresh(rawRefreshToken)
    expect(refreshed.status).toBe(200)

    // Same master password still signs in through the Bitwarden API and returns the same wrapped key and KDF.
    const signIn = await token(OWNER_EMAIL, keys.masterPasswordHash)
    expect(signIn.status).toBe(200)
    const tokenBody = await signIn.json<{ access_token: string; Key: string; PrivateKey: string; KdfIterations: number }>()
    expect(tokenBody.Key).toBe(keys.key)
    expect(tokenBody.PrivateKey).toBe(keys.keys.encryptedPrivateKey)
    expect(tokenBody.KdfIterations).toBe(ITERATIONS)

    // Sync returns the old folder and both encrypted items (active + recent trashed).
    const syncRes = await call('/api/sync', { headers: { Authorization: `Bearer ${tokenBody.access_token}` } })
    expect(syncRes.status).toBe(200)
    const sync = await syncRes.json<SyncBody>()
    expect(sync.folders.map(f => f.id)).toEqual([folderId])
    expect(sync.ciphers.map(c => c.id).sort()).toEqual([loginId, trashedId].sort())

    // Old folder and old items decrypt back to their exact original text with the same master password.
    const reopened = await vaultKey(await openUserKey(tokenBody.Key, MASTER_PASSWORD, OWNER_EMAIL, tokenBody.KdfIterations))
    expect(await decryptText(sync.folders[0]!.name, reopened)).toBe(PLAIN_FOLDER)
    const loginItem = sync.ciphers.find(c => c.id === loginId)!
    expect(loginItem.folderId).toBe(folderId)
    expect(loginItem.deletedDate).toBeNull()
    expect(await decryptText(loginItem.name, reopened)).toBe(PLAIN_LOGIN.name)
    expect(await decryptText(loginItem.notes, reopened)).toBe(PLAIN_LOGIN.notes)
    expect(await decryptText(loginItem.login!.username, reopened)).toBe(PLAIN_LOGIN.username)
    expect(await decryptText(loginItem.login!.password, reopened)).toBe(PLAIN_LOGIN.password)
    expect(await decryptText(loginItem.login!.uris[0]!.uri, reopened)).toBe(PLAIN_LOGIN.uri)

    const trashedItem = sync.ciphers.find(c => c.id === trashedId)!
    expect(trashedItem.deletedDate).toBe(recentTrashIso)
    expect(await decryptText(trashedItem.name, reopened)).toBe(PLAIN_TRASHED.name)
    expect(await decryptText(trashedItem.notes, reopened)).toBe(PLAIN_TRASHED.notes)

    // Web login still sees the same vault stamp and items.
    const ownerLogin = await call('/api/auth/login', {
      method: 'POST',
      body: { username: OWNER_EMAIL, password: OWNER_ACCOUNT_PASSWORD },
    })
    expect(ownerLogin.status).toBe(200)
    const ownerCookie = cookieOf(ownerLogin)
    const webBefore = await (await call('/api/vaultkit/vault', { cookie: ownerCookie })).json<{ stamp: string; ciphers: unknown[]; folders: unknown[] }>()
    expect(webBefore.stamp).toBe(stamp)
    expect(webBefore.folders).toHaveLength(1)
    expect(webBefore.ciphers).toHaveLength(2)

    // Changing the starter account password does NOT touch the vault or its master password.
    const changed = await call('/api/auth/password', {
      method: 'POST',
      cookie: ownerCookie,
      body: { currentPassword: OWNER_ACCOUNT_PASSWORD, newPassword: OWNER_NEW_ACCOUNT_PASSWORD },
    })
    expect(changed.status).toBe(200)

    const vaultAfterChange = await runInDurableObject(database(env), (_, state) =>
      readRows(state.storage.sql, 'vaultkit_accounts', 'id'))
    expect(vaultAfterChange).toEqual(result.after.vaultkit_accounts)

    // Admin resetting another admin's account password requires the acting admin's own password (auth.confirmAdminChanges)
    // and still does NOT touch the target's vault or its master password.
    const admin2Login = await call('/api/auth/login', {
      method: 'POST',
      body: { username: ADMIN_EMAIL, password: ADMIN_ACCOUNT_PASSWORD },
    })
    expect(admin2Login.status).toBe(200)
    const admin2Cookie = cookieOf(admin2Login)

    const refusedReset = await call('/api/admin/users/1', {
      method: 'PUT',
      cookie: admin2Cookie,
      body: { password: OWNER_RESET_ACCOUNT_PASSWORD },
    })
    expect(refusedReset.status).toBe(400)

    const allowedReset = await call('/api/admin/users/1', {
      method: 'PUT',
      cookie: admin2Cookie,
      body: { password: OWNER_RESET_ACCOUNT_PASSWORD, current_password: ADMIN_ACCOUNT_PASSWORD },
    })
    expect(allowedReset.status).toBe(200)

    const vaultAfterReset = await runInDurableObject(database(env), (_, state) =>
      readRows(state.storage.sql, 'vaultkit_accounts', 'id'))
    expect(vaultAfterReset).toEqual(result.after.vaultkit_accounts)

    // After both account password changes, the same master password still signs in, syncs, and decrypts the old item.
    const signInAfter = await token(OWNER_EMAIL, keys.masterPasswordHash)
    expect(signInAfter.status).toBe(200)
    const afterToken = await signInAfter.json<{ access_token: string; Key: string; KdfIterations: number }>()
    const syncAfter = await (await call('/api/sync', { headers: { Authorization: `Bearer ${afterToken.access_token}` } })).json<SyncBody>()
    const keyAfter = await vaultKey(await openUserKey(afterToken.Key, MASTER_PASSWORD, OWNER_EMAIL, afterToken.KdfIterations))
    expect(await decryptText(syncAfter.ciphers.find(c => c.id === loginId)!.login!.password, keyAfter)).toBe(PLAIN_LOGIN.password)
  })
})
