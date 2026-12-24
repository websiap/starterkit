// Customer display (pole display / second screen): per-outlet appearance, promo slideshow images, and live active bill.
import {
  detectSlideMime,
  MAX_DISPLAY_SLIDES,
  parseCustomerDisplayConfig,
  parseId,
  SLIDE_MAX_BYTES,
  type CustomerDisplayBill,
  type CustomerDisplayConfig,
  type CustomerDisplaySlide,
  type DisplayTheme,
  type KioskCustomerView,
  type RestoError,
} from './contract'
import { loadBill } from './bills'
import { notifyOutlet } from './live'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const SEEN_EVERY_MS = 60_000
/** Bytes of a slide per row, so a backup's statement for one row stays under Cloudflare's 100 KB (resto_0018). */
const SLIDE_CHUNK = 40_000
const HASH = /^[a-f0-9]{64}$/
const DEFAULT_WELCOME = 'Selamat datang! Terima kasih sudah berkunjung.'
const now = () => new Date().toISOString()

type ConfigRow = {
  enabled: number
  theme: DisplayTheme
  show_items: number
  thank_you_seconds: number
  slide_seconds: number
  welcome_text: string
  ticker_text: string
}

function readSlides(sql: SqlStorage, outletId: number): CustomerDisplaySlide[] {
  return sql.exec<{ id: number; sort_order: number }>(
    'SELECT id, sort_order FROM resto_display_slides WHERE outlet_id = ? ORDER BY sort_order, id',
    outletId,
  ).toArray().map(r => ({ id: r.id, sortOrder: r.sort_order }))
}

function readConfig(sql: SqlStorage, outletId: number): { config: CustomerDisplayConfig } {
  const row = sql.exec<ConfigRow>(
    'SELECT enabled, theme, show_items, thank_you_seconds, slide_seconds, welcome_text, ticker_text FROM resto_customer_displays WHERE outlet_id = ?',
    outletId,
  ).toArray()[0]
  const slides = readSlides(sql, outletId)
  if (!row) {
    return {
      config: { enabled: true, theme: 'light', showItems: true, thankYouSeconds: 6, slideSeconds: 8, welcomeText: DEFAULT_WELCOME, tickerText: '', slides },
    }
  }
  return {
    config: {
      enabled: row.enabled === 1,
      theme: row.theme,
      showItems: row.show_items === 1,
      thankYouSeconds: row.thank_you_seconds,
      slideSeconds: row.slide_seconds,
      welcomeText: row.welcome_text,
      tickerText: row.ticker_text,
      slides,
    },
  }
}

/** Settings and the paired customer screens of an outlet. Cashiers read it too: the button, and the screen they pick. */
export function getCustomerDisplay(sql: SqlStorage, userId: number, outletId: number): { config: CustomerDisplayConfig; screens: { id: number; name: string }[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const screens = sql.exec<{ id: number; name: string }>(
    "SELECT id, name FROM resto_screens WHERE outlet_id = ? AND revoked_at IS NULL AND kind = 'customer' ORDER BY name COLLATE NOCASE, id", outletId).toArray()
  return { config: readConfig(sql, outletId).config, screens }
}

/** Updates customer display settings for an outlet. Supervisors and company admins. */
export function updateCustomerDisplay(storage: Storage, state: DurableObjectState, userId: number, outletId: number, value: unknown): { config: CustomerDisplayConfig } | RestoError {
  const input = parseCustomerDisplayConfig(value)
  if (!input) return { error: 'Pengaturan layar pelanggan tidak valid.', status: 400 }
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const current = readConfig(sql, outletId).config
    const next = { ...current, ...input }
    sql.exec(
      `INSERT INTO resto_customer_displays (outlet_id, enabled, theme, show_items, thank_you_seconds, slide_seconds, welcome_text, ticker_text, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(outlet_id) DO UPDATE SET enabled = excluded.enabled, theme = excluded.theme, show_items = excluded.show_items,
         thank_you_seconds = excluded.thank_you_seconds, slide_seconds = excluded.slide_seconds, welcome_text = excluded.welcome_text,
         ticker_text = excluded.ticker_text, updated_at = excluded.updated_at`,
      outletId, next.enabled ? 1 : 0, next.theme, next.showItems ? 1 : 0, next.thankYouSeconds, next.slideSeconds, next.welcomeText, next.tickerText, now(),
    )
    return { config: readConfig(sql, outletId).config }
  })
  if (!('error' in result)) notifyOutlet(state, outletId)
  return result
}

/**
 * Sets which bill the cashier is working on (or null when idle) on the screen they picked (`screenId`), or on every
 * customer screen of the outlet when they picked none. Cashiers, supervisors, company admins.
 */
