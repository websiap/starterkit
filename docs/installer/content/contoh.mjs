// Shared by the <app>/contoh-isi.mjs scripts: they fill a throwaway copy of an app with invented data, through the
// app's own API, for the screenshots of its draft. Local only: another address is refused.
export function site(address) {
  const { origin, hostname } = new URL(address ?? 'http://localhost:5181')
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') throw new Error('Hanya untuk salinan lokal.')
  /** A session of its own; `login` first makes the first admin when the database is empty. */
  return () => {
    let cookie = ''
    const call = async (method, path, body, headers = {}) => {
      const form = body instanceof FormData
      const response = await fetch(origin + path, {
        method, redirect: 'manual', body: form ? body : body && JSON.stringify(body),
        headers: { Origin: origin, ...(cookie && { Cookie: cookie }), ...(body && !form && { 'Content-Type': 'application/json' }), ...headers },
      })
      const set = response.headers.getSetCookie().map(line => line.split(';')[0]).filter(pair => !pair.endsWith('='))
      if (set.length) cookie = set.join('; ')
      const text = await response.text()
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
      return text ? JSON.parse(text) : null
    }
    return {
      call,
      get: path => call('GET', path), post: (path, body = {}) => call('POST', path, body), put: (path, body) => call('PUT', path, body), patch: (path, body) => call('PATCH', path, body),
      async admin() {
        const account = { username: 'admin', password: 'Password123!@#' }
        await call('POST', '/api/auth/register', account).catch(() => call('POST', '/api/auth/login', account))
      },
      cookie: () => cookie,
    }
  }
}
export const key = () => crypto.randomUUID()
