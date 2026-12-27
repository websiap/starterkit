import { sha256Hex } from '@/features/mcp/tokens'
import { encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { getSecret, putSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { enablesWrites, operations, type ApiDetail, type ApiPatch, type ApiRow, type GoogleConnection, type GoogleStatus, type Operation, type Permissions } from './contract'
import { googleSetting } from './settings'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type ApiRecord = Omit<ApiRow, 'active' | 'public_read' | 'permissions'> & { active: number; public_read: number } & Record<`can_${Operation}`, number>
const columns = 'id, spreadsheet_id, name, active, public_read, can_read, can_search, can_create, can_update, can_delete, created_at, updated_at'
const list: ListSpec = { search: 'name', sort: { name: 'name COLLATE NOCASE', created_at: 'created_at' }, defaultSort: '-created_at', facets: {} }
const keyFormat = /^shapi_[A-Za-z0-9_-]{43}$/
const dayMs = 86_400_000
const usageDays = 30
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)
const firstDay = (now: number) => dayOf(now - (usageDays - 1) * dayMs)

function apiRow({ can_read, can_search, can_create, can_update, can_delete, active, public_read, ...row }: ApiRecord): ApiRow {
  return { ...row, active: !!active, public_read: !!public_read, permissions: { read: !!can_read, search: !!can_search, create: !!can_create, update: !!can_update, delete: !!can_delete } }
}

export function apiPage(sql: SqlStorage, query: string) {
  const { items, total } = listPage<ApiRecord>(sql, 'sheetapi_apis', columns, list, parseListQuery(new URLSearchParams(query), list))
  return { items: items.map(apiRow), total }
}

export function getApi(sql: SqlStorage, id: string): ApiRow | null {
  const row = sql.exec<ApiRecord>(`SELECT ${columns} FROM sheetapi_apis WHERE id = ?`, id).toArray()[0]
  return row ? apiRow(row) : null
}

export function getApiDetail(sql: SqlStorage, id: string, now = Date.now()): ApiDetail | null {
  const api = getApi(sql, id)
  if (!api) return null
  const counts = new Map(sql.exec<{ day_utc: string; request_count: number }>(
    'SELECT day_utc, request_count FROM sheetapi_usage_daily WHERE api_id = ? AND day_utc BETWEEN ? AND ?',
    id, firstDay(now), dayOf(now)).toArray().map(row => [row.day_utc, row.request_count]))
  return { api, usage: Array.from({ length: usageDays }, (_, index) => {
    const day = dayOf(now - (usageDays - 1 - index) * dayMs)
    return { day, count: counts.get(day) ?? 0 }
  }) }
}

export async function googleConnection(storage: Storage, env: Cloudflare.Env): Promise<GoogleConnection | null> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) return null
  const json = await getSecret(storage, env, googleSetting)
  return json === null ? null : JSON.parse(json) as GoogleConnection
}

export async function googleStatus(storage: Storage, env: Cloudflare.Env): Promise<GoogleStatus> {
  return { email: (await googleConnection(storage, env))?.credentials.client_email ?? null }
}

export async function saveGoogle(storage: Storage, env: Cloudflare.Env, connection: GoogleConnection, actorId: number): Promise<GoogleStatus | null> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) return null
  const ciphertext = await encryptSecret(env.SETTINGS_KEY, googleSetting, JSON.stringify(connection))
  putSetting(storage.sql, googleSetting, ciphertext, actorId)
  return { email: connection.credentials.client_email }
}

const credentialValue = (sql: SqlStorage) => sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', googleSetting).toArray()[0]?.value

// Take the storage snapshot before decrypting. The commit compares the ciphertext synchronously
// so a credential replacement between the Google check and SQLite write invalidates the check.
async function verifiedCredential(storage: Storage, env: Cloudflare.Env, revision: string) {
  const value = credentialValue(storage.sql)
  if (!value) return null
  return (await googleConnection(storage, env))?.revision === revision ? value : null
}

async function issueKey() {
  const key = `shapi_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+', '-').replaceAll('/', '_').slice(0, -1)}`
  return { key, hash: await sha256Hex(key) }
}