export function setActiveDisplayBill(storage: Storage, state: DurableObjectState, userId: number, outletId: number, value: unknown): { ok: true } | RestoError {
  const body = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const billId = body.billId === null ? null : parseId(body.billId)
  if (body.billId !== null && billId === null) return { error: 'ID pesanan tidak valid.', status: 400 }
  const screenId = body.screenId === undefined || body.screenId === null ? null : parseId(body.screenId)
  if (body.screenId !== undefined && body.screenId !== null && screenId === null) return { error: 'ID layar tidak valid.', status: 400 }
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    if (billId !== null && !sql.exec('SELECT 1 FROM resto_bills WHERE id = ? AND outlet_id = ?', billId, outletId).toArray().length) return notFound
    const changed = sql.exec(`UPDATE resto_screens SET active_bill_id = ? WHERE outlet_id = ? AND revoked_at IS NULL AND kind = 'customer'${screenId === null ? '' : ' AND id = ?'} RETURNING id`,
      ...(screenId === null ? [billId, outletId] : [billId, outletId, screenId])).toArray()
    if (screenId !== null && !changed.length) return notFound
    return { ok: true as const }
  })
  if (!('error' in result)) notifyOutlet(state, outletId)
  return result
}

/** Adds a promo slide image (JPEG/PNG/WebP, max 1.5 MB, max 8 slides per outlet). Supervisors and company admins. */
export function addDisplaySlide(storage: Storage, state: DurableObjectState, userId: number, outletId: number, bytes: Uint8Array): { slide: CustomerDisplaySlide } | RestoError {
  if (!bytes.length || bytes.length > SLIDE_MAX_BYTES) return { error: 'Ukuran gambar maksimal 1,5 MB.', status: 400 }
  const mime = detectSlideMime(bytes)
  if (!mime) return { error: 'Format gambar harus JPG, PNG, atau WebP.', status: 400 }
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const count = sql.exec<{ n: number }>('SELECT count(*) AS n FROM resto_display_slides WHERE outlet_id = ?', outletId).one().n
    if (count >= MAX_DISPLAY_SLIDES) return { error: `Maksimal ${MAX_DISPLAY_SLIDES} gambar slideshow per outlet.`, status: 400 }
    const maxOrder = sql.exec<{ m: number | null }>('SELECT max(sort_order) AS m FROM resto_display_slides WHERE outlet_id = ?', outletId).one().m ?? -1
    const row = sql.exec<{ id: number; sort_order: number }>(
      'INSERT INTO resto_display_slides (outlet_id, mime, sort_order) VALUES (?, ?, ?) RETURNING id, sort_order',
      outletId, mime, maxOrder + 1,
    ).one()
    for (let seq = 0; seq * SLIDE_CHUNK < bytes.length; seq++) {
      sql.exec('INSERT INTO resto_display_slide_chunks (slide_id, seq, data) VALUES (?, ?, ?)', row.id, seq, bytes.slice(seq * SLIDE_CHUNK, (seq + 1) * SLIDE_CHUNK))
    }
    return { slide: { id: row.id, sortOrder: row.sort_order } }
  })
  if (!('error' in result)) notifyOutlet(state, outletId)
  return result
}

/** Moves a slide one step left or right. Supervisors and company admins. */
export function moveDisplaySlide(storage: Storage, state: DurableObjectState, userId: number, outletId: number, slideId: number, value: unknown): { slides: CustomerDisplaySlide[] } | RestoError {
  const dir = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>).direction : null
  if (dir !== 'prev' && dir !== 'next') return { error: 'Arah urutan tidak valid.', status: 400 }
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const slides = readSlides(sql, outletId)
    const idx = slides.findIndex(s => s.id === slideId)
    if (idx === -1) return notFound
    const swap = dir === 'prev' ? idx - 1 : idx + 1
    if (swap >= 0 && swap < slides.length) {
      const next = [...slides]
      ;[next[idx], next[swap]] = [next[swap], next[idx]]
      next.forEach((s, i) => sql.exec('UPDATE resto_display_slides SET sort_order = ? WHERE id = ?', i, s.id))
    }
    return { slides: readSlides(sql, outletId) }
  })
  if (!('error' in result)) notifyOutlet(state, outletId)
  return result
}

