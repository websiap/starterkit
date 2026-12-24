// Kiosk screens (kitchen display & customer display). Adapted from mizwala's TV display pairing:
// a screen has no user account; the Worker issues a random secret in an httpOnly cookie and passes only its SHA-256
// hash here. The screen asks for a 6-digit code, a supervisor or company admin approves it for one outlet, and from
// then on the hash grants access to that screen's queue/actions and outlet WebSocket until revoked.
import { reserveAttemptKeys } from '@/features/auth/server'
import { writeAudit } from './audit'
import {
  parseApproveScreen,
  parseId,
  parseUpdateScreen,
  type ItemStatus,
  type KioskKitchenQueue,
  type KioskState,
  type KioskWaiterView,
  type OutletScreen,
  type RestoError,
  type ScreenKind,
} from './contract'
import { occupiedTablesForOutlet, releaseTableInside } from './closure'
import { advanceItemsForScreen, deliverItemForScreen, type ItemResult } from './fulfillment'
import { closeScreen } from './live'
import { outletFlow } from './outlet'
import { kitchenQueueForStations, readyGroupsForOutlet } from './queues'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const PAIRING_MINUTES = 10
const MAX_PENDING = 30
const PAIR_REQUESTS_PER_CLIENT = 10
const SEEN_EVERY_MS = 60_000
const HASH = /^[a-f0-9]{64}$/

const now = () => new Date().toISOString()
const purge = (sql: SqlStorage) => sql.exec('DELETE FROM resto_screen_pairings WHERE expires_at <= ?', now())

