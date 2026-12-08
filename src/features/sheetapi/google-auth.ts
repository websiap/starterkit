import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { privateKeyBytes, type GoogleCredentials } from './contract'
import type { AccountAccess } from './server'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SHEETS_URL = 'https://sheets.googleapis.com/v4/spreadsheets/'
const DRIVE_URL = 'https://www.googleapis.com/drive/v3/files'
const encoder = new TextEncoder()
const tokenCache = new Map<string, { token: string; expiresAt: number }>()

export type DriveFile = { id: string; name: string; modifiedTime: string; webViewLink: string }
export type SheetProperties = { sheetId: number; title: string; gridProperties: { rowCount: number; columnCount: number } }
export type SpreadsheetMetadata = { spreadsheetId: string; properties: { title: string }; sheets: { properties: SheetProperties }[] }
export type Cell = string | number | boolean | null
export type ValueRange = { values?: Cell[][] }
export type ValueUpdate = { range: string; values: Cell[][] }

export class GoogleApiError extends Error {
  constructor(readonly status: ContentfulStatusCode, message: string) { super(message) }
}

/** Keep Google's response contract on v1, not on the management API. */
export function googleV1(handler: (c: Context<Env>) => Promise<Response>): Handler<Env> {
  return async c => {
    try {
      return await handler(c)
    } catch (error) {
      if (error instanceof GoogleApiError) return c.json({ error: error.message }, error.status)
      throw error
    }
  }
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function exchange(credentials: GoogleCredentials) {
  const bytes = privateKeyBytes(credentials.private_key)
  if (!bytes) throw new Error('Invalid Google service account key')
  const key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const iat = Math.floor(Date.now() / 1000)
  const claims = { iss: credentials.client_email, scope: 'https://www.googleapis.com/auth/drive', aud: TOKEN_URL, iat, exp: iat + 3600 }
  const unsigned = `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.${base64url(encoder.encode(JSON.stringify(claims)))}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned))
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(new Uint8Array(signature))}` }),
  })
  if (!response.ok) throw new GoogleApiError(500, `Failed to get access token: ${await response.text()}`)
  const { access_token: token, expires_in } = await response.json<{ access_token: string; expires_in?: number }>()
  return { token, expiresAt: Date.now() + Math.max(0, Math.min(3300, (expires_in ?? 3600) - 300)) * 1000 }
}

export class GoogleClient {
  readonly #firstSheetNames = new Map<string, string>()

  constructor(private readonly account: AccountAccess) {}

  private async getToken(): Promise<string> {
    // The revision prevents a credential replacement from reusing the old access token.
    const { keyId, credentials } = this.account
    const now = Date.now()
    const cached = tokenCache.get(keyId)
    if (cached && cached.expiresAt > now) return cached.token
    for (const [key, entry] of tokenCache) if (entry.expiresAt <= now) tokenCache.delete(key)
    const entry = await exchange(credentials)
    tokenCache.set(keyId, entry)
    return entry.token
  }

  private async request<T>(url: string | URL, data?: unknown): Promise<T> {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${await this.getToken()}`, 'Content-Type': 'application/json' },
      ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }),
    })
    if (!response.ok) {
      const detail = await response.json<{ error?: { message?: string } }>().catch(() => ({ error: { message: response.statusText } }))
      throw new GoogleApiError(response.status as ContentfulStatusCode, detail?.error?.message || 'Google API error')
    }
    return response.json<T>()
  }

  async listSpreadsheets(): Promise<DriveFile[]> {
    const url = new URL(DRIVE_URL)
    url.search = new URLSearchParams({
      q: "trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'",
      fields: 'nextPageToken, files(id, name, modifiedTime, webViewLink)', spaces: 'drive', pageSize: '1000',
    }).toString()
    const files: DriveFile[] = []
    for (;;) {
      const page = await this.request<{ files?: DriveFile[]; nextPageToken?: string }>(url)
      if (page.files) files.push(...page.files)
      if (!page.nextPageToken) return files
      url.searchParams.set('pageToken', page.nextPageToken)
    }
  }

  getSpreadsheet(id: string): Promise<SpreadsheetMetadata> {
    return this.request(SHEETS_URL + encodeURIComponent(id))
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
    const cached = this.#firstSheetNames.get(id)
    if (cached !== undefined) return cached
    const spreadsheet = await this.getSpreadsheet(id)
    const title = spreadsheet.sheets?.[0]?.properties.title || 'Sheet1'
    this.#firstSheetNames.set(id, title)
    return title
  }
}
