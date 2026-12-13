// What a visit of a short link is worth recording, worked out in the Worker from the request. Pure, for tests. The IP
// address and the full user agent end here: only the short values below reach the database.

export type Visit = { qr: boolean; visitor: string; country: string; city: string; device: string; browser: string; referrer: string }

// Link previews, crawlers, and scripts. They are redirected like anyone else, only not counted. `cubot` is a phone brand.
const BOT = /(?<!cu)bot|crawler|spider|preview|facebookexternalhit|facebookcatalog|meta-externalagent|^whatsapp\/|skypeuripreview|embedly|curl\/|wget\/|python|axios\/|node-fetch|undici|go-http-client|okhttp|java\/|headless|lighthouse|uptime|monitor/i

/** Whether to count a request: a person opening the link, not a preview, a prefetch, or a check. */
export function countable(method: string, headers: Headers): boolean {
  if (method !== 'GET') return false
  if (/prefetch|preview/i.test(`${headers.get('Sec-Purpose') ?? ''} ${headers.get('Purpose') ?? ''} ${headers.get('X-Purpose') ?? ''}`)) return false
  const agent = headers.get('User-Agent')?.trim()
  return !!agent && !BOT.test(agent)
}

const first = (agent: string, rules: [RegExp, string][]) => rules.find(([pattern]) => pattern.test(agent))?.[1] ?? ''

// Order matters: Android says Linux, and iPhones say Mac OS X.
export const deviceOf = (agent: string) => first(agent, [
  [/iPhone|iPod/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Macintosh|Mac OS X/, 'Mac'], [/Linux|X11/, 'Linux'],
])

// Apps first, then the browsers that also call themselves Chrome, then Chrome, then Safari (which everything claims to be).
export const browserOf = (agent: string) => first(agent, [
  [/Instagram/, 'Instagram'], [/FBAN|FBAV|FB_IAB/, 'Facebook'], [/musical_ly|BytedanceWebview|TikTok|trill_/i, 'TikTok'], [/\bLine\//, 'LINE'],
  [/Edg(?:e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera|OPiOS|OPT\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/UCBrowser/, 'UC Browser'],
  [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari'],
])

/** The host a visitor came from, '' when unknown or this site itself. Android apps send `android-app://com.example`. */
export function referrerOf(referrer: string | null, ownHost: string): string {
  if (!referrer) return ''
  try {
    const { host } = new URL(referrer)
    return host === ownHost ? '' : host.replace(/^www\./, '').slice(0, 100)
  } catch { return '' }
}

/**
 * Tells apart the visitors of one link on one day, and nothing more: the hash changes every day and per link. Without
 * the secret it cannot be matched to an address.
 */
export async function visitorHash(secret: string, day: string, linkId: number, ip: string, agent: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(['pintaslink:visitor', day, linkId, ip, agent].join('\n')))
  return [...new Uint8Array(signature).subarray(0, 8)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The visit a counted request stands for. `day` only seasons the hash; the database decides the visit's day. */
export async function visitOf(request: Request, secret: string, linkId: number, day: string): Promise<Visit> {
  const url = new URL(request.url)
  const agent = request.headers.get('User-Agent') ?? ''
  const cf = request.cf as { country?: unknown; city?: unknown } | undefined
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')
  return {
    qr: url.searchParams.has('q'),
    visitor: await visitorHash(secret, day, linkId, request.headers.get('CF-Connecting-IP') ?? '', agent),
    country: text(cf?.country, 2),
    city: text(cf?.city, 80),
    device: deviceOf(agent),
    browser: browserOf(agent),
    referrer: referrerOf(request.headers.get('Referer'), url.host),
  }
}