/** Six random digits without modulo bias. */
function newCode(): string {
  const limit = 4_294_000_000
  for (;;) {
    const [value] = crypto.getRandomValues(new Uint32Array(1))
    if (value < limit) return String(value % 1_000_000).padStart(6, '0')
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

type ScreenRow = {
  id: number
  outlet_id: number
  company_id: number
  outlet_name: string
  outlet_code: string
  kind: ScreenKind
  name: string
  paired_by: number
  created_at: string
  last_seen_at: string | null
  revoked_at: string | null
}

function activeScreen(sql: SqlStorage, tokenHash: string): ScreenRow | undefined {
  if (!HASH.test(tokenHash)) return undefined
  return sql.exec<ScreenRow>(`SELECT s.id, s.outlet_id, o.company_id, o.name AS outlet_name, o.code AS outlet_code, s.kind, s.name, s.paired_by, s.created_at, s.last_seen_at, s.revoked_at
    FROM resto_screens s JOIN resto_outlets o ON o.id = s.outlet_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND o.active = 1`, tokenHash).toArray()[0]
}

const via = (screen: ScreenRow) => ({ screenId: screen.id, name: screen.name })

function screenStations(sql: SqlStorage, screenId: number): number[] {
  return sql.exec<{ station_id: number }>('SELECT station_id FROM resto_screen_stations WHERE screen_id = ? ORDER BY station_id', screenId).toArray().map(r => r.station_id)
}

/** The kiosk asks for a 6-digit pairing code for `tokenHash`. Rate-limited per client and capped overall. */
export function requestPairing(storage: Storage, tokenHash: string, clientKey: string): { code: string; expiresAt: string } | RestoError {
  if (!HASH.test(tokenHash)) return { error: 'Permintaan tidak valid.', status: 400 }
  const { sql } = storage
  return storage.transactionSync(() => {
    purge(sql)
    const limited = reserveAttemptKeys(sql, [[`resto-screen-pair:${clientKey}`, PAIR_REQUESTS_PER_CLIENT]])
    if (limited) return { error: 'Terlalu banyak permintaan kode. Coba lagi beberapa menit lagi.', status: 429 }
    if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM resto_screen_pairings').one().n >= MAX_PENDING) {
      return { error: 'Terlalu banyak layar menunggu persetujuan. Coba lagi beberapa menit lagi.', status: 429 }
    }
    const expiresAt = new Date(Date.now() + PAIRING_MINUTES * 60_000).toISOString()
    let code = newCode()
    while (sql.exec('SELECT 1 FROM resto_screen_pairings WHERE code = ?', code).toArray().length) code = newCode()
    sql.exec('DELETE FROM resto_screen_pairings WHERE token_hash = ?', tokenHash)
    sql.exec('INSERT INTO resto_screen_pairings (code, token_hash, expires_at) VALUES (?, ?, ?)', code, tokenHash, expiresAt)
    return { code, expiresAt }
  })
}

/** Paired, waiting for approval, or new (also when revoked: the kiosk then asks for a fresh code). */
export function screenState(sql: SqlStorage, tokenHash: string): KioskState {
  const screen = activeScreen(sql, tokenHash)
  if (screen) {
    return {
      status: 'paired',
      screen: { id: screen.id, kind: screen.kind, name: screen.name, outletId: screen.outlet_id, outletName: screen.outlet_name, outletCode: screen.outlet_code },
    }
  }
  if (!HASH.test(tokenHash)) return { status: 'new' }
  const pending = sql.exec<{ code: string; expires_at: string }>('SELECT code, expires_at FROM resto_screen_pairings WHERE token_hash = ? AND expires_at > ?', tokenHash, now()).toArray()[0]
  return pending ? { status: 'pending', code: pending.code, expiresAt: pending.expires_at } : { status: 'new' }
}

/** Lists all screens of an outlet (active first, then revoked). Supervisors and company admins. */
export function listScreens(sql: SqlStorage, userId: number, outletId: number): { screens: OutletScreen[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'supervisor')
  if ('error' in scope) return scope
  const rows = sql.exec<{ id: number; outlet_id: number; kind: ScreenKind; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null }>(
    'SELECT id, outlet_id, kind, name, created_at, last_seen_at, revoked_at FROM resto_screens WHERE outlet_id = ? ORDER BY revoked_at IS NOT NULL, kind, name COLLATE NOCASE, id',
    outletId,
  ).toArray()
  const assigned = sql.exec<{ screen_id: number; station_id: number }>('SELECT screen_id, station_id FROM resto_screen_stations WHERE outlet_id = ? ORDER BY station_id', outletId).toArray()
  const byScreen = new Map<number, number[]>()
  for (const row of assigned) (byScreen.get(row.screen_id) ?? byScreen.set(row.screen_id, []).get(row.screen_id)!).push(row.station_id)
  return {
    screens: rows.map(row => ({
      id: row.id,
      outletId: row.outlet_id,
      kind: row.kind,
      name: row.name,
      stationIds: byScreen.get(row.id) ?? [],
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      revoked: row.revoked_at !== null,
    })),
  }
}

function validStations(sql: SqlStorage, outletId: number, stationIds: number[]): boolean {
  if (!stationIds.length) return true
  const placeholders = stationIds.map(() => '?').join(', ')
  const found = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM resto_stations WHERE outlet_id = ? AND id IN (${placeholders})`, outletId, ...stationIds).one().n
  return found === stationIds.length
}

/** Approves a pending pairing code for an outlet. Supervisors and company admins. */
export function approveScreen(storage: Storage, userId: number, outletId: number, value: unknown): { screen: OutletScreen } | RestoError {
  const input = parseApproveScreen(value)
  if (!input) return { error: 'Isi kode 6 angka dan nama layar (maksimal 80 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    purge(sql)
    const pairing = sql.exec<{ token_hash: string }>('SELECT token_hash FROM resto_screen_pairings WHERE code = ?', input.code).toArray()[0]
    if (!pairing) return { error: 'Kode tidak ditemukan atau sudah kedaluwarsa. Lihat kode terbaru di layar.', status: 404 }
    const stationIds = input.kind === 'kitchen' ? input.stationIds : []
    if (!validStations(sql, outletId, stationIds)) return { error: 'Stasiun dapur tidak valid untuk outlet ini.', status: 400 }
    sql.exec('DELETE FROM resto_screen_pairings WHERE code = ?', input.code)
    sql.exec('DELETE FROM resto_screens WHERE token_hash = ?', pairing.token_hash)
    const row = sql.exec<{ id: number; created_at: string }>(
      'INSERT INTO resto_screens (outlet_id, kind, name, token_hash, paired_by) VALUES (?, ?, ?, ?, ?) RETURNING id, created_at',
      outletId, input.kind, input.name, pairing.token_hash, userId,
    ).one()
    for (const sid of stationIds) {
      sql.exec('INSERT INTO resto_screen_stations (screen_id, outlet_id, station_id) VALUES (?, ?, ?)', row.id, outletId, sid)
    }
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'screen', entityId: String(row.id), action: `screen.pair:${input.kind}`, detail: input.name })
    return {
      screen: { id: row.id, outletId, kind: input.kind, name: input.name, stationIds, createdAt: row.created_at, lastSeenAt: null, revoked: false },
    }
  })
}

/** Renames, changes stations of, or revokes a screen. Supervisors and company admins. */
export function updateScreen(storage: Storage, state: DurableObjectState, userId: number, outletId: number, screenId: number, value: unknown): { screen: OutletScreen } | RestoError {
  const input = parseUpdateScreen(value)
  if (!input) return { error: 'Perubahan layar tidak valid.', status: 400 }
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const current = sql.exec<{ id: number; kind: ScreenKind; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null }>(
      'SELECT id, kind, name, created_at, last_seen_at, revoked_at FROM resto_screens WHERE id = ? AND outlet_id = ?',
      screenId, outletId,
    ).toArray()[0]
    if (!current) return notFound
    if (input.stationIds !== undefined) {
      if (current.kind !== 'kitchen') return { error: 'Stasiun hanya berlaku untuk layar dapur.', status: 400 }
      if (!validStations(sql, outletId, input.stationIds)) return { error: 'Stasiun dapur tidak valid untuk outlet ini.', status: 400 }
      sql.exec('DELETE FROM resto_screen_stations WHERE screen_id = ?', screenId)
      for (const sid of input.stationIds) {
        sql.exec('INSERT INTO resto_screen_stations (screen_id, outlet_id, station_id) VALUES (?, ?, ?)', screenId, outletId, sid)
      }
    }
    const name = input.name ?? current.name
    const revokedAt = input.revoked ? (current.revoked_at ?? now()) : current.revoked_at
    sql.exec('UPDATE resto_screens SET name = ?, revoked_at = ? WHERE id = ?', name, revokedAt, screenId)
    if (input.revoked) writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'screen', entityId: String(screenId), action: 'screen.revoke', detail: name })
    const stationIds = screenStations(sql, screenId)
    return {
      screen: { id: screenId, outletId, kind: current.kind, name, stationIds, createdAt: current.created_at, lastSeenAt: current.last_seen_at, revoked: revokedAt !== null },
      dropSocket: Boolean(input.revoked || input.stationIds !== undefined),
    }
  })
  if ('error' in result) return result
  if (result.dropSocket) closeScreen(state, screenId, result.screen.revoked ? 4001 : 4002, result.screen.revoked ? 'Layar dicabut' : 'Stasiun diperbarui')
  return { screen: result.screen }
}

/** Removes a revoked screen from the list. Active screens must be revoked first. */
export function deleteScreen(storage: Storage, userId: number, outletId: number, screenId: number): { id: number } | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const deleted = sql.exec<{ id: number }>('DELETE FROM resto_screens WHERE id = ? AND outlet_id = ? AND revoked_at IS NOT NULL RETURNING id', screenId, outletId).toArray()[0]
    return deleted ? { id: deleted.id } : notFound
  })
}

/** Verifies an active screen for WebSocket upgrade. */
export function screenSocketInfo(sql: SqlStorage, tokenHash: string): { screenId: number; outletId: number; kind: ScreenKind } | null {
  const screen = activeScreen(sql, tokenHash)
  return screen ? { screenId: screen.id, outletId: screen.outlet_id, kind: screen.kind } : null
}

/** Live kitchen queue for a paired kitchen screen, recording last_seen_at at most once per minute. */
export function screenKitchenQueue(storage: Storage, tokenHash: string): KioskKitchenQueue | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const screen = activeScreen(sql, tokenHash)
    if (!screen || screen.kind !== 'kitchen') return { error: 'Layar dapur belum dipasangkan atau sudah dicabut.', status: 401 }
    if (!screen.last_seen_at || Date.now() - Date.parse(screen.last_seen_at) >= SEEN_EVERY_MS) {
      sql.exec('UPDATE resto_screens SET last_seen_at = ? WHERE id = ?', now(), screen.id)
    }
    const ids = screenStations(sql, screen.id)
    const queue = kitchenQueueForStations(sql, screen.outlet_id, ids.length ? ids : null)
    return { ...queue, screenName: screen.name, outletName: screen.outlet_name, outletCode: screen.outlet_code }
  })
}

/** Interactive tap from a paired kitchen screen (Mulai / Siap / Selesai). */
export function screenKitchenAdvance(storage: Storage, tokenHash: string, value: unknown): { items: { id: number; billId: number; status: ItemStatus }[] } | RestoError {
  const sql = storage.sql
  const screen = activeScreen(sql, tokenHash)
  if (!screen || screen.kind !== 'kitchen') return { error: 'Layar dapur belum dipasangkan atau sudah dicabut.', status: 401 }
  const ids = screenStations(sql, screen.id)
  return advanceItemsForScreen(storage, screen.company_id, screen.outlet_id, screen.paired_by, ids.length ? ids : null, value, via(screen))
}

/** Live ready orders and occupied tables for a paired waiter screen, updating last_seen_at at most once per minute. */
export function screenWaiterView(storage: Storage, tokenHash: string): KioskWaiterView | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const screen = activeScreen(sql, tokenHash)
    if (!screen || screen.kind !== 'waiter') return { error: 'Layar pelayan belum dipasangkan atau sudah dicabut.', status: 401 }
    if (!screen.last_seen_at || Date.now() - Date.parse(screen.last_seen_at) >= SEEN_EVERY_MS) {
      sql.exec('UPDATE resto_screens SET last_seen_at = ? WHERE id = ?', now(), screen.id)
    }
    const { waiterScreen } = outletFlow(sql, screen.outlet_id)
    return {
      screenName: screen.name,
      outletName: screen.outlet_name,
      outletCode: screen.outlet_code,
      waiterScreen,
      groups: waiterScreen ? readyGroupsForOutlet(sql, screen.outlet_id) : [],
      tables: occupiedTablesForOutlet(sql, screen.outlet_id),
    }
  })
}

/** Marks one READY line as DELIVERED from a paired waiter screen (`{ itemId }`). */
export function screenWaiterDeliver(storage: Storage, tokenHash: string, value: unknown): ItemResult | RestoError {
  const itemId = value && typeof value === 'object' && !Array.isArray(value) ? parseId((value as Record<string, unknown>).itemId) : null
  if (itemId === null) return { error: 'ID item tidak valid.', status: 400 }
  const screen = activeScreen(storage.sql, tokenHash)
  if (!screen || screen.kind !== 'waiter') return { error: 'Layar pelayan belum dipasangkan atau sudah dicabut.', status: 401 }
  return deliverItemForScreen(storage, screen.company_id, screen.outlet_id, screen.paired_by, itemId, via(screen))
}

/** Releases an occupied table from a paired waiter screen (`{ tableId }`). */
export function screenWaiterReleaseTable(storage: Storage, tokenHash: string, value: unknown): { closed: { id: number; number: string }[] } | RestoError {
  const tableId = value && typeof value === 'object' && !Array.isArray(value) ? parseId((value as Record<string, unknown>).tableId) : null
  if (tableId === null) return { error: 'ID meja tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const screen = activeScreen(sql, tokenHash)
    if (!screen || screen.kind !== 'waiter') return { error: 'Layar pelayan belum dipasangkan atau sudah dicabut.', status: 401 }
    return releaseTableInside(sql, screen.company_id, screen.outlet_id, screen.paired_by, tableId, undefined, via(screen))
  })
}
