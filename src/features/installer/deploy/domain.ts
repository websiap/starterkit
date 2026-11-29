// A custom domain for an installed app, through the relay: pick one of the account's active Cloudflare zones, then
// attach `hostname` to the Worker. Cloudflare creates the DNS record and the certificate. The workers.dev address
// stays active; removing a domain is left to the Cloudflare dashboard (the relay never deletes).
import type { Installation } from '../contract'
import { ok, type Cf } from './cloudflare'

export type Zone = { id: string; name: string }
export type WorkerDomain = { id: string; hostname: string; zoneName: string }

const PAGE = 50
const MAX_PAGES = 20 // 1000 zones: more is not a person picking from a list

/** The account's active zones (domains already on Cloudflare), by name. Needs the token's Zone read permission. */
export async function listZones(cf: Cf, accountId: string): Promise<Zone[]> {
  const zones: Zone[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const found = ok<Zone[] | null>(await cf({ method: 'GET', path: `/zones?account.id=${accountId}&status=active&per_page=${PAGE}&page=${page}` }), 'Membaca daftar domain') ?? []
    zones.push(...found.map(({ id, name }) => ({ id, name })))
    if (found.length < PAGE) break
  }
  return zones.sort((a, b) => a.name.localeCompare(b.name))
}

/** The custom domains this Worker already answers on. */
export async function listDomains(cf: Cf, accountId: string, workerName: string): Promise<WorkerDomain[]> {
  const found = ok<{ id: string; hostname: string; service: string; zone_name?: string }[] | null>(
    await cf({ method: 'GET', path: `/accounts/${accountId}/workers/domains?service=${workerName}` }), 'Membaca domain Worker') ?? []
  return found.filter(entry => entry.service === workerName).map(entry => ({ id: entry.id, hostname: entry.hostname, zoneName: entry.zone_name ?? '' }))
}

/** Refreshes the display address from Cloudflare, not from a hostname supplied by the browser. */
export async function syncCustomDomain(token: string, accountId: string, workerName: string): Promise<Pick<Installation, 'custom_domain'> | null> {
  const response = await fetch('/api/installations/domain', {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId, workerName }),
  })
  if (!response.ok) { await response.body?.cancel(); return null }
  return response.json()
}

/** `prefix.zone`, or the zone itself for an empty prefix; a bare lower-case hostname, or an Indonesian error. Pure. */
export function hostnameIn(zone: Zone, prefix: string): string {
  const label = prefix.trim().toLowerCase().replace(/\.$/, '')
  if (label.includes('.') || /[/:*?#\s]/.test(label)) throw new Error('Isi satu bagian subdomain saja, misalnya "toko", atau kosongkan untuk memakai domain utama.')
  const hostname = label ? `${label}.${zone.name}` : zone.name
  if (hostname.length > 253 || hostname.split('.').some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) {
    throw new Error('Subdomain tidak valid. Pakai huruf, angka, dan tanda hubung.')
  }
  return hostname
}

/** Attaches `hostname` (inside `zone`) to the Worker. Safe to repeat: Cloudflare keeps one entry per hostname. */
export async function attachDomain(cf: Cf, accountId: string, workerName: string, zone: Zone, prefix: string): Promise<string> {
  const hostname = hostnameIn(zone, prefix)
  ok(await cf({ method: 'PUT', path: `/accounts/${accountId}/workers/domains`, json: { hostname, service: workerName, zone_id: zone.id, environment: 'production' } }), `Memasang ${hostname}`)
  return hostname
}
