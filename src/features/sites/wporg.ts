// wordpress.org's directory, for the Pasang plugin and Pasang tema dialogs (SPEC section 10). The Worker asks
// api.wordpress.org itself: never the site, never SQLite. One request per search, and an answer is kept a few minutes in
// this isolate, so typing and opening the dialog again cost few requests (Free-Plan discipline, AGENTS.md).
import { SITE_LIMITS, WPORG_SEARCH, WPORG_SLUG, type ManageKind, type WporgResult } from './contract'

const API = 'https://api.wordpress.org'
const KEPT_MS = 10 * 60_000
const KEPT_SEARCHES = 100
const TIMEOUT_MS = 8_000
const kept = new Map<string, { at: number; results: WporgResult[] }>()

/** wordpress.org did not answer, or not with a listing. */
export class WporgDown extends Error {}

/**
 * The plugins or themes the directory lists for a search; an empty query lists the popular ones. Throws `WporgDown`
 * (nothing is kept then, so the next try asks again).
 */
export async function searchWporg(kind: ManageKind, query: string): Promise<WporgResult[]> {
  const q = query.trim().replace(/\s+/g, ' ')
  const key = `${kind}\n${q.toLowerCase()}`
  const hit = kept.get(key)
  if (hit && Date.now() - hit.at < KEPT_MS) return hit.results
  const results = await ask(kind, q)
  kept.delete(key)
  kept.set(key, { at: Date.now(), results })
  // A Map lists its keys oldest first.
  if (kept.size > KEPT_SEARCHES) kept.delete(kept.keys().next().value!)
  return results
}

async function ask(kind: ManageKind, q: string): Promise<WporgResult[]> {
  const params = new URLSearchParams({ action: kind === 'plugin' ? 'query_plugins' : 'query_themes', 'request[per_page]': String(WPORG_SEARCH.results) })
  params.set(q ? 'request[search]' : 'request[browse]', q || 'popular')
  let response: Response
  try {
    response = await fetch(`${API}/${kind}s/info/1.2/?${params}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new WporgDown('no answer')
  }
  if (!response.ok) throw new WporgDown(`HTTP ${response.status}`)
  const results = parseWporgResults(kind, await response.json().catch(() => null))
  if (!results) throw new WporgDown('not a listing')
  return results
}

/** Keeps what the dialog shows of each entry; null when the answer is not a listing. An entry without a usable slug is left out. */
export function parseWporgResults(kind: ManageKind, body: unknown): WporgResult[] | null {
  const list = (body as Record<string, unknown> | null)?.[`${kind}s`]
  if (!Array.isArray(list)) return null
  const results: WporgResult[] = []
  for (const entry of list) {
    const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    const slug = item.slug
    if (typeof slug !== 'string' || !WPORG_SLUG.test(slug)) continue
    // A plugin's author is a link as HTML; a theme's is an object.
    const author = item.author && typeof item.author === 'object' ? (item.author as Record<string, unknown>).display_name : item.author
    results.push({
      slug,
      name: text(item.name, SITE_LIMITS.component) || slug,
      version: text(item.version, 40),
      author: text(author, 80),
      description: text(kind === 'plugin' ? item.short_description : item.description, 220),
      installs: kind === 'plugin' ? count(item.active_installs) : null,
      rating: count(item.rating, 100),
    })
  }
  return results.slice(0, WPORG_SEARCH.results)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** HTML as plain text: tags dropped, the entities WordPress writes decoded, white space collapsed, cut at `max`. */
function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const plain = value.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? match
    const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  }).replace(/\s+/g, ' ').trim()
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain
}

/** A count or percentage as a number, null when it is not one. */
const count = (value: unknown, max = Infinity) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : null
