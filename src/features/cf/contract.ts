// Shared by client and server: no React, Hono, or database imports.

/** What a token may do in one account, found by probing the API (docs/cf-manager/SPEC.md "Tokens and accounts"). */
export const PERMS = ['zone', 'dns', 'tunnel', 'account', 'workers', 'routes', 'ci', 'analytics'] as const
export type Perm = (typeof PERMS)[number]

export const PERM_INFO: Record<Perm, { label: string; scope: 'Account' | 'Zone'; level: 'Read' | 'Edit'; usedFor: string }> = {
  zone: { label: 'Zone', scope: 'Zone', level: 'Read', usedFor: 'daftar domain (wajib)' },
  dns: { label: 'DNS', scope: 'Zone', level: 'Edit', usedFor: 'DNS dan DNS otomatis tunnel' },
  tunnel: { label: 'Cloudflare Tunnel', scope: 'Account', level: 'Edit', usedFor: 'Tunnel' },
  account: { label: 'Account Settings', scope: 'Account', level: 'Read', usedFor: 'nama akun' },
  workers: { label: 'Workers Scripts', scope: 'Account', level: 'Read', usedFor: 'Workers dan badge Worker di DNS' },
  routes: { label: 'Workers Routes', scope: 'Zone', level: 'Read', usedFor: 'route Workers' },
  ci: { label: 'Workers Builds Configuration', scope: 'Account', level: 'Read', usedFor: 'repo GitHub dan build Worker (Workers Builds)' },
  analytics: { label: 'Account Analytics', scope: 'Account', level: 'Read', usedFor: 'statistik pemakaian & kuota akun (Workers, DO, R2, AI)' },
}

/** The pre-filled "create token" link with every permission above, so a token is made once. */
export const TOKEN_LINK = 'https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=' + encodeURIComponent(JSON.stringify([
  { key: 'argotunnel', type: 'edit' }, { key: 'dns', type: 'edit' }, { key: 'zone', type: 'read' },
  { key: 'account_settings', type: 'read' }, { key: 'workers_scripts', type: 'read' }, { key: 'workers_routes', type: 'read' },
  // Not in Cloudflare's documentation; checked in the dashboard (it pre-fills Workers Builds Configuration: Read).
  { key: 'workers_ci', type: 'read' },
  { key: 'account_analytics', type: 'read' },
])) + '&name=CF%20Manager&accountId=*&zoneId=all'

export type SyncStatus = 'never' | 'ok' | 'partial' | 'error'

export type Account = {
  account_id: string
  name: string
  perms: Perm[]
  synced_at: string | null
  sync_status: SyncStatus
  sync_error: string | null
  queued: boolean
  zones: number
}

export type Token = {
  id: number
  label: string
  last4: string
  status: 'ok' | 'invalid'
  legacy: boolean
  verified_at: string
  accounts: Account[]
}

export type Zone = { zone_id: string; account_id: string; account_name: string; name: string; status: string; plan: string }
export type AccountSummary = { account_id: string; name: string; label: string }

export type Overview = {
  accounts: number
  tokens: number
  /** Every synced account (including ones without zones), for filters across all overview tabs. */
  accountList: AccountSummary[]
  zones: Zone[]
  /** Accounts whose last sync failed or skipped a product, and tokens Cloudflare refused. */
  problems: { account_id: string; name: string; token_id: number; status: SyncStatus | 'invalid'; error: string | null }[]
  last_sync: string | null
  next_sync: string | null
  queued: number
}

export type ActivityKind = 'token' | 'dns' | 'tunnel'
export type Activity = {
  id: number
  at: string
  account_id: string | null
  account_name: string | null
  kind: ActivityKind
  action: string
  target: string
  before: string | null
  after: string | null
}
export type ActivityPage = { items: Activity[]; next: number | null }

/** One account a token reached, as a token check reports it. */
export type FoundAccount = { account_id: string; name: string; perms: Perm[]; taken_by: string | null }
export type TokenResult = { token: Token; skipped: FoundAccount[] }
export type ExportTokenRow = { label: string; last4: string; accounts: string[]; status: 'ok' | 'invalid'; token: string }
export type ExportTokensResult = { rows: ExportTokenRow[] }
export type ImportReport = { label: string; outcome: 'added' | 'present' | 'invalid' | 'none'; accounts: number; message: string | null }[]

export const TOKEN_LIMITS = { label: 80 } as const
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,200}$/

/** A pasted token and its label. Returns an Indonesian error message, or the clean values. */
export function parseTokenInput(value: unknown, needLabel = true): { label: string; token: string } | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Data tidak valid.'
  const { label, token } = value as Record<string, unknown>
  const clean = typeof token === 'string' ? token.trim() : ''
  if (!TOKEN_SHAPE.test(clean)) return 'Tempel API Token Cloudflare (huruf, angka, - dan _, 20–200 karakter). Global API Key tidak didukung.'
  const name = typeof label === 'string' ? label.trim() : ''
  if (needLabel && (!name || name.length > TOKEN_LIMITS.label)) return `Isi label (maks. ${TOKEN_LIMITS.label} karakter).`
  return { label: name, token: clean }
}

/** Rows of the old apps' D1 table `accounts`, for the one-off import. */
export type LegacyRow = { name: string; account_id: string; api_token: string }
export function parseImport(value: unknown): LegacyRow[] | string {
  const rows = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>).rows : null
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) return 'Kirim 1–200 baris akun dari D1 lama.'
  const out: LegacyRow[] = []
  for (const row of rows) {
    const r = row && typeof row === 'object' ? (row as Record<string, unknown>) : {}
    if (typeof r.name !== 'string' || typeof r.account_id !== 'string' || typeof r.api_token !== 'string' || !TOKEN_SHAPE.test(r.api_token.trim())) return 'Setiap baris butuh name, account_id, dan api_token yang valid.'
    out.push({ name: r.name.trim().slice(0, TOKEN_LIMITS.label) || r.account_id, account_id: r.account_id.trim(), api_token: r.api_token.trim() })
  }
  return out
}

/** Why an account that signs in only with Google cannot export: there is no password to ask for. */
export const EXPORT_NEEDS_PASSWORD = 'Ekspor token perlu kata sandi. Akun Anda belum punya kata sandi. Minta admin lain memasangnya di halaman Pengguna, atau jika Anda satu-satunya admin, minta pemilik akun Cloudflare aplikasi ini membuka pemulihan admin.'

/** Validates a token export: the passphrase of the portable format. The admin's password is checked by `cfExportTokens`. */
export function parseExport(value: unknown): { password: unknown; passphrase: string } | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Data tidak valid.'
  const { password, passphrase } = value as Record<string, unknown>
  const text = typeof passphrase === 'string' ? passphrase : ''
  if (text.length < 8 || text.length > 128) return 'Passphrase harus 8–128 karakter.'
  return { password, passphrase: text }
}

/** A Cloudflare account or zone ID: 32 lowercase hex characters. */
export const isCfId = (value: string | undefined): value is string => !!value && /^[0-9a-f]{32}$/.test(value)
