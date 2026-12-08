export type GoogleCredentials = { client_email: string; project_id: string; private_key: string }
export type GoogleConnection = { revision: string; credentials: GoogleCredentials }
export type GoogleStatus = { email: string | null }
export const operations = ['read', 'search', 'create', 'update', 'delete'] as const
export type Operation = typeof operations[number]
export type Permissions = Record<Operation, boolean>
export type ApiSettings = { name: string; active: boolean; public_read: boolean; permissions: Permissions }
export type ApiPatch = Partial<Omit<ApiSettings, 'permissions'>> & { permissions?: Partial<Permissions> }
export type ApiRow = ApiSettings & { id: string; spreadsheet_id: string; created_at: number; updated_at: number }
export type ApiDetail = { api: ApiRow; usage: { day: string; count: number }[] }
export type IssuedKey = { key: string }
export type CreatedApi = IssuedKey & { api: ApiRow }

export const adminApi = '/api/admin/sheetapi'
export const apiPath = (id: string) => `/api/v1/${id}`
export const spreadsheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`
export const enablesWrites = (api: ApiRow, patch: ApiPatch) => (['create', 'update', 'delete'] as const).some(op => patch.permissions?.[op] === true && !api.permissions[op])

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function nameOf(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim() : ''
  return name.length && name.length <= 200 ? name : null
}

export function parseApiId(value: string | undefined): string | null {
  return value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) ? value : null
}

export function parseSpreadsheetUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim().startsWith('https://')) return null
  const url = URL.parse(value.trim())
  if (!url || url.origin !== 'https://docs.google.com' || url.username || url.password) return null
  return /^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1] ?? null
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

export function parseApiPatch(value: unknown): ApiPatch | null {
  const input = object(value)
  if (!input || !Object.keys(input).length) return null
  const patch: ApiPatch = {}
  for (const [key, item] of Object.entries(input)) {
    if (key === 'name') {
      const name = nameOf(item)
      if (!name) return null
      patch.name = name
    } else if (key === 'active' || key === 'public_read') {
      if (typeof item !== 'boolean') return null
      patch[key] = item
    } else if (key === 'permissions') {
      const permissions = object(item)
      if (!permissions || !Object.keys(permissions).length) return null
      patch.permissions = {}
      for (const [operation, enabled] of Object.entries(permissions)) {
        if (!(operations as readonly string[]).includes(operation) || typeof enabled !== 'boolean') return null
        patch.permissions[operation as Operation] = enabled
      }
    } else return null
  }
  return patch
}
