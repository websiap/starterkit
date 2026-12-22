// Screens (docs/mizwala/SPEC.md, "Pairing a screen" and "Sync"). A TV has no account: the Worker gives it a random
// secret in an httpOnly cookie and passes only the secret's SHA-256 here. The TV asks for a six-digit code, an
// administrator approves the code in Layar, and from then on the hash opens the snapshot and the socket, until revoked.
import { reserveAttemptKeys } from '@/features/auth/server'
import { publicSettings } from '@/features/settings/read'
import type { Screen, ScreenReport, ScreenState, Snapshot } from './contract'
import { calendar, schedule, ticker } from './server'
import { screenSlides } from './media'
import { screenInfo } from './info'
import { screenAudio } from './audio'
import { audioMediaIds } from './lib/audio'
import type { Look } from './lib/look'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Failure = { error: string; status: 400 | 401 | 404 | 429 }

export const SCREEN_TAG = 'mizwala'
const PAIRING_MINUTES = 10
const MAX_PENDING = 30
const PAIR_REQUESTS_PER_CLIENT = 10 // per 15 minutes (the auth attempt window)
const SEEN_EVERY_MS = 60_000
const HASH = /^[a-f0-9]{64}$/

const now = () => new Date().toISOString()
const purge = (sql: SqlStorage) => sql.exec('DELETE FROM mizwala_pairings WHERE expires_at <= ?', now())

