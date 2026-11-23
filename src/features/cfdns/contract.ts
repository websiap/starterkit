// Shared by client and server: no React, Hono, or database imports.

export const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'SRV', 'CAA'] as const
export type RecordType = (typeof RECORD_TYPES)[number]
export const PROXIABLE: readonly RecordType[] = ['A', 'AAAA', 'CNAME']

export type DnsRecord = {
  id: string
  type: RecordType | string
  name: string
  content: string
  proxied: boolean
  proxiable: boolean
  ttl: number
  priority: number | null
  /** SRV and CAA parts, as Cloudflare gives them. */
  data: Record<string, string | number> | null
  /** The tunnel ID when this is a CNAME to <tunnel>.cfargotunnel.com: managed from the Tunnel page, read-only here. */
  tunnel: string | null
  /** The Worker serving this hostname as a custom domain. */
  worker: string | null
}

export type ZoneRecords = { zone: { zone_id: string; name: string; account_id: string; account_name: string }; records: DnsRecord[]; canEdit: boolean }

export type DnsZone = { zone_id: string; name: string; status: string; plan: string; account_id: string; account_name: string; records: number; canEdit: boolean }

export type RecordHit = { record_id: string; zone_id: string; zone_name: string; account_id: string; account_name: string; type: string; name: string; content: string }

const TUNNEL = /^([0-9a-f-]{36})\.cfargotunnel\.com\.?$/i
export const tunnelOf = (type: string, content: string) => (type === 'CNAME' ? TUNNEL.exec(content)?.[1]?.toLowerCase() ?? null : null)

/** What the record form sends. `name` is relative to the zone ("@" or empty for the apex) or a full name in it. */
export type RecordInput = {
  type: RecordType
  name: string
  content: string
  ttl: number
  proxied: boolean
  priority?: number
  srv?: { priority: number; weight: number; port: number; target: string }
  caa?: { flags: number; tag: 'issue' | 'issuewild' | 'iodef'; value: string }
}

const HOST = /^(?=.{1,253}$)([a-z0-9_*](?:[a-z0-9_-]{0,61}[a-z0-9_])?)(\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*\.?$/i
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
const IPV6 = /^[0-9a-f:.]+$/i
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null)

/** Validates the record form. Returns an Indonesian error message, or the clean input. */
export function parseRecordInput(value: unknown): RecordInput | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Data tidak valid.'
  const v = value as Record<string, unknown>
  const type = v.type as RecordType
  if (!RECORD_TYPES.includes(type)) return 'Tipe record tidak didukung.'
  const name = typeof v.name === 'string' ? v.name.trim().toLowerCase() : ''
  if (name && name !== '@' && !HOST.test(name)) return 'Nama tidak valid. Pakai huruf, angka, tanda hubung, atau @ untuk domain utama.'
  const ttl = v.ttl === 1 ? 1 : int(v.ttl, 60, 86400)
  if (ttl === null) return 'TTL harus Otomatis atau 60–86400 detik.'
  const proxied = PROXIABLE.includes(type) && v.proxied === true
  const content = typeof v.content === 'string' ? v.content.trim() : ''
  const input: RecordInput = { type, name: name || '@', content, ttl: proxied ? 1 : ttl, proxied }
  switch (type) {
    case 'A': return IPV4.test(content) ? input : 'Isi record A harus alamat IPv4, misalnya 203.0.113.10.'
    case 'AAAA': return IPV6.test(content) && content.includes(':') ? input : 'Isi record AAAA harus alamat IPv6.'
    case 'CNAME': case 'NS': return HOST.test(content) ? input : 'Isi harus nama host, misalnya contoh.id.'
    case 'TXT': return content && content.length <= 2048 ? input : 'Isi TXT wajib diisi (maks. 2048 karakter).'
    case 'MX': {
      const priority = int(v.priority, 0, 65535)
      if (priority === null) return 'Prioritas MX harus 0–65535.'
      return HOST.test(content) ? { ...input, priority } : 'Mail server harus nama host.'
    }
    case 'SRV': {
      const s = (v.srv ?? {}) as Record<string, unknown>
      const priority = int(s.priority, 0, 65535), weight = int(s.weight, 0, 65535), port = int(s.port, 0, 65535)
      const target = typeof s.target === 'string' ? s.target.trim() : ''
      if (priority === null || weight === null || port === null || !HOST.test(target)) return 'SRV butuh prioritas, bobot, port (0–65535), dan target nama host.'
      if (!/^_[a-z0-9-]+\._(tcp|udp|tls)(\.|$)/i.test(name)) return 'Nama SRV harus diawali _layanan._protokol, misalnya _sip._tcp.'
      return { ...input, content: '', srv: { priority, weight, port, target } }
    }
    case 'CAA': {
      const c = (v.caa ?? {}) as Record<string, unknown>
      const flags = int(c.flags, 0, 255), tag = c.tag, val = typeof c.value === 'string' ? c.value.trim() : ''
      if (flags === null || (tag !== 'issue' && tag !== 'issuewild' && tag !== 'iodef') || !val) return 'CAA butuh flags (0–255), tag (issue, issuewild, iodef), dan nilai.'
      return { ...input, content: '', caa: { flags, tag, value: val } }
    }
  }
}

/** The full record name: "@" is the apex, a name already inside the zone stays, anything else is a subdomain. */
export function fullName(name: string, zone: string): string {
  const n = name.replace(/\.$/, '').toLowerCase()
  if (!n || n === '@' || n === zone) return zone
  return n.endsWith(`.${zone}`) ? n : `${n}.${zone}`
}

/** The Cloudflare request body for an input. */
export function cfBody(input: RecordInput, zone: string): Record<string, unknown> {
  const base = { type: input.type, name: fullName(input.name, zone), ttl: input.ttl }
  if (input.srv) return { ...base, data: input.srv }
  if (input.caa) return { ...base, data: input.caa }
  return { ...base, content: input.content, ...(PROXIABLE.includes(input.type) ? { proxied: input.proxied } : {}), ...(input.type === 'MX' ? { priority: input.priority } : {}) }
}

/** One line for the activity log: "A www.contoh.id → 203.0.113.10 · proxied". */
export function describe(r: { type: string; name: string; content: string; proxied?: boolean; priority?: number | null }): string {
  return `${r.type} ${r.name} → ${r.priority != null && r.type === 'MX' ? `${r.priority} ` : ''}${r.content}${r.proxied ? ' · proxied' : ''}`
}
