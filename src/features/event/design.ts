// Desain halaman (SPEC: "Desain halaman") and the organizer page's look. Runs inside the Durable Object; image files
// live in R2 and are written by the Worker's routes, which ask here which keys nothing uses any more before deleting.
import { MAX_GALLERY, parseDesign, type EventDesign, type OrganizerDesign, type OrganizerDesignInput } from './contract'

/** The stored design over the defaults. */
export const designOf = (json: string | null | undefined): EventDesign => {
  try { return parseDesign(JSON.parse(json || '{}'), true) as EventDesign } catch { return parseDesign({}, true) as EventDesign }
}

const row = (sql: SqlStorage, eventId: number) => sql.exec<{ design: string; cover_key: string | null }>('SELECT design, cover_key FROM events WHERE id = ?', eventId).toArray()[0] ?? null
const store = (sql: SqlStorage, eventId: number, design: EventDesign) =>
  sql.exec(`UPDATE events SET design = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, JSON.stringify(design), eventId)

/**
 * Saves the look of the event page. The gallery may be reordered or shortened here but not grown (images arrive by
 * upload). Returns the keys it dropped, for the route to delete once unused. Null when the event does not exist.
 */
export function saveDesign(sql: SqlStorage, eventId: number, input: EventDesign): { removed: string[] } | string | null {
  const current = row(sql, eventId)
  if (!current) return null
  const before = designOf(current.design).gallery
  if (input.gallery.some((key) => !before.includes(key))) return 'Galeri berubah. Muat ulang halaman.'
  store(sql, eventId, input)
  return { removed: before.filter((key) => !input.gallery.includes(key)) }
}

/** Sets or clears the cover. Returns the key it replaced. */
export function setCover(sql: SqlStorage, eventId: number, key: string | null): { old: string | null } | null {
  const current = row(sql, eventId)
  if (!current) return null
  sql.exec(`UPDATE events SET cover_key = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, key, eventId)
  return { old: current.cover_key }
}

export function addGalleryImage(sql: SqlStorage, eventId: number, key: string): true | string | null {
  const current = row(sql, eventId)
  if (!current) return null
  const design = designOf(current.design)
  if (design.gallery.length >= MAX_GALLERY) return `Galeri paling banyak ${MAX_GALLERY} foto.`
  store(sql, eventId, { ...design, gallery: [...design.gallery, key] })
  return true
}

export function removeGalleryImage(sql: SqlStorage, eventId: number, key: string): boolean {
  const current = row(sql, eventId)
  if (!current) return false
  const design = designOf(current.design)
  if (!design.gallery.includes(key)) return false
  store(sql, eventId, { ...design, gallery: design.gallery.filter((k) => k !== key) })
  return true
}

/** Every image an event uses (cover and gallery), for cleaning up after it is deleted. */
export function eventMedia(sql: SqlStorage, eventId: number): string[] {
  const current = row(sql, eventId)
  return current ? [...current.cover_key ? [current.cover_key] : [], ...designOf(current.design).gallery] : []
}

export function organizerDesign(sql: SqlStorage): OrganizerDesign {
  const r = sql.exec<{ logo_key: string | null; cover_key: string | null; accent: string | null; show_past: number }>('SELECT logo_key, cover_key, accent, show_past FROM event_organizer WHERE id = 1').one()
  return { ...r, show_past: r.show_past === 1 }
}

export function saveOrganizerDesign(sql: SqlStorage, input: OrganizerDesignInput): OrganizerDesign {
  sql.exec(`UPDATE event_organizer SET accent = ?, show_past = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`, input.accent, input.show_past ? 1 : 0)
  return organizerDesign(sql)
}

/** Sets or clears the organizer's logo or cover. Returns the key it replaced. */
export function setOrganizerImage(sql: SqlStorage, kind: 'logo' | 'cover', key: string | null): { old: string | null } {
  const column = kind === 'logo' ? 'logo_key' : 'cover_key'
  const old = sql.exec<{ key: string | null }>(`SELECT ${column} AS key FROM event_organizer WHERE id = 1`).one().key
  sql.exec(`UPDATE event_organizer SET ${column} = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`, key)
  return { old }
}

/** The keys among `keys` no event or organizer setting points to (a duplicated event shares its images). */
export function unusedMedia(sql: SqlStorage, keys: string[]): string[] {
  return [...new Set(keys)].filter((key) => !sql.exec(`SELECT 1 FROM events WHERE cover_key = ?1 OR instr(design, ?2) > 0
    UNION ALL SELECT 1 FROM event_organizer WHERE logo_key = ?1 OR cover_key = ?1 LIMIT 1`, key, `"${key}"`).toArray().length)
}

/** Removes an image from an event, whether its cover or in its gallery. */
export function removeEventImage(sql: SqlStorage, eventId: number, key: string): boolean {
  const current = row(sql, eventId)
  if (!current) return false
  if (current.cover_key === key) { setCover(sql, eventId, null); return true }
  return removeGalleryImage(sql, eventId, key)
}

/** Removes the organizer's logo or cover with this key. */
export function removeOrganizerImage(sql: SqlStorage, key: string): boolean {
  const design = organizerDesign(sql)
  if (design.logo_key === key) { setOrganizerImage(sql, 'logo', null); return true }
  if (design.cover_key === key) { setOrganizerImage(sql, 'cover', null); return true }
  return false
}