/** Six random digits without modulo bias: draws below a multiple of 1 000 000 are kept, the rest drawn again. */
function newCode(): string {
  const limit = 4_294_000_000 // a multiple of 1 000 000 below 2^32
  for (;;) {
    const [value] = crypto.getRandomValues(new Uint32Array(1))
    if (value < limit) return String(value % 1_000_000).padStart(6, '0')
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The TV asks for a code for `tokenHash`. Rate limited per client and capped overall, so nobody fills the table. */
export function requestPairing(storage: Storage, tokenHash: string, clientKey: string): { code: string; expiresAt: string } | Failure {
  if (!HASH.test(tokenHash)) return { error: 'Permintaan tidak valid.', status: 400 }
  const { sql } = storage
  return storage.transactionSync(() => {
    purge(sql)
    const limited = reserveAttemptKeys(sql, [[`mizwala-pair:${clientKey}`, PAIR_REQUESTS_PER_CLIENT]])
    if (limited) return { error: 'Terlalu banyak permintaan kode. Coba lagi beberapa menit lagi.', status: 429 as const }
    if (sql.exec<{ n: number }>('SELECT count(*) AS n FROM mizwala_pairings').one().n >= MAX_PENDING) {
      return { error: 'Terlalu banyak layar menunggu persetujuan. Coba lagi beberapa menit lagi.', status: 429 as const }
    }
    const expiresAt = new Date(Date.now() + PAIRING_MINUTES * 60_000).toISOString()
    let code = newCode()
    while (sql.exec('SELECT 1 FROM mizwala_pairings WHERE code = ?', code).toArray().length) code = newCode()
    sql.exec('INSERT INTO mizwala_pairings (code, token_hash, expires_at) VALUES (?, ?, ?)', code, tokenHash, expiresAt)
    return { code, expiresAt }
  })
}

type ScreenRow = { id: number; name: string; created_at: string; last_seen_at: string | null; revoked_at: string | null; applied_version: string | null; storage_free: number | null; app_version: string | null; template: Look['template']; palette: Look['palette'] }
const lookOf = ({ template, palette }: ScreenRow): Look => ({ template, palette })

export const activeScreen = (sql: SqlStorage, tokenHash: string) => HASH.test(tokenHash)
  ? sql.exec<ScreenRow>('SELECT * FROM mizwala_screens WHERE token_hash = ? AND revoked_at IS NULL', tokenHash).toArray()[0]
  : undefined

/** Paired, waiting for approval, or neither (also when revoked: the TV then asks for a new code). */
export function screenState(sql: SqlStorage, tokenHash: string): ScreenState {
  const screen = activeScreen(sql, tokenHash)
  if (screen) return { status: 'paired', name: screen.name }
  if (!HASH.test(tokenHash)) return { status: 'new' }
  const pending = sql.exec<{ code: string; expires_at: string }>('SELECT code, expires_at FROM mizwala_pairings WHERE token_hash = ? AND expires_at > ?', tokenHash, now()).toArray()[0]
  return pending ? { status: 'pending', code: pending.code, expiresAt: pending.expires_at } : { status: 'new' }
}

/** Approves the TV showing `code`: the code is used up and the TV's hash becomes a screen. */
export function approveScreen(sql: SqlStorage, input: { code: string; name: string }): { id: number } | Failure {
  purge(sql)
  const pairing = sql.exec<{ token_hash: string }>('SELECT token_hash FROM mizwala_pairings WHERE code = ?', input.code).toArray()[0]
  if (!pairing) return { error: 'Kode tidak ditemukan atau sudah kedaluwarsa. Lihat kode terbaru di layar TV.', status: 404 }
  sql.exec('DELETE FROM mizwala_pairings WHERE code = ?', input.code)
  const id = sql.exec<{ id: number }>('INSERT INTO mizwala_screens (name, token_hash) VALUES (?, ?) RETURNING id', input.name, pairing.token_hash).one().id
  return { id }
}

export function renameScreen(sql: SqlStorage, id: number, name: string): { id: number } | null {
  return sql.exec<{ id: number }>('UPDATE mizwala_screens SET name = ? WHERE id = ? RETURNING id', name, id).toArray()[0] ?? null
}

/** A TV's own template and palette (null: the general ones). It is part of that TV's snapshot. */
export function setScreenLook(sql: SqlStorage, id: number, look: Look): { id: number } | null {
  return sql.exec<{ id: number }>('UPDATE mizwala_screens SET template = ?, palette = ? WHERE id = ? RETURNING id', look.template, look.palette, id).toArray()[0] ?? null
}

/** Revokes a screen (its socket is closed by `notify`). Revoking twice keeps the first time. */
export function revokeScreen(sql: SqlStorage, id: number): { id: number } | null {
  return sql.exec<{ id: number }>('UPDATE mizwala_screens SET revoked_at = coalesce(revoked_at, ?) WHERE id = ? RETURNING id', now(), id).toArray()[0] ?? null
}

/** Removes a revoked screen from the list. An active one must be revoked first. */
export function deleteScreen(sql: SqlStorage, id: number): { id: number } | null {
  return sql.exec<{ id: number }>('DELETE FROM mizwala_screens WHERE id = ? AND revoked_at IS NOT NULL RETURNING id', id).toArray()[0] ?? null
}

/** The content every screen shows, before its own look. Pure reads; the order of every list is fixed so equal content hashes equally. */
export function snapshot(sql: SqlStorage): Omit<Snapshot, 'look'> {
  const { monthStarts, agenda } = calendar(sql)
  const info = screenInfo(sql)
  const audio = screenAudio(sql)
  return {
    settings: publicSettings(sql), monthStarts, agenda: agenda.map(({ date, name }) => ({ date, name })), schedule: schedule(sql).rows,
    ticker: ticker(sql).rows.filter(row => row.enabled).map(({ label, text }) => ({ label, text })),
    ...screenSlides(sql, [...info.kajian.flatMap(k => k.mediaId ? [k.mediaId] : []), ...audioMediaIds(audio)]),
    info,
    audio,
  }
}

async function versionOf(content: Omit<Snapshot, 'look'>, look: Look): Promise<{ body: string; etag: string }> {
  const body = JSON.stringify({ ...content, look } satisfies Snapshot)
  return { body, etag: `"${await sha256Hex(body)}"` }
}

export async function listScreens(sql: SqlStorage): Promise<{ screens: Screen[] }> {
  const rows = sql.exec<ScreenRow>('SELECT * FROM mizwala_screens ORDER BY revoked_at IS NOT NULL, name COLLATE NOCASE, id').toArray()
  const content = snapshot(sql)
  const etags = new Map<string, string>() // one version per look in use
  for (const row of rows) {
    const key = JSON.stringify(lookOf(row))
    if (!etags.has(key)) etags.set(key, (await versionOf(content, lookOf(row))).etag)
  }
  return {
    screens: rows.map(row => ({
      id: row.id, name: row.name, createdAt: row.created_at, lastSeenAt: row.last_seen_at, revoked: row.revoked_at !== null,
      upToDate: row.applied_version === etags.get(JSON.stringify(lookOf(row))), storageFree: row.storage_free, appVersion: row.app_version, look: lookOf(row),
    })),
  }
}

/**
 * A screen's snapshot, with its report recorded (at most once a minute unless the report changed). The report is
 * written before hashing, so no await sits between reading the screen and writing it.
 */
export async function screenSnapshot(sql: SqlStorage, tokenHash: string, report: ScreenReport): Promise<{ body: string; etag: string } | Failure> {
  const screen = activeScreen(sql, tokenHash)
  if (!screen) return { error: 'Layar belum dipasangkan atau sudah dicabut.', status: 401 }
  const changed = report.applied !== screen.applied_version || report.storageFree !== screen.storage_free || report.appVersion !== screen.app_version
  if (changed || !screen.last_seen_at || Date.now() - Date.parse(screen.last_seen_at) >= SEEN_EVERY_MS) {
    sql.exec('UPDATE mizwala_screens SET last_seen_at = ?, applied_version = ?, storage_free = ?, app_version = ? WHERE id = ?',
      now(), report.applied, report.storageFree, report.appVersion, screen.id)
  }
  return versionOf(snapshot(sql), lookOf(screen))
}

// Sockets: a paired TV holds one to hear "changed". The runtime answers "ping" with "pong" itself (set in `init`).

type Attachment = { hash: string }

export function connect(state: DurableObjectState, sql: SqlStorage, tokenHash: string): Response {
  if (!activeScreen(sql, tokenHash)) return Response.json({ error: 'Layar belum dipasangkan atau sudah dicabut.' }, { status: 401 })
  const pair = new WebSocketPair()
  pair[1].serializeAttachment({ hash: tokenHash } satisfies Attachment)
  state.acceptWebSocket(pair[1], [SCREEN_TAG])
  return new Response(null, { status: 101, webSocket: pair[0] })
}

/** Tells every screen socket that content changed, and closes the sockets of revoked screens (code 4001). */
export function notify(state: DurableObjectState, sql: SqlStorage) {
  for (const socket of state.getWebSockets(SCREEN_TAG)) {
    try {
      const attachment = socket.deserializeAttachment() as Attachment | null
      if (!attachment || !activeScreen(sql, attachment.hash)) socket.close(4001, 'Layar dicabut')
      else socket.send('changed')
    } catch { /* already closing */ }
  }
}

/**
 * "Test on TV": every connected screen shows `phase` for a short while (null ends the test). Writes nothing, so it
 * is a read. Answers how many screens are connected; a screen offline misses the test.
 */
export function sendTest(state: DurableObjectState, phase: string | null): { screens: number } {
  return broadcast(state, { type: 'test', phase })
}

/** "Stop audio": connected screens stop what plays now (until that playlist's next window). A read, like the test. */
export function stopAudio(state: DurableObjectState): { screens: number } {
  return broadcast(state, { type: 'audio-stop' })
}

function broadcast(state: DurableObjectState, body: object): { screens: number } {
  const sockets = state.getWebSockets(SCREEN_TAG)
  const message = JSON.stringify(body)
  let sent = 0
  for (const socket of sockets) { try { socket.send(message); sent++ } catch { /* closing */ } }
  return { screens: sent }
}
