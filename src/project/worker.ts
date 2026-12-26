// The Worker's entry (`main` in wrangler.jsonc): the starter's (src/index.tsx), which also accepts the session cookie of
// before the app was renamed. The starter names that cookie after the app (src/features/auth/http.ts), so going from
// "Donasi" to "RuangDerma" would sign the whole team out at the upgrade to 0.2.3. A session lasts 7 days: once no app of
// 0.2.2 or older is left to upgrade, this file can go and `main` can point at src/index.tsx again.
import starter from '@/index'
import { APP_NAME } from '@/app.config'

export * from '@/index'

const OLD = 'donasi_session='
/** As src/features/auth/http.ts builds it. */
const CURRENT = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session=`

export default {
  ...starter,
  async fetch(request, env, ctx) {
    const cookies = (request.headers.get('Cookie') ?? '').split(';').map(pair => pair.trim())
    if (!cookies.some(pair => pair.startsWith(OLD))) return starter.fetch(request, env, ctx)
    const signedInSince = cookies.some(pair => pair.startsWith(CURRENT))
    const headers = new Headers(request.headers)
    headers.set('Cookie', cookies.flatMap(pair => !pair.startsWith(OLD) ? [pair] : signedInSince ? [] : [CURRENT + pair.slice(OLD.length)]).join('; '))
    const response = await starter.fetch(new Request(request, { headers }), env, ctx)
    // Signing in or out replaces the session, so the old cookie goes too.
    if (!response.headers.getSetCookie().some(value => value.startsWith(CURRENT))) return response
    const replaced = new Response(response.body, response)
    replaced.headers.append('Set-Cookie', `${OLD}; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`)
    return replaced
  },
} satisfies ExportedHandler<Cloudflare.Env>
