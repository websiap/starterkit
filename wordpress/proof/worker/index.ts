// Throwaway phase 0 proof: a signed command sent from a deployed Worker, through Cloudflare, to a Cloudflare-fronted WordPress.
// Runs only for a request carrying RUN_TOKEN. Secrets: PRIVATE_KEY (pkcs8, base64), RUN_TOKEN.
type Env = { AJAX_URL: string; SITE: string; PRIVATE_KEY: string; RUN_TOKEN: string }
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('')

async function same(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
  // Workers-only API, missing from the repository's DOM types.
  return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean }).timingSafeEqual(x, y)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
    if (!env.RUN_TOKEN || !(await same(token, env.RUN_TOKEN))) return new Response('Not found', { status: 404 })
    const bin = Uint8Array.from(atob(env.PRIVATE_KEY), (c) => c.charCodeAt(0))
    const key = await crypto.subtle.importKey('pkcs8', bin, { name: 'Ed25519' }, false, ['sign'])
    const send = async (action: string, args: Record<string, unknown> = {}, tamper = false) => {
      const payload = JSON.stringify({ v: 1, site: env.SITE, action, args, id: hex(16), exp: Math.floor(Date.now() / 1000) + 300 })
      const sig = b64(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(payload)))
      const url = new URL(env.AJAX_URL); url.searchParams.set('action', 'jagawp')
      const started = Date.now()
      try {
        const r = await fetch(url, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(120_000),
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Jagawp/0 (proof)' },
          body: new URLSearchParams({ payload: tamper ? payload.replace(action, 'state') : payload, sig }),
        })
        const text = await r.text()
        return { action, tamper, status: r.status, ms: Date.now() - started, server: r.headers.get('server'), cfRay: r.headers.get('cf-ray'), cfMitigated: r.headers.get('cf-mitigated'), body: text.slice(0, 600) }
      } catch (e) {
        return { action, tamper, error: String(e), ms: Date.now() - started }
      }
    }
    const results = [await send('ping'), await send('state', { refresh: true }), await send('ping', {}, true)]
    return Response.json({ colo: (request as any).cf?.colo, results })
  },
}
