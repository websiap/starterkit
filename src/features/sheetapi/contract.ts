export type GoogleCredentials = { client_email: string; project_id: string; private_key: string }
export const TOKEN_TOUCH_INTERVAL = 60
export type AccountRow = {
  id: number
  name: string
  client_email: string
  project_id: string
  is_default: boolean
  token_count: number
  created_at: number
  updated_at: number
}
export type TokenRow = {
  id: number
  name: string
  account_id: number
  account_name: string
  token_prefix: string
  active: boolean
  last_used_at: number | null
  created_at: number
}
export type AccountInput = { name: string; credentials: GoogleCredentials }
export type AccountPatch = Partial<AccountInput> & { is_default?: true }
export type TokenInput = { name: string; account_id: number }
export type TokenPatch = Partial<TokenInput> & { active?: boolean }

export type Overview = { accounts: number; tokens: number; active_tokens: number; default_account: AccountRow | null; base_url: string; tz_offset: number }
export type Spreadsheet = { id: string; name: string; modifiedTime?: string; webViewLink?: string }
export type SpreadsheetDocs = { title: string; sheets: { name: string; headers: string[] }[]; markdown: string }
export type CreatedToken = { token: TokenRow; plaintext: string }

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function nameOf(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : ''
  return name.length && name.length <= 200 ? name : null
}

export function parseId(value: unknown): number | null {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null
}

function base64Bytes(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), char => char.charCodeAt(0))
}

/** Google service accounts use PKCS #8 (not PKCS #1) PEM. */
export function privateKeyBytes(pem: string): Uint8Array<ArrayBuffer> | null {
  const body = /^-----BEGIN PRIVATE KEY-----\s+([A-Za-z0-9+/=\s]+)\s+-----END PRIVATE KEY-----$/.exec(pem.trim())?.[1]
  if (!body) return null
  try {
    const bytes = base64Bytes(body)
    return bytes.length ? bytes : null
  } catch {
    return null
  }
}

export function parseCredentials(value: unknown): GoogleCredentials | null {
  if (typeof value === 'string') {
    const text = value.trim()
    try {
      value = JSON.parse(text.startsWith('{') ? text : new TextDecoder('utf-8', { fatal: true }).decode(base64Bytes(text.replaceAll('-', '+').replaceAll('_', '/'))))
    } catch {
      return null
    }
  }
  const input = object(value)
  if (!input) return null
  const { client_email, private_key, project_id } = input
  if (typeof client_email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client_email.trim())) return null
  if (typeof private_key !== 'string' || !privateKeyBytes(private_key)) return null
  if (project_id !== undefined && typeof project_id !== 'string') return null
  return { client_email: client_email.trim(), project_id: project_id?.trim() ?? '', private_key: private_key.trim() }
}

export function parseAccountInput(value: unknown): AccountInput | null {
  const input = object(value)
  if (!input) return null
  const name = nameOf(input.name)
  const credentials = parseCredentials(input.credentials)
  return name && credentials ? { name, credentials } : null
}

export function parseAccountPatch(value: unknown): AccountPatch | null {
  const input = object(value)
  if (!input) return null
  const patch: AccountPatch = {}
  if ('name' in input) {
    const name = nameOf(input.name)
    if (!name) return null
    patch.name = name
  }
  if ('credentials' in input) {
    const credentials = parseCredentials(input.credentials)
    if (!credentials) return null
    patch.credentials = credentials
  }
  if ('is_default' in input) {
    if (input.is_default !== true) return null
    patch.is_default = true
  }
  return Object.keys(patch).length ? patch : null
}

export function parseTokenInput(value: unknown): TokenInput | null {
  const input = object(value)
  if (!input) return null
  const name = nameOf(input.name)
  const account_id = parseId(input.account_id)
  return name && account_id ? { name, account_id } : null
}

export function parseTokenPatch(value: unknown): TokenPatch | null {
  const input = object(value)
  if (!input) return null
  const patch: TokenPatch = {}
  if ('name' in input) {
    const name = nameOf(input.name)
    if (!name) return null
    patch.name = name
  }
  if ('account_id' in input) {
    const id = parseId(input.account_id)
    if (!id) return null
    patch.account_id = id
  }
  if ('active' in input) {
    if (typeof input.active !== 'boolean') return null
    patch.active = input.active
  }
  return Object.keys(patch).length ? patch : null
}
