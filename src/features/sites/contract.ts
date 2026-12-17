// Shared by client and server: no React, Hono, or database imports.
import type { AuthRole } from '@/features/auth/contract'

export type SiteStatus = 'pending' | 'connected' | 'error' | 'paused'

/** A site as the API returns it. The private key never leaves the Durable Object. */
export type Site = {
  id: number
  name: string
  url: string | null
  ajax_url: string | null
  status: SiteStatus
  error: string | null
  public_key: string
  login_user: string | null
  notes: string
  last_sync_at: string | null
  created_at: string
}

/** Who acts: a signed-in account. Only an admin sees or changes sites (SPEC section 2). */
export type Actor = { id: number; role: AuthRole; name: string }

export const SITE_LIMITS = { name: 100, url: 2000 } as const

export const SITE_MESSAGES = {
  notFound: 'Situs tidak ditemukan.',
  badAddress: 'Alamat situs harus HTTPS dan bisa dibuka dari internet.',
  alreadyConnected: 'Situs ini sudah terhubung.',
  badCode: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.',
  notEnrolled: 'Situs belum terhubung. Tempel kode koneksi di WordPress situs.',
} as const

/** A site's name: trimmed, 1 to 100 characters. Null when it is not. */
export function parseSiteName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name && name.length <= SITE_LIMITS.name ? name : null
}

// Address check, adapted from flowkit's `apps/ssrf.ts`: the Worker only calls sites that are public and HTTPS.
// The URL parser has already turned numeric forms (`2130706433`, `0x7f.1`, `::ffff:127.0.0.1`) into the canonical
// dotted or hex form checked below. A public name that resolves to a private address is left to Cloudflare, which
// does not let a Worker reach private networks.
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback', 'metadata', 'instance-data'])
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa', '.test', '.invalid', '.example']

function isReservedIpv4(host: string): boolean {
  const m = IPV4.exec(host)
  if (!m) return false
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) // shared address space (CGNAT)
    || (a === 169 && b === 254) // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) // IETF protocol assignments, documentation
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) // documentation
}

/** Every IPv6 literal is refused: WordPress sites are reached by name, and that leaves no mapped or tunnelled form to miss. */
const isIpv6 = (host: string) => host.startsWith('[')

/** A public `https://` address without credentials, or null. Used for a site's home address and its `admin-ajax.php`. */
export function parseSiteAddress(value: unknown): URL | null {
  if (typeof value !== 'string' || !value.trim() || value.length > SITE_LIMITS.url) return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix))) return null
  if (isIpv6(host) || isReservedIpv4(host)) return null
  return url
}

/** A connection code is valid 30 minutes and works once (SPEC section 4). */
export const ENROLL_TOKEN_MS = 30 * 60_000

/** What the add and reconnect dialogs show once. `public_key` is the key the code installs. */
export type EnrollTicket = { site: Site; code: string; public_key: string; expires_at: string }

/** What the connector sends to `POST /api/connector/enroll` (wordpress/jagawp-connector/includes/enroll.php). */
export type EnrollInput = { token: string; site: number; home_url: string; ajax_url: string; user: string; wp: string; php: string; connector: string }

/** The result of asking a site something, as the site page shows it. */
export type PingResult = { ok: true; site: Site } | { ok: false; site: Site; error: string }

/** The result of removing a site: whether the connector forgot its key. */
export type RemoveResult = { removed: true; forgotten: boolean }

const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value : null

/**
 * Checks what a connector sent. Addresses are normalized: no query or fragment, the home address without a trailing
 * slash. Returns a message when the input cannot be used.
 */
export function parseEnrollInput(value: unknown): EnrollInput | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: SITE_MESSAGES.badCode }
  const v = value as Record<string, unknown>
  if (typeof v.token !== 'string' || !/^[a-f0-9]{64}$/.test(v.token) || !Number.isSafeInteger(v.site) || (v.site as number) < 1) return { error: SITE_MESSAGES.badCode }
  const home = parseSiteAddress(v.home_url)
  const ajax = parseSiteAddress(v.ajax_url)
  if (!home || !ajax || !ajax.pathname.endsWith('/admin-ajax.php')) return { error: SITE_MESSAGES.badAddress }
  const user = text(v.user, 60)
  if (!user) return { error: SITE_MESSAGES.badCode }
  return {
    token: v.token, site: v.site as number,
    home_url: `${home.origin}${home.pathname}`.replace(/\/+$/, ''),
    ajax_url: `${ajax.origin}${ajax.pathname}`,
    user, wp: text(v.wp, 40) ?? '', php: text(v.php, 40) ?? '', connector: text(v.connector, 40) ?? '',
  }
}
