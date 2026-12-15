// Desain halaman (SPEC: "Desain halaman") and the organizer page's look. Runs inside the Durable Object; image files
// live in R2 and are written by the Worker's routes, which ask here which keys nothing uses any more before deleting.
import { MAX_GALLERY, MEDIA_KEY, parseDesign, parseTicketDesign, type EventDesign, type OrganizerDesign, type OrganizerDesignInput, type TicketDesign, type TicketDesignInput, type TicketLook, type TicketSample } from './contract'
import type { Timezone } from './recurrence'

/** The stored design over the defaults. */
export const designOf = (json: string | null | undefined): EventDesign => {
  try { return parseDesign(JSON.parse(json || '{}'), true) as EventDesign } catch { return parseDesign({}, true) as EventDesign }
}

const DEFAULT_TICKET: TicketDesign = { accent: null, show_logo: true, logo_key: null, date: 'range', note: '' }
/** The stored ticket design (key `ticket` of the design JSON), or the defaults. */
export const ticketDesignOf = (json: string | null | undefined): TicketDesign => {
  try {
    const stored = (JSON.parse(json || '{}') as { ticket?: { logo_key?: unknown } }).ticket
    const design = parseTicketDesign(stored)
    const key = stored?.logo_key
    return typeof design === 'string' ? DEFAULT_TICKET : { ...design, logo_key: typeof key === 'string' && MEDIA_KEY.test(key) ? key : null }
  } catch { return DEFAULT_TICKET }
}

