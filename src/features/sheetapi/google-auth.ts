import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { privateKeyBytes, type GoogleConnection, type GoogleCredentials } from './contract'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SHEETS_URL = 'https://sheets.googleapis.com/v4/spreadsheets/'
const DRIVE_URL = 'https://www.googleapis.com/drive/v3/files/'
const encoder = new TextEncoder()
const tokenCache = new Map<string, { token: string; expiresAt: number }>()

export type SheetProperties = { sheetId: number; title: string; gridProperties: { rowCount: number; columnCount: number } }
export type SpreadsheetMetadata = { spreadsheetId: string; properties: { title: string }; sheets: { properties: SheetProperties }[] }
export type Cell = string | number | boolean | null
export type ValueRange = { values?: Cell[][] }
export type ValueUpdate = { range: string; values: Cell[][] }

export class GoogleApiError extends Error {
  constructor(readonly status: ContentfulStatusCode, message: string, readonly reasons: string[] = []) { super(message) }
}

export class GoogleCredentialError extends Error {
  constructor(readonly invalid: boolean) { super('Google credentials are unavailable') }
}

export class GoogleTransportError extends Error {}

/** Keep Google's response contract on v1, not on the management API. */
export function googleV1(handler: (c: Context<Env>) => Promise<Response>): Handler<Env> {
  return async c => {
    try {
      const response = await handler(c)
      response.headers.set('Cache-Control', 'no-store')
      return response
    } catch (error) {
      if (error instanceof GoogleCredentialError) return c.json({ error: 'Google connection unavailable' }, 503, { 'Cache-Control': 'no-store' })
      if (error instanceof GoogleApiError) return c.json({ error: error.message }, error.status, { 'Cache-Control': 'no-store' })
      throw error
    }
  }
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function exchange(credentials: GoogleCredentials) {
  const bytes = privateKeyBytes(credentials.private_key)
  if (!bytes) throw new GoogleCredentialError(true)
  const key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']).catch(() => { throw new GoogleCredentialError(true) })
  const iat = Math.floor(Date.now() / 1000)
  const claims = { iss: credentials.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: TOKEN_URL, iat, exp: iat + 3600 }
  const unsigned = `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${base64url(encoder.encode(JSON.stringify(claims)))}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned))
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(new Uint8Array(signature))}` }),
  }).catch(() => { throw new GoogleCredentialError(false) })
  if (!response.ok) throw new GoogleCredentialError(response.status === 400 || response.status === 401)
  const { access_token: token, expires_in } = await response.json<{ access_token: string; expires_in?: number }>().catch(() => { throw new GoogleCredentialError(false) })
  if (typeof token !== 'string' || !token) throw new GoogleCredentialError(false)
  return { token, expiresAt: Date.now() + Math.max(0, Math.min(3300, (expires_in ?? 3600) - 300)) * 1000 }
}

export class GoogleClient {
  readonly #spreadsheets = new Map<string, Promise<SpreadsheetMetadata>>()

  constructor(private readonly connection: GoogleConnection) {}

  async getToken(): Promise<string> {
    const { revision, credentials } = this.connection
    const now = Date.now()
    const cached = tokenCache.get(revision)
    if (cached && cached.expiresAt > now) return cached.token
    for (const [key, entry] of tokenCache) if (entry.expiresAt <= now) tokenCache.delete(key)
    const entry = await exchange(credentials)
    tokenCache.set(revision, entry)
    return entry.token
  }

  private async request<T>(url: string | URL, data?: unknown): Promise<T> {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${await this.getToken()}`, 'Content-Type': 'application/json' },
      ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }),
    }).catch(() => { throw new GoogleTransportError('Could not reach Google') })
    if (!response.ok) {
      const detail = await response.json<{ error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } }>().catch(() => null)
      const info = detail?.error
      const reasons = [...(info?.errors ?? []), ...(info?.details ?? [])].flatMap(item => item.reason ? [item.reason] : [])
      throw new GoogleApiError(response.status as ContentfulStatusCode, info?.message || response.statusText || 'Google API error', reasons)
    }
    return response.json<T>().catch(() => { throw new GoogleTransportError('Invalid response from Google') })
  }

  async canEdit(id: string): Promise<boolean> {
    const result = await this.request<{ capabilities?: { canEdit?: boolean } }>(`${DRIVE_URL}${encodeURIComponent(id)}?fields=capabilities(canEdit)&supportsAllDrives=true`)
    return result.capabilities?.canEdit === true
  }

  spreadsheetTitle(id: string): Promise<{ properties: { title: string } }> {
    return this.request(`${SHEETS_URL}${encodeURIComponent(id)}?fields=properties(title)`)
  }

  /** Asked once per client (one client serves one request): Google allows about 60 reads a minute. */
  getSpreadsheet(id: string): Promise<SpreadsheetMetadata> {
    let spreadsheet = this.#spreadsheets.get(id)
    if (!spreadsheet) this.#spreadsheets.set(id, spreadsheet = this.request<SpreadsheetMetadata>(SHEETS_URL + encodeURIComponent(id)))
    return spreadsheet
  }

  batchGetValues(id: string, ranges: string[]): Promise<{ valueRanges: ValueRange[] }> {
    const query = new URLSearchParams()
    for (const range of ranges) query.append('ranges', range)
    return this.request(`${SHEETS_URL}${encodeURIComponent(id)}/values:batchGet?${query}`)
  }

  batchUpdateValues(id: string, data: ValueUpdate[]) {
    return this.request(`${SHEETS_URL}${encodeURIComponent(id)}/values:batchUpdate`, { valueInputOption: 'USER_ENTERED', data })
  }

  appendValues(id: string, range: string, values: Cell[][]): Promise<{ updates?: { updatedRows?: number } }> {
    return this.request(`${SHEETS_URL}${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&includeValuesInResponse=true&insertDataOption=INSERT_ROWS`, { values })
  }

  batchUpdate(id: string, requests: unknown[]) {
    return this.request(`${SHEETS_URL}${encodeURIComponent(id)}:batchUpdate`, { requests })
  }

  async getFirstSheetName(id: string): Promise<string> {
    const spreadsheet = await this.getSpreadsheet(id)
    return spreadsheet.sheets?.[0]?.properties.title || 'Sheet1'
  }
}