export async function createApi(storage: Storage, env: Cloudflare.Env, spreadsheetId: string, name: string, revision: string) {
  const { key, hash } = await issueKey()
  const credential = await verifiedCredential(storage, env, revision)
  const { sql } = storage
  return storage.transactionSync(() => {
    if (credential === null || credential !== credentialValue(sql)) return { error: 'connection_changed' } as const
    const id = crypto.randomUUID()
    const row = sql.exec<ApiRecord>(`INSERT INTO sheetapi_apis (id, spreadsheet_id, name, key_hash) VALUES (?, ?, ?, ?)
      ON CONFLICT(spreadsheet_id) DO NOTHING RETURNING ${columns}`, id, spreadsheetId, name, hash).toArray()[0]
    if (row) return { api: apiRow(row), key }
    const existing = sql.exec<{ id: string }>('SELECT id FROM sheetapi_apis WHERE spreadsheet_id = ?', spreadsheetId).one()
    return { error: 'duplicate', api_id: existing.id } as const
  })
}

export async function updateApi(storage: Storage, env: Cloudflare.Env, id: string, patch: ApiPatch, revision?: string) {
  const credential = revision === undefined ? null : await verifiedCredential(storage, env, revision)
  const { sql } = storage
  return storage.transactionSync(() => {
    const api = getApi(sql, id)
    if (!api) return { error: 'missing' } as const
    if (enablesWrites(api, patch) && (credential === null || credentialValue(sql) !== credential)) return { error: 'connection_changed' } as const
    const allowed = { ...api.permissions, ...patch.permissions }
    return apiRow(sql.exec<ApiRecord>(`UPDATE sheetapi_apis SET name = ?, active = ?, public_read = ?,
      can_read = ?, can_search = ?, can_create = ?, can_update = ?, can_delete = ?, updated_at = unixepoch()
      WHERE id = ? RETURNING ${columns}`, patch.name ?? api.name, Number(patch.active ?? api.active),
    Number(patch.public_read ?? api.public_read), ...operations.map(op => Number(allowed[op])), id).one())
  })
}

export function deleteApi(sql: SqlStorage, id: string) {
  return !!sql.exec('DELETE FROM sheetapi_apis WHERE id = ? RETURNING id', id).toArray().length
}

export async function rotateKey(sql: SqlStorage, id: string) {
  const { key, hash } = await issueKey()
  const rotated = sql.exec('UPDATE sheetapi_apis SET key_hash = ?, updated_at = unixepoch() WHERE id = ? RETURNING id', hash, id).toArray()[0]
  return rotated ? { key } : null
}

type Authorization = { status: 404 | 401 | 403 | 503 } | { spreadsheetId: string; connection: GoogleConnection; permissions: Permissions; publicRead: boolean }

export async function authorize(storage: Storage, env: Cloudflare.Env, id: string, operation: Operation, key: string | null): Promise<Authorization> {
  const hash = key !== null && keyFormat.test(key) ? await sha256Hex(key) : null
  const row = storage.sql.exec<ApiRecord & { valid_key: number | null }>(
    `SELECT ${columns}, (key_hash = ?) AS valid_key FROM sheetapi_apis WHERE id = ? AND active = 1`, hash, id).toArray()[0]
  if (!row) return { status: 404 }
  const { valid_key, ...record } = row
  const api = apiRow(record)
  const publicRead = api.public_read && (operation === 'read' || operation === 'search')
  if (key === null ? !publicRead : !valid_key) return { status: 401 }
  if (!api.permissions[operation]) return { status: 403 }
  const connection = await googleConnection(storage, env)
  if (!connection) return { status: 503 }
  return { spreadsheetId: api.spreadsheet_id, connection, permissions: api.permissions, publicRead }
}

export function recordUsage(storage: Storage, id: string, day: string, now = Date.now()) {
  const cutoff = firstDay(now)
  const { sql } = storage
  storage.transactionSync(() => {
    sql.exec('DELETE FROM sheetapi_usage_daily WHERE day_utc < ?', cutoff)
    if (day >= cutoff) sql.exec(`INSERT INTO sheetapi_usage_daily (api_id, day_utc, request_count)
      SELECT id, ?, 1 FROM sheetapi_apis WHERE id = ? ON CONFLICT(api_id, day_utc) DO UPDATE SET request_count = request_count + 1`, day, id)
  })
}

const lastTurns = new WeakMap<SqlStorage, Map<string, Promise<void>>>()

/** Runs `work` after every earlier `work` for the same spreadsheet. A caller that disappears ends its turn: its callback then fails. */
export async function exclusive(sql: SqlStorage, spreadsheetId: string, work: () => Promise<void>): Promise<void> {
  let turns = lastTurns.get(sql)
  if (!turns) lastTurns.set(sql, turns = new Map())
  const turn = (turns.get(spreadsheetId) ?? Promise.resolve()).then(() => work())
  const ended = turn.catch(() => {})
  turns.set(spreadsheetId, ended)
  try {
    await turn
  } finally {
    if (turns.get(spreadsheetId) === ended) turns.delete(spreadsheetId)
  }
}
