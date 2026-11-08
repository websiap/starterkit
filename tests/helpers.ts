import { exports } from 'cloudflare:workers'

export const ORIGIN = 'http://example.com'

type CallOptions = { method?: string; body?: unknown; cookie?: string; ip?: string; headers?: Record<string, string> }

/** Calls the Worker under test with a same-origin JSON request by default. */
export function call(path: string, { method = 'GET', body, cookie = '', ip, headers = {} }: CallOptions = {}) {
  return exports.default.fetch(new Request(ORIGIN + path, {
    method,
    redirect: 'manual',
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'application/json',
      Cookie: cookie,
      ...(ip ? { 'CF-Connecting-IP': ip } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
}

export const cookieOf = (response: Response) => response.headers.get('set-cookie')?.split(';')[0] ?? ''

export const PASSWORD = 'Initial-password-123!'

/** Registers the first admin and returns its session cookie and user. */
export async function bootstrapAdmin(username = 'owner') {
  const response = await call('/api/auth/register', { method: 'POST', body: { username, password: PASSWORD } })
  if (response.status !== 200) throw new Error(`register failed: ${response.status} ${await response.text()}`)
  const { user } = await response.json<{ user: { id: number; role: string } }>()
  return { cookie: cookieOf(response), user }
}

/** The smallest thing that passes the server's JPEG check: the signature plus filler (the server does not decode the image). */
export const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9])
export function jpegDataUrl(bytes: Uint8Array = JPEG_BYTES) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192)) // chunked: spreading a whole large file overflows the stack
  return `data:image/jpeg;base64,${btoa(binary)}`
}
