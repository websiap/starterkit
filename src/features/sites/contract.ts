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
