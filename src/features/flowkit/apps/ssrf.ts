// SSRF guard for outbound HTTP requests made by Flowkit steps.
// Blocks loopback, RFC1918 private networks, link-local / cloud metadata addresses, and internal hostnames.

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
])

function isPrivateIpv4(host: string): boolean {
  const m = IPV4.exec(host)
  if (!m) return false
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
  if (octets.some(o => o < 0 || o > 255)) return true
  const [a, b] = octets as [number, number, number, number]
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a >= 224) return true // multicast & reserved
  return false
}

function isPrivateIpv6(host: string): boolean {
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1).toLowerCase() : host.toLowerCase()
  if (!bare.includes(':')) return false
  if (bare === '::' || bare === '::1') return true
  if (bare.startsWith('fc') || bare.startsWith('fd')) return true // unique local
  if (bare.startsWith('fe8') || bare.startsWith('fe9') || bare.startsWith('fea') || bare.startsWith('feb')) return true // link-local
  if (bare.startsWith('::ffff:')) {
    const mapped = bare.slice(7)
    if (isPrivateIpv4(mapped)) return true
  }
  return false
}

/** Validate an outbound URL string and return the parsed URL, or throw a descriptive error. */
export function assertSafeUrl(raw: unknown): URL {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('URL tujuan wajib diisi.')
  }
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error('URL tujuan tidak valid.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.')
  }
  if (url.username || url.password) {
    throw new Error('URL tidak boleh menyertakan kredensial inline.')
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    throw new Error(`Host tujuan "${host}" diblokir demi keamanan (SSRF).`)
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
    throw new Error(`Alamat IP privat/lokal "${host}" diblokir demi keamanan (SSRF).`)
  }
  // Reject integer/octal/hex IP encodings like http://2130706433 or http://0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    throw new Error(`Format host numerik "${host}" diblokir demi keamanan (SSRF).`)
  }
  return url
}
