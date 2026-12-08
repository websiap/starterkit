import { sha256Hex } from '@/features/mcp/tokens'
import { decryptSecret, encryptSecret } from '@/features/settings/crypto'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { TOKEN_TOUCH_INTERVAL, type AccountInput, type AccountPatch, type AccountRow, type CreatedToken, type GoogleCredentials, type Overview, type TokenInput, type TokenPatch, type TokenRow } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type AccountRecord = Omit<AccountRow, 'is_default'> & { is_default: number }
type TokenRecord = Omit<TokenRow, 'active'> & { active: number }
type StoredCredentials = Omit<GoogleCredentials, 'private_key'> & { key_id: string; private_key_enc: string }
export type AccountAccess = { accountId: number; keyId: string; credentials: GoogleCredentials }
export type TokenAccess = AccountAccess & { tokenId: number; lastUsedAt: number | null }

const ACCOUNT_COLUMNS = `a.id, a.name, a.client_email, a.project_id, a.is_default, a.created_at, a.updated_at,
  (SELECT COUNT(*) FROM sheetapi_tokens t WHERE t.account_id = a.id) AS token_count`
const ACCOUNT_TABLE = 'sheetapi_accounts a'
const ACCOUNTS = `SELECT ${ACCOUNT_COLUMNS} FROM ${ACCOUNT_TABLE}`
const TOKEN_COLUMNS = 't.id, t.name, t.account_id, a.name AS account_name, t.token_prefix, t.active, t.last_used_at, t.created_at'
const TOKEN_TABLE = 'sheetapi_tokens t JOIN sheetapi_accounts a ON a.id = t.account_id'
const TOKENS = `SELECT ${TOKEN_COLUMNS} FROM ${TOKEN_TABLE}`
const ACCOUNT_LIST: ListSpec = { search: 'a.name', sort: { id: 'a.id', name: 'a.name COLLATE NOCASE' }, defaultSort: 'id', tieBreaker: 'a.id', facets: {} }
const TOKEN_LIST: ListSpec = { search: 't.name', sort: { id: 't.id', name: 't.name COLLATE NOCASE' }, defaultSort: 'id', tieBreaker: 't.id', facets: {} }
const TOKEN_FORMAT = /^shapi_[A-Za-z0-9_-]{43}$/

export function listAccounts(sql: SqlStorage): AccountRow[] {
  return sql.exec<AccountRecord>(`${ACCOUNTS} ORDER BY a.id`).toArray().map(row => ({ ...row, is_default: !!row.is_default }))
}

export function accountsPage(sql: SqlStorage, query: string) {
  const { items, total } = listPage<AccountRecord>(sql, ACCOUNT_TABLE, ACCOUNT_COLUMNS, ACCOUNT_LIST, parseListQuery(new URLSearchParams(query), ACCOUNT_LIST))
  return { total, items: items.map(row => ({ ...row, is_default: !!row.is_default })) }
}

export function overview(sql: SqlStorage): Omit<Overview, 'base_url'> {
  const { accounts } = sql.exec<{ accounts: number }>('SELECT COUNT(*) AS accounts FROM sheetapi_accounts').one()
  const { tokens, active_tokens } = sql.exec<{ tokens: number; active_tokens: number }>('SELECT COUNT(*) AS tokens, COUNT(*) FILTER (WHERE active = 1) AS active_tokens FROM sheetapi_tokens').one()
  const row = sql.exec<AccountRecord>(`${ACCOUNTS} WHERE a.is_default = 1`).toArray()[0]
  return { accounts, tokens, active_tokens, default_account: row ? { ...row, is_default: true } : null, tz_offset: getSetting(sql, 'sheetapi.tzOffset') }
}

export function getAccount(sql: SqlStorage, id: number): AccountRow | null {
  const row = sql.exec<AccountRecord>(`${ACCOUNTS} WHERE a.id = ?`, id).toArray()[0]
  return row ? { ...row, is_default: !!row.is_default } : null
}

async function sealCredentials(key: unknown, credentials: GoogleCredentials) {
  const keyId = crypto.randomUUID()
  const encrypted = await encryptSecret(key, `sheetapi.account.${keyId}`, credentials.private_key)
  return { keyId, encrypted }
}

async function openCredentials(key: unknown, row: StoredCredentials): Promise<GoogleCredentials> {
  return {
    client_email: row.client_email,
    project_id: row.project_id,
    private_key: await decryptSecret(key, `sheetapi.account.${row.key_id}`, row.private_key_enc),
  }
}

export async function createAccount(sql: SqlStorage, key: unknown, { name, credentials }: AccountInput): Promise<AccountRow> {
  const { keyId, encrypted } = await sealCredentials(key, credentials)
  // The insert selects the default and returns its id in the same statement.
  const { id } = sql.exec<{ id: number }>(`INSERT INTO sheetapi_accounts (name, client_email, project_id, key_id, private_key_enc, is_default)
    VALUES (?, ?, ?, ?, ?, NOT EXISTS (SELECT 1 FROM sheetapi_accounts)) RETURNING id`,
    name, credentials.client_email, credentials.project_id, keyId, encrypted).one()
  return getAccount(sql, id)!
}

