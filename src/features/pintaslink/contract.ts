// Shared by client and server: no React, Hono, or database imports. The rules are in docs/pintaslink/SPEC.md.

export const LINK_STATES = ['active', 'archived', 'off'] as const
export type LinkState = typeof LINK_STATES[number]

export type Link = {
  id: number
  code: string
  destination: string
  title: string
  state: LinkState
  tags: string[]
  qr: QrStyle
  clicks: number
  scans: number
  created_at: string
  updated_at: string
}

/** How a link's QR code looks. `margin` is the quiet zone in modules; the standard asks for 4. */
export type QrStyle = { fg: string; bg: string; margin: number; ecc: 'L' | 'M' | 'Q' | 'H' }
export const QR_DEFAULT: QrStyle = { fg: '#000000', bg: '#ffffff', margin: 4, ecc: 'M' }
export const QR_MARGIN = { min: 0, recommended: 4, max: 10 } as const
export const QR_MIN_CONTRAST = 4.5

export type LinkInput = { destination: string; title: string; tags: string[]; /** '' asks for an automatic code. */ code: string }
/** What an edit may change. The code never changes: it may be printed somewhere. */
export type LinkPatch = Partial<Pick<Link, 'destination' | 'title' | 'tags' | 'state' | 'qr'>>

export const LINK_LIMITS = { destination: 2048, title: 200, tags: 10, tag: 30, codeMin: 3, codeMax: 50 } as const

/** Without 0 1 i l o, which are easily misread from print. */
export const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'
export const CODE_LENGTH = 6
const CODE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/

/**
 * First path segments the Worker serves itself, plus a few kept for later. `links.test.ts` compares this list with the
 * registered routes, so a page added by the starter cannot be hidden by a link unnoticed.
 */
export const RESERVED_CODES: ReadonlySet<string> = new Set([
  'login', 'setup', 'signup', 'password', 'recover', 'app', 'admin', 'api', 'mcp', 'oauth', 'assets', 'brand', 'notes',
  'src', 'panduan', 'qr', 'link', 'links', 'static', 'public', 'robots', 'favicon', 'index',
])

/** A code as it is stored and looked up: links do not distinguish upper and lower case. */
export const normalizeCode = (value: string) => value.trim().toLowerCase()
export const isCode = (value: string) => value.length >= LINK_LIMITS.codeMin && value.length <= LINK_LIMITS.codeMax && CODE.test(value)

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

export function parseCode(value: unknown): Parsed<string> {
  if (value === undefined || value === null) return { ok: true, value: '' }
  if (typeof value !== 'string') return fail('Kode tidak valid.')
  const code = normalizeCode(value)
  if (!code) return { ok: true, value: '' }
  if (!isCode(code)) return fail(`Kode berisi ${LINK_LIMITS.codeMin}–${LINK_LIMITS.codeMax} huruf, angka, atau tanda - dan _ di antaranya.`)
  if (RESERVED_CODES.has(code)) return fail(`Kode “${code}” dipakai oleh aplikasi. Pilih kode lain.`)
  return { ok: true, value: code }
}