const row = (sql: SqlStorage, eventId: number) => sql.exec<{ design: string; cover_key: string | null }>('SELECT design, cover_key FROM events WHERE id = ?', eventId).toArray()[0] ?? null
/** Writes the page's design, the ticket's, or both: the column holds the two, and saving one keeps the other. */
const store = (sql: SqlStorage, eventId: number, current: string, next: { page?: EventDesign; ticket?: TicketDesign }) =>
  sql.exec(`UPDATE events SET design = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    JSON.stringify({ ...(next.page ?? designOf(current)), ticket: next.ticket ?? ticketDesignOf(current) }), eventId)

/**
 * Saves the look of the event page. The gallery may be reordered or shortened here but not grown (images arrive by
 * upload). Returns the keys it dropped, for the route to delete once unused. Null when the event does not exist.
 */
export function saveDesign(sql: SqlStorage, eventId: number, input: EventDesign): { removed: string[] } | string | null {
  const current = row(sql, eventId)
  if (!current) return null
  const before = designOf(current.design).gallery
  if (input.gallery.some((key) => !before.includes(key))) return 'Galeri berubah. Muat ulang halaman.'
  store(sql, eventId, current.design, { page: input })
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
  store(sql, eventId, current.design, { page: { ...design, gallery: [...design.gallery, key] } })
  return true
}

export function removeGalleryImage(sql: SqlStorage, eventId: number, key: string): boolean {
  const current = row(sql, eventId)
  if (!current) return false
  const design = designOf(current.design)
  if (!design.gallery.includes(key)) return false
  store(sql, eventId, current.design, { page: { ...design, gallery: design.gallery.filter((k) => k !== key) } })
  return true
}

/** Saves the look of the event's tickets; its logo arrives by upload. False when the event does not exist. */
export function saveTicketDesign(sql: SqlStorage, eventId: number, input: TicketDesignInput): boolean {
  const current = row(sql, eventId)
  if (!current) return false
  store(sql, eventId, current.design, { ticket: { ...input, logo_key: ticketDesignOf(current.design).logo_key } })
  return true
}

/** Sets or clears the event's own ticket logo. Returns the key it replaced. */
export function setTicketLogo(sql: SqlStorage, eventId: number, key: string | null): { old: string | null } | null {
  const current = row(sql, eventId)
  if (!current) return null
  const ticket = ticketDesignOf(current.design)
  store(sql, eventId, current.design, { ticket: { ...ticket, logo_key: key } })
  return { old: ticket.logo_key }
}

/** What the event's tickets show: their own accent and logo, else the event page's accent and the organizer's. */
export function ticketLook(sql: SqlStorage, designJson: string, draft?: TicketDesignInput | null): TicketLook {
  const ticket = { ...ticketDesignOf(designJson), ...draft }
  const organizer = organizerDesign(sql)
  return { accent: ticket.accent ?? designOf(designJson).accent ?? organizer.accent, logo_key: ticket.show_logo ? ticket.logo_key ?? organizer.logo_key : null, date: ticket.date, note: ticket.note }
}

/** A made-up ticket of an event (its next date and first ticket when it has them), for the editor's preview. */
export function ticketSample(sql: SqlStorage, slug: string, draft: TicketDesignInput | null, now = new Date().toISOString()): TicketSample | null {
  const event = sql.exec<{ id: number; title: string; timezone: Timezone; location_type: 'venue' | 'online'; venue_name: string; venue_address: string; design: string }>(
    'SELECT id, title, timezone, location_type, venue_name, venue_address, design FROM events WHERE slug = ?', slug).toArray()[0]
  if (!event) return null
  const date = sql.exec<{ starts_at: string; ends_at: string; label: string | null }>(
    `SELECT starts_at, ends_at, label FROM event_dates WHERE event_id = ? AND status = 'active' ORDER BY ends_at <= ?, starts_at LIMIT 1`, event.id, now).toArray()[0]
  const ticket = sql.exec<{ name: string }>(`SELECT name FROM event_ticket_types WHERE event_id = ? AND kind = 'ticket' ORDER BY id LIMIT 1`, event.id).toArray()[0]
  const { title, timezone, location_type, venue_name, venue_address } = event
  return {
    source: {
      code: 'CONTOH', status: 'completed', event: { title, timezone, location_type, venue_name, venue_address },
      date: date ?? { starts_at: now, ends_at: new Date(Date.parse(now) + 2 * 3_600_000).toISOString(), label: null },
      ticket_look: ticketLook(sql, event.design, draft),
    },
    attendee: { code: 'CONTOH-TIKET', name: 'Nama Peserta', ticket: ticket?.name ?? 'Tiket', status: 'active' },
  }
}

/** Every image an event uses (cover, gallery, ticket logo), for cleaning up after it is deleted. */
export function eventMedia(sql: SqlStorage, eventId: number): string[] {
  const current = row(sql, eventId)
  return current ? [...current.cover_key ? [current.cover_key] : [], ...designOf(current.design).gallery, ...[ticketDesignOf(current.design).logo_key ?? []].flat()] : []
}

import { eventCacheOf, invalidateEventCache } from './cache'

export function organizerDesign(sql: SqlStorage): OrganizerDesign {
  const cache = eventCacheOf(sql)
  if (cache.organizerDesign) return cache.organizerDesign
  const r = sql.exec<{ logo_key: string | null; cover_key: string | null; accent: string | null; show_past: number }>('SELECT logo_key, cover_key, accent, show_past FROM event_organizer WHERE id = 1').one()
  const result: OrganizerDesign = { ...r, show_past: r.show_past === 1 }
  cache.organizerDesign = result
  return result
}

export function saveOrganizerDesign(sql: SqlStorage, input: OrganizerDesignInput): OrganizerDesign {
  sql.exec(`UPDATE event_organizer SET accent = ?, show_past = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`, input.accent, input.show_past ? 1 : 0)
  invalidateEventCache(sql)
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

/** Removes an image from an event, whether its cover, its ticket logo, or in its gallery. */
export function removeEventImage(sql: SqlStorage, eventId: number, key: string): boolean {
  const current = row(sql, eventId)
  if (!current) return false
  if (current.cover_key === key) { setCover(sql, eventId, null); return true }
  if (ticketDesignOf(current.design).logo_key === key) { setTicketLogo(sql, eventId, null); return true }
  return removeGalleryImage(sql, eventId, key)
}

/** Removes the organizer's logo or cover with this key. */
export function removeOrganizerImage(sql: SqlStorage, key: string): boolean {
  const design = organizerDesign(sql)
  if (design.logo_key === key) { setOrganizerImage(sql, 'logo', null); return true }
  if (design.cover_key === key) { setOrganizerImage(sql, 'cover', null); return true }
  return false
}