export async function updateAccount(storage: Storage, key: unknown, id: number, patch: AccountPatch): Promise<AccountRow | null> {
  const credentials = patch.credentials
  const sealed = credentials ? await sealCredentials(key, credentials) : null
  const { sql } = storage
  return storage.transactionSync(() => {
    if (!sql.exec('SELECT 1 FROM sheetapi_accounts WHERE id = ?', id).toArray().length) return null
    if (patch.is_default) sql.exec('UPDATE sheetapi_accounts SET is_default = 0, updated_at = unixepoch() WHERE is_default = 1 AND id <> ?', id)
    sql.exec(`UPDATE sheetapi_accounts SET name = COALESCE(?, name), client_email = COALESCE(?, client_email),
      project_id = COALESCE(?, project_id), key_id = COALESCE(?, key_id), private_key_enc = COALESCE(?, private_key_enc),
      is_default = COALESCE(?, is_default), updated_at = unixepoch() WHERE id = ?`,
      patch.name ?? null, credentials?.client_email ?? null, credentials?.project_id ?? null,
      sealed?.keyId ?? null, sealed?.encrypted ?? null, patch.is_default ? 1 : null, id)
    return getAccount(sql, id)
  })
}

export function deleteAccount(storage: Storage, id: number): 'deleted' | 'missing' | 'in-use' {
  const { sql } = storage
  return storage.transactionSync(() => {
    if (sql.exec('SELECT 1 FROM sheetapi_tokens WHERE account_id = ? LIMIT 1', id).toArray().length) return 'in-use'
    const deleted = sql.exec<{ is_default: number }>('DELETE FROM sheetapi_accounts WHERE id = ? RETURNING is_default', id).toArray()[0]
    if (!deleted) return 'missing'
    if (deleted.is_default) sql.exec('UPDATE sheetapi_accounts SET is_default = 1, updated_at = unixepoch() WHERE id = (SELECT MIN(id) FROM sheetapi_accounts)')
    return 'deleted'
  })
}

/** Internal only: dashboard Google calls and public docs need credentials, not the account-list projection. */
export async function accountAccess(sql: SqlStorage, key: unknown, id?: number): Promise<AccountAccess | null> {
  const row = sql.exec<StoredCredentials & { id: number }>(`SELECT id, client_email, project_id, key_id, private_key_enc
    FROM sheetapi_accounts WHERE ${id === undefined ? 'is_default = 1' : 'id = ?'}`, ...(id === undefined ? [] : [id])).toArray()[0]
  return row ? { accountId: row.id, keyId: row.key_id, credentials: await openCredentials(key, row) } : null
}

export function listTokens(sql: SqlStorage, query = '') {
  const { items, total } = listPage<TokenRecord>(sql, TOKEN_TABLE, TOKEN_COLUMNS, TOKEN_LIST, parseListQuery(new URLSearchParams(query), TOKEN_LIST))
  return { total, items: items.map(row => ({ ...row, active: !!row.active })) }
}

function getToken(sql: SqlStorage, id: number): TokenRow {
  const row = sql.exec<TokenRecord>(`${TOKENS} WHERE t.id = ?`, id).one()
  return { ...row, active: !!row.active }
}

export async function createToken(sql: SqlStorage, { name, account_id }: TokenInput): Promise<CreatedToken | null> {
  const random = crypto.getRandomValues(new Uint8Array(32))
  const plaintext = `shapi_${btoa(String.fromCharCode(...random)).replaceAll('+', '-').replaceAll('/', '_').slice(0, -1)}`
  const hash = await sha256Hex(plaintext)
  const row = sql.exec<{ id: number }>(`INSERT INTO sheetapi_tokens (account_id, name, token_hash, token_prefix)
    SELECT id, ?, ?, ? FROM sheetapi_accounts WHERE id = ? RETURNING id`,
    name, hash, plaintext.slice(0, 12), account_id).toArray()[0]
  return row ? { token: getToken(sql, row.id), plaintext } : null
}

export function updateToken(sql: SqlStorage, id: number, patch: TokenPatch): TokenRow | null {
  const account = patch.account_id ?? null
  const row = sql.exec<{ id: number }>(`UPDATE sheetapi_tokens SET name = COALESCE(?, name), account_id = COALESCE(?, account_id),
    active = COALESCE(?, active) WHERE id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM sheetapi_accounts WHERE id = ?)) RETURNING id`,
    patch.name ?? null, account, patch.active === undefined ? null : Number(patch.active), id, account, account).toArray()[0]
  return row ? getToken(sql, row.id) : null
}

export function deleteToken(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM sheetapi_tokens WHERE id = ? RETURNING id', id).toArray().length !== 0
}

export async function resolveToken(sql: SqlStorage, key: unknown, plaintext: string): Promise<TokenAccess | null> {
  if (!TOKEN_FORMAT.test(plaintext)) return null
  const hash = await sha256Hex(plaintext)
  const row = sql.exec<StoredCredentials & { token_id: number; account_id: number; last_used_at: number | null }>(`
    SELECT t.id AS token_id, t.account_id, t.last_used_at, a.client_email, a.project_id, a.key_id, a.private_key_enc
    FROM sheetapi_tokens t JOIN sheetapi_accounts a ON a.id = t.account_id WHERE t.token_hash = ? AND t.active = 1`, hash).toArray()[0]
  return row ? {
    tokenId: row.token_id, accountId: row.account_id, keyId: row.key_id,
    lastUsedAt: row.last_used_at, credentials: await openCredentials(key, row),
  } : null
}

export function touchToken(sql: SqlStorage, id: number): void {
  sql.exec(`UPDATE sheetapi_tokens SET last_used_at = unixepoch() WHERE id = ? AND active = 1
    AND (last_used_at IS NULL OR last_used_at <= unixepoch() - ?)`, id, TOKEN_TOUCH_INTERVAL)
}