/** Deletes a promo slide. Supervisors and company admins. */
export function deleteDisplaySlide(storage: Storage, state: DurableObjectState, userId: number, outletId: number, slideId: number): { id: number } | RestoError {
  const result = storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const deleted = sql.exec<{ id: number }>('DELETE FROM resto_display_slides WHERE id = ? AND outlet_id = ? RETURNING id', slideId, outletId).toArray()[0]
    return deleted ? { id: deleted.id } : notFound
  })
  if (!('error' in result)) notifyOutlet(state, outletId)
  return result
}

/** The image of a slide of this outlet, put together from its pieces. */
function slideImage(sql: SqlStorage, outletId: number, slideId: number): { mime: string; data: Uint8Array } | RestoError {
  const slide = sql.exec<{ mime: string }>('SELECT mime FROM resto_display_slides WHERE id = ? AND outlet_id = ?', slideId, outletId).toArray()[0]
  if (!slide) return notFound
  const chunks = sql.exec<{ data: ArrayBuffer }>('SELECT data FROM resto_display_slide_chunks WHERE slide_id = ? ORDER BY seq', slideId).toArray().map(c => new Uint8Array(c.data))
  const data = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0))
  chunks.reduce((at, c) => { data.set(c, at); return at + c.length }, 0)
  return { mime: slide.mime, data }
}

/** Reads a slide image for an authenticated outlet member. */
export function readOutletSlideImage(sql: SqlStorage, userId: number, outletId: number, slideId: number): { mime: string; data: Uint8Array } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  return slideImage(sql, outletId, slideId)
}

/** Reads a slide image for a paired customer screen. */
export function readScreenSlideImage(sql: SqlStorage, tokenHash: string, slideId: number): { mime: string; data: Uint8Array } | RestoError {
  if (!HASH.test(tokenHash)) return { error: 'Layar belum dipasangkan.', status: 401 }
  const screen = sql.exec<{ outlet_id: number }>('SELECT outlet_id FROM resto_screens WHERE token_hash = ? AND kind = ? AND revoked_at IS NULL', tokenHash, 'customer').toArray()[0]
  if (!screen) return { error: 'Layar pelanggan belum dipasangkan atau sudah dicabut.', status: 401 }
  return slideImage(sql, screen.outlet_id, slideId)
}

/** Live payload for a paired customer display screen. Updates last_seen_at at most once per minute. */
export function screenCustomerView(storage: Storage, tokenHash: string): KioskCustomerView | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    if (!HASH.test(tokenHash)) return { error: 'Layar pelanggan belum dipasangkan atau sudah dicabut.', status: 401 }
    const screen = sql.exec<{ id: number; outlet_id: number; outlet_name: string; outlet_code: string; name: string; last_seen_at: string | null; active_bill_id: number | null }>(
      `SELECT s.id, s.outlet_id, o.name AS outlet_name, o.code AS outlet_code, s.name, s.last_seen_at, s.active_bill_id
       FROM resto_screens s JOIN resto_outlets o ON o.id = s.outlet_id
       WHERE s.token_hash = ? AND s.kind = 'customer' AND s.revoked_at IS NULL AND o.active = 1`,
      tokenHash,
    ).toArray()[0]
    if (!screen) return { error: 'Layar pelanggan belum dipasangkan atau sudah dicabut.', status: 401 }
    if (!screen.last_seen_at || Date.now() - Date.parse(screen.last_seen_at) >= SEEN_EVERY_MS) {
      sql.exec('UPDATE resto_screens SET last_seen_at = ? WHERE id = ?', now(), screen.id)
    }
    const { config } = readConfig(sql, screen.outlet_id)
    const activeBillId = screen.active_bill_id
    let bill: CustomerDisplayBill | null = null
    if (config.enabled && activeBillId !== null) {
      const loaded = loadBill(sql, screen.outlet_id, activeBillId)
      if (loaded && (loaded.status === 'OPEN' || loaded.status === 'PAID') && !loaded.refund) {
        const items = loaded.items
          .filter(i => i.status !== 'CANCELED' && i.status !== 'VOID')
          .map(i => ({ id: i.id, name: i.name, qty: i.qty, unitPrice: i.unitPrice, lineTotal: i.lineTotal, modifiers: i.modifiers.map(m => m.name) }))
        if (items.length > 0 || loaded.status === 'PAID') {
          bill = {
            id: loaded.id,
            number: loaded.number,
            status: loaded.status,
            serviceType: loaded.serviceType,
            tableLabel: loaded.tableLabel,
            total: loaded.total,
            charges: loaded.charges,
            settledAt: loaded.settlement?.settledAt ?? null,
            cashChange: loaded.settlement?.cashChange ?? null,
            items,
          }
        }
      }
    }
    return { screenName: screen.name, outletName: screen.outlet_name, outletCode: screen.outlet_code, config, bill }
  })
}