/** An address a link may lead to: http(s), no credentials. `example.com/x` gets `https://`. */
export function parseDestination(value: unknown): Parsed<string> {
  if (typeof value !== 'string' || !value.trim()) return fail('Isi alamat tujuan.')
  const text = value.trim()
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(text)?.[1]?.toLowerCase()
  if (scheme && scheme !== 'http' && scheme !== 'https') return fail('Alamat tujuan harus diawali http:// atau https://.')
  let url: URL
  try { url = new URL(scheme ? text : `https://${text}`) } catch { return fail('Alamat tujuan tidak valid.') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('Alamat tujuan harus diawali http:// atau https://.')
  if (url.username || url.password) return fail('Alamat tujuan tidak boleh berisi nama pengguna atau kata sandi.')
  if (!/[.:]/.test(url.hostname) && url.hostname !== 'localhost') return fail('Alamat tujuan tidak valid.')
  if (url.href.length > LINK_LIMITS.destination) return fail(`Alamat tujuan maksimal ${LINK_LIMITS.destination.toLocaleString('id-ID')} karakter.`)
  return { ok: true, value: url.href }
}

function parseTitle(value: unknown): Parsed<string> {
  if (value === undefined || value === null) return { ok: true, value: '' }
  if (typeof value !== 'string' || value.trim().length > LINK_LIMITS.title) return fail(`Judul maksimal ${LINK_LIMITS.title} karakter.`)
  return { ok: true, value: value.trim() }
}

/** Trims, drops empty ones and repeats (ignoring case), keeps the order typed. */
function parseTags(value: unknown): Parsed<string[]> {
  if (value === undefined || value === null) return { ok: true, value: [] }
  if (!Array.isArray(value) || value.some(tag => typeof tag !== 'string')) return fail('Tag tidak valid.')
  const tags = new Map<string, string>()
  for (const raw of value as string[]) {
    const tag = raw.trim()
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
  }
  const list = [...tags.values()]
  if (list.length > LINK_LIMITS.tags || list.some(tag => tag.length > LINK_LIMITS.tag || tag.includes(','))) {
    return fail(`Tag maksimal ${LINK_LIMITS.tags}, masing-masing ${LINK_LIMITS.tag} karakter tanpa koma.`)
  }
  return { ok: true, value: list }
}

/** WCAG relative luminance of `#rrggbb`. */
function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map(at => {
    const channel = parseInt(color.slice(at, at + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Many scanners fail on light codes over a dark ground and on weak contrast, so both are refused. */
export function parseQrStyle(value: unknown): Parsed<QrStyle> {
  if (!isObject(value)) return fail('Gaya QR tidak valid.')
  const { fg, bg, margin, ecc } = value
  const color = (text: unknown): text is string => typeof text === 'string' && /^#[0-9a-f]{6}$/i.test(text)
  if (!color(fg) || !color(bg)) return fail('Warna QR tidak valid.')
  if (typeof margin !== 'number' || !Number.isInteger(margin) || margin < QR_MARGIN.min || margin > QR_MARGIN.max) return fail(`Tepi QR harus ${QR_MARGIN.min}–${QR_MARGIN.max}.`)
  if (ecc !== 'L' && ecc !== 'M' && ecc !== 'Q' && ecc !== 'H') return fail('Ketahanan QR tidak valid.')
  if ((luminance(bg) + 0.05) / (luminance(fg) + 0.05) < QR_MIN_CONTRAST) return fail('QR sulit dibaca kamera: warna kode harus jauh lebih gelap dari latarnya.')
  return { ok: true, value: { fg: fg.toLowerCase(), bg: bg.toLowerCase(), margin, ecc } }
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function parseLinkInput(value: unknown): Parsed<LinkInput> {
  if (!isObject(value)) return fail('Isi alamat tujuan.')
  const destination = parseDestination(value.destination)
  if (!destination.ok) return destination
  const code = parseCode(value.code)
  if (!code.ok) return code
  const title = parseTitle(value.title)
  if (!title.ok) return title
  const tags = parseTags(value.tags)
  if (!tags.ok) return tags
  return { ok: true, value: { destination: destination.value, code: code.value, title: title.value, tags: tags.value } }
}

/** Reads an edit: only the fields sent change. */
export function parseLinkPatch(value: unknown): Parsed<LinkPatch> {
  if (!isObject(value)) return fail('Perubahan tidak valid.')
  if ('code' in value) return fail('Kode tidak bisa diubah setelah link dibuat.')
  const patch: LinkPatch = {}
  if ('destination' in value) { const read = parseDestination(value.destination); if (!read.ok) return read; patch.destination = read.value }
  if ('title' in value) { const read = parseTitle(value.title); if (!read.ok) return read; patch.title = read.value }
  if ('tags' in value) { const read = parseTags(value.tags); if (!read.ok) return read; patch.tags = read.value }
  if ('state' in value) {
    if (!(LINK_STATES as readonly unknown[]).includes(value.state)) return fail('Status tidak valid.')
    patch.state = value.state as LinkState
  }
  if ('qr' in value) { const read = parseQrStyle(value.qr); if (!read.ok) return read; patch.qr = read.value }
  if (!Object.keys(patch).length) return fail('Tidak ada perubahan.')
  return { ok: true, value: patch }
}

/** The host shown for a link without a title. */
export const hostOf = (destination: string) => { try { return new URL(destination).host.replace(/^www\./, '') } catch { return destination } }

// --- Statistics ---

export const DIMENSIONS = ['country', 'city', 'device', 'browser', 'referrer'] as const
export type Dimension = typeof DIMENSIONS[number]
/** The value the visits outside the top ones are summed under. '' stands for an unknown value. */
export const OTHER = '~other'
export const STATS_MAX_DAYS = 366
export const STATS_DEFAULT_DAYS = 30

/** `visitors` are distinct per link and day: summed over days, a person who comes back counts again. */
export type Totals = { clicks: number; scans: number; visitors: number }
export type DayStats = Totals & { day: string }
export type Share = { value: string; visits: number }
export type Stats = {
  from: string
  to: string
  today: string
  totals: Totals
  days: DayStats[]
  breakdown: Record<Dimension, Share[]>
  /** The most visited links of the period; empty for one link's statistics. */
  top: { id: number; code: string; title: string; visits: number }[]
}

// --- Days. The time zones offered have no daylight saving, so a fixed offset is exact. ---

export const ZONES = { 'Asia/Jakarta': 7, 'Asia/Makassar': 8, 'Asia/Jayapura': 9 } as const
export type Zone = keyof typeof ZONES
const HOUR = 3_600_000
export const DAY_MS = 24 * HOUR

/** The calendar day of a moment in a zone, `YYYY-MM-DD`. */
export const dayOf = (at: number, zone: Zone) => new Date(at + ZONES[zone] * HOUR).toISOString().slice(0, 10)
/** The moment a calendar day starts in a zone. */
export const dayStart = (day: string, zone: Zone) => Date.parse(`${day}T00:00:00Z`) - ZONES[zone] * HOUR
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
export const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const at = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value
}
