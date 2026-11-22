// The campaign's story and its updates (docs/donations/DESIGN.md §3, §6; INVENTORY 2.5, 2.9). Runs inside the
// Durable Object.
//
// Both are constrained rich text: whatever the editor sends is sanitized here with the phase 0 sanitizer
// (sanitize.ts) before it is stored, so only allowlisted elements, http(s)/site links, this site's images and
// YouTube/Vimeo embeds survive. The stored value is what the public page renders as HTML. Sanitizing is pure and
// happens before the writing transaction; the length is refused after sanitizing, because escaping can grow text.
import { adminActor } from './accounts'
import { reconcileStoryImages, type EffectsEnv } from './media'
import { sanitizeRichText } from './sanitize'
import type { CampaignUpdate, DomainError, UpdateInput } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

const badInput = (error: string): DomainError => ({ error, status: 400 })
const missing: DomainError = { error: 'Kampanye tidak ditemukan.', status: 404 }

/** The largest stored rich text: a story of this size is already several printed pages. */
const MAX_STORY = 200_000
const MAX_UPDATE = 200_000

const campaignOf = (sql: SqlStorage, id: number) =>
  sql.exec<{ id: number }>('SELECT id FROM donations_campaigns WHERE id = ?', id).toArray()[0]

const UPDATES = 'id, campaign_id, title, body, shown_at, created_at, created_by, updated_at, updated_by'

type UpdateRow = { id: number; campaign_id: number; title: string; body: string; shown_at: string; created_at: number; created_by: number | null; updated_at: number; updated_by: number | null }

const toUpdate = (row: UpdateRow): CampaignUpdate => ({
  id: row.id, title: row.title, body: row.body, shownAt: row.shown_at, createdAt: row.created_at, updatedAt: row.updated_at,
})

export const updatesOf = (sql: SqlStorage, campaignId: number): CampaignUpdate[] =>
  sql.exec<UpdateRow>(`SELECT ${UPDATES} FROM donations_campaign_updates WHERE campaign_id = ? ORDER BY shown_at DESC, id DESC`, campaignId)
    .toArray().map(toUpdate)

/**
 * Replaces the campaign's story. The raw editor HTML is sanitized first; whatever survives it is what is stored and
 * what the public page renders. An empty story clears it. The story's images are reconciled in the same
 * transaction: every media path the new story names is attached, and an image no campaign names anymore is
 * claimed for the cleanup job.
 */
export async function saveStory(storage: Storage, userId: number, id: number, html: unknown, env?: EffectsEnv): Promise<{ story: string } | DomainError> {
  if (typeof html !== 'string') return badInput('Input tidak valid.')
  const story = await sanitizeRichText(html)
  if (story.length > MAX_STORY) return badInput('Cerita terlalu panjang setelah dibersihkan.')
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!campaignOf(sql, id)) return missing
    const now = Date.now()
    sql.exec('UPDATE donations_campaigns SET story = ?, updated_at = ?, updated_by = ? WHERE id = ?', story, now, userId, id)
    if (env) reconcileStoryImages(storage, userId, story, env)
    return { story }
  })
}

/** What the sanitized story or update body will look like: the same output a save would store. */
export async function previewRichText(sql: SqlStorage, userId: number, html: unknown): Promise<{ html: string } | DomainError> {
  if (typeof html !== 'string') return badInput('Input tidak valid.')
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return { html: await sanitizeRichText(html) }
}

/** The campaign's updates, newest shown date first (an update written late can carry an earlier date). */
export function listUpdates(sql: SqlStorage, userId: number, campaignId: number): { updates: CampaignUpdate[] } | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  if (!campaignOf(sql, campaignId)) return missing
  return { updates: updatesOf(sql, campaignId) }
}

/**
 * Writes one update: a new one (`updateId` null) or an edit of an existing one. The body is sanitized like the
 * story. The shown date defaults to today (UTC) when left empty, and may be set into the past.
 */
export async function saveUpdate(storage: Storage, userId: number, campaignId: number, updateId: number | null, input: UpdateInput | null): Promise<{ updates: CampaignUpdate[] } | DomainError> {
  if (!input || typeof input.body !== 'string') return badInput('Input tidak valid.')
  const body = await sanitizeRichText(input.body)
  if (body.length > MAX_UPDATE) return badInput('Isi kabar terlalu panjang setelah dibersihkan.')
  const shownAt = input.shownAt ?? new Date().toISOString().slice(0, 10)
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!campaignOf(sql, campaignId)) return missing
    const now = Date.now()
    if (updateId === null) {
      sql.exec(`INSERT INTO donations_campaign_updates (campaign_id, title, body, shown_at, created_at, created_by, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, campaignId, input.title, body, shownAt, now, userId, now, userId)
    } else {
      const row = sql.exec<{ id: number }>('SELECT id FROM donations_campaign_updates WHERE id = ? AND campaign_id = ?', updateId, campaignId).toArray()[0]
      if (!row) return { error: 'Kabar tidak ditemukan.', status: 404 }
      sql.exec('UPDATE donations_campaign_updates SET title = ?, body = ?, shown_at = ?, updated_at = ?, updated_by = ? WHERE id = ?',
        input.title, body, shownAt, now, userId, updateId)
    }
    return { updates: updatesOf(sql, campaignId) }
  })
}

/** Removes one update. Published pages stop showing it at once; nothing else references an update. */
export function deleteUpdate(storage: Storage, userId: number, campaignId: number, updateId: number): { updates: CampaignUpdate[] } | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!campaignOf(sql, campaignId)) return missing
    const row = sql.exec<{ id: number }>('SELECT id FROM donations_campaign_updates WHERE id = ? AND campaign_id = ?', updateId, campaignId).toArray()[0]
    if (!row) return { error: 'Kabar tidak ditemukan.', status: 404 }
    sql.exec('DELETE FROM donations_campaign_updates WHERE id = ?', updateId)
    return { updates: updatesOf(sql, campaignId) }
  })
}
