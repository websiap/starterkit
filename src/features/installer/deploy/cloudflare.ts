// Cloudflare API calls from the installer page, through the relay (src/features/installer/relay.ts). The deploy steps
// take a `Cf` function, so tests replace the network with a fake account.

export type CfCall = {
  method: 'GET' | 'POST' | 'PUT'
  /** Below /client/v4, with its query. */
  path: string
  json?: unknown
  /** A multipart body: goes through POST /api/relay/upload. */
  form?: FormData
  /** Another bearer token than the user's (an assets upload JWT). */
  token?: string
  /** The answer is a stored value, not Cloudflare's envelope (a KV read): `result` is the parsed body. */
  raw?: boolean
}
export type CfMessage = { code: number; message: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CfResult<T = any> = { status: number; success: boolean; result: T; errors: CfMessage[] }
export type Cf = (call: CfCall) => Promise<CfResult>

/** A failed Cloudflare API call, with an Indonesian message for the page. */
export class CfError extends Error {
  constructor(message: string, readonly result?: CfResult) { super(message) }
}

/** Throws a CfError (`what` failed) unless the call succeeded. */
export function ok<T>(response: CfResult<T>, what: string): T {
  if (response.status < 400 && response.success) return response.result
  throw new CfError(`${what} gagal: ${describe(response)}`, response)
}

/** Cloudflare's own error text, or what the status means. */
export function describe(response: CfResult) {
  const messages = response.errors.map(error => `${error.message} (${error.code})`).join('; ')
  if (messages) return messages
  if (response.status === 401) return 'token tidak valid atau kedaluwarsa'
  if (response.status === 403) return 'token tidak punya izin yang dibutuhkan'
  return `HTTP ${response.status}`
}

/** JSON bodies longer than this go through /api/relay/upload: /api/relay takes at most 512 KB (src/index.tsx on main). */
const LARGE_JSON = 400 * 1024

/** Calls through this site's relay with `token` (OAuth access token or API token). */
export function relayClient(token: string, fetcher: typeof fetch = (...args) => fetch(...args)): Cf {
  return async call => {
    const authorization = `Bearer ${call.token ?? token}`
    const upload = (form: FormData, extra: Record<string, string> = {}) => fetcher('/api/relay/upload', {
      method: 'POST', headers: { Authorization: authorization, 'X-Relay-Method': call.method, 'X-Relay-Path': call.path, ...extra }, body: form,
    })
    const json = call.json === undefined ? undefined : JSON.stringify(call.json)
    let response: Response
    if (call.form) response = await upload(call.form)
    else if (json !== undefined && json.length > LARGE_JSON) {
      // Over /api/relay's 512 KB limit (an assets manifest of many files): one `json` part through the upload route.
      const form = new FormData()
      form.append('json', new Blob([json], { type: 'application/json' }))
      response = await upload(form, { 'X-Relay-Body': 'json' })
    } else {
      response = await fetcher('/api/relay', {
        method: 'POST',
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: `{"method":${JSON.stringify(call.method)},"path":${JSON.stringify(call.path)}${json === undefined ? '' : `,"body":${json}`}}`,
      })
    }
    const body = await response.json().catch(() => ({})) as Partial<CfResult> & { error?: unknown }
    // The site's own refusals (no session, password change first) answer `{ error }`, not Cloudflare's envelope.
    const errors = Array.isArray(body.errors) ? body.errors : typeof body.error === 'string' ? [{ code: response.status, message: body.error }] : []
    if (call.raw && response.ok) return { status: response.status, success: true, result: body, errors: [] }
    return { status: response.status, success: body.success === true, result: body.result ?? null, errors }
  }
}
