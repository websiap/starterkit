// Reading a website for the AI (docs/feedback/PLAN.md, "Phase 5a"): fetching one page within the limits, robots.txt
// rules, sitemaps, and the page's text through HTMLRewriter. No SQL: `web.ts` calls these between its locked steps.
// Runs inside the Durable Object.
import { WEB_LIMITS } from './contract'

const USER_AGENT = 'FeedbackBot/1.0 (help assistant; reads the site its owner added)'
/** The robots.txt group names this crawler answers to, besides `*`. */
const AGENT_TOKEN = 'feedbackbot'

// ---- URLs ----

/** Paths that are never HTML pages. */
const FILE_PATH = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|zip|gz|tgz|rar|7z|tar|mp3|mp4|m4a|webm|mov|avi|wav|ogg|woff2?|ttf|otf|eot|css|js|mjs|json|xml|rss|atom|txt|csv|xlsx?|docx?|pptx?|apk|exe|dmg|iso)$/i

/** `href` read against `base`: an http(s) address on `host` without its fragment, or null. */
export function siteUrl(href: string, base: string, host: string): string | null {
  let url: URL
  try { url = new URL(href.trim(), base) } catch { return null }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.host !== host || url.username || url.password) return null
  if (FILE_PATH.test(url.pathname)) return null
  url.hash = ''
  return url.href.length <= WEB_LIMITS.url ? url.href : null
}

// ---- robots.txt ----

export type RobotsRule = { allow: boolean; path: string }
export type Robots = { rules: RobotsRule[]; delayMs: number | null; sitemaps: string[] }

/**
 * The rules of the group for this crawler (its own group when there is one, else `*`), its Crawl-delay, and the
 * sitemaps the file names.
 */
export function parseRobots(text: string): Robots {
  type Group = { agents: string[]; rules: RobotsRule[]; delay: number | null }
  const groups: Group[] = []
  const sitemaps: string[] = []
  let current: Group | null = null
  let readingAgents = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const match = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!match) continue
    const key = match[1]!.toLowerCase()
    const value = match[2]!.trim()
    if (key === 'sitemap') { if (value) sitemaps.push(value); continue }
    if (key === 'user-agent') {
      if (!current || !readingAgents) groups.push(current = { agents: [], rules: [], delay: null })
      current.agents.push(value.toLowerCase())
      readingAgents = true
      continue
    }
    readingAgents = false
    if (!current) continue
    if (key === 'allow' || key === 'disallow') { if (value) current.rules.push({ allow: key === 'allow', path: value }) }
    else if (key === 'crawl-delay' && Number.isFinite(Number(value))) current.delay = Number(value)
  }
  const own = groups.filter(group => group.agents.includes(AGENT_TOKEN))
  const chosen = own.length ? own : groups.filter(group => group.agents.includes('*'))
  const delays = chosen.map(group => group.delay).filter((delay): delay is number => delay !== null)
  return { rules: chosen.flatMap(group => group.rules), delayMs: delays.length ? Math.round(Math.max(...delays) * 1000) : null, sitemaps }
}

const patternCache = new Map<string, RegExp>()
function pattern(path: string): RegExp {
  let regex = patternCache.get(path)
  if (!regex) {
    const anchored = path.endsWith('$')
    const body = (anchored ? path.slice(0, -1) : path).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    patternCache.set(path, regex = new RegExp(`^${body}${anchored ? '$' : ''}`))
  }
  return regex
}

/** Whether `url` may be read: the longest matching rule wins, and Allow wins a tie. */
export function robotsAllow(rules: RobotsRule[], url: string): boolean {
  const { pathname, search } = new URL(url)
  const path = pathname + search
  let best: RobotsRule | null = null
  for (const rule of rules) {
    if (!pattern(rule.path).test(path)) continue
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule
  }
  return best?.allow ?? true
}

// ---- Fetching ----

export type Fetched =
  | { ok: true; url: string; contentType: string; body: string }
  | { ok: false; error: string; skip?: true }

/** Reads at most `WEB_LIMITS.bytes` of a body as UTF-8 text. */
async function limitedText(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  while (size < WEB_LIMITS.bytes) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    size += value.byteLength
  }
  await reader.cancel().catch(() => {})
  const bytes = new Uint8Array(Math.min(size, WEB_LIMITS.bytes))
  let offset = 0
  for (const part of parts) {
    const take = part.subarray(0, bytes.length - offset)
    bytes.set(take, offset)
    offset += take.length
    if (offset >= bytes.length) break
  }
  return new TextDecoder().decode(bytes)
}

/**
 * GETs `url`, following at most `WEB_LIMITS.redirects` redirects that stay on `host`. Never throws: a network
 * error, a timeout, or a bad status comes back as an error sentence (Indonesian, shown to admins).
 */
export async function fetchPage(url: string, host: string, accept = 'text/html,application/xhtml+xml'): Promise<Fetched> {
  let current = url
  for (let hop = 0; hop <= WEB_LIMITS.redirects; hop++) {
    let response: Response
    try {
      response = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT, Accept: accept }, signal: AbortSignal.timeout(WEB_LIMITS.timeoutMs) })
    } catch (error) {
      return { ok: false, error: error instanceof Error && error.name === 'TimeoutError' ? 'Waktu habis saat membaca halaman.' : 'Halaman tidak bisa dihubungi.' }
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const location = response.headers.get('Location')
      const next = location ? siteUrl(location, current, host) : null
      if (!next) return { ok: false, error: 'Dialihkan ke luar situs.', skip: true }
      current = next
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      return { ok: false, error: response.status === 404 || response.status === 410 ? 'Halaman tidak ditemukan.' : `Situs menjawab ${response.status}.` }
    }
    return { ok: true, url: current, contentType: (response.headers.get('Content-Type') ?? '').toLowerCase(), body: await limitedText(response) }
  }
  return { ok: false, error: 'Terlalu banyak pengalihan.' }
}

const isHtml = (contentType: string) => !contentType || contentType.includes('text/html') || contentType.includes('application/xhtml')

// ---- Discovery: robots.txt and sitemaps ----

/** The site's robots rules (none when it has no robots.txt) and the page addresses its sitemaps list on `host`. */
export async function discover(startUrl: string, host: string): Promise<{ robots: Robots; urls: string[] }> {
  const origin = new URL(startUrl).origin
  const file = await fetchPage(`${origin}/robots.txt`, host, 'text/plain')
  const robots = file.ok && !file.contentType.includes('html') ? parseRobots(file.body) : { rules: [], delayMs: null, sitemaps: [] }
  const queue = robots.sitemaps.map(url => siteUrlOf(url, origin, host)).filter((url): url is string => url !== null)
  if (!queue.length) queue.push(`${origin}/sitemap.xml`)
  const urls = new Set<string>()
  const seen = new Set<string>()
  while (queue.length && seen.size < WEB_LIMITS.sitemaps && urls.size < WEB_LIMITS.pages) {
    const sitemap = queue.shift()!
    if (seen.has(sitemap)) continue
    seen.add(sitemap)
    const fetched = await fetchPage(sitemap, host, 'application/xml,text/xml')
    if (!fetched.ok) continue
    const locs = [...fetched.body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map(match => decodeEntities(match[1]!))
    if (/<sitemapindex[\s>]/i.test(fetched.body)) {
      for (const loc of locs) { const url = siteUrlOf(loc, origin, host); if (url) queue.push(url) }
      continue
    }
    for (const loc of locs) {
      const url = siteUrl(loc, origin, host)
      if (url && robotsAllow(robots.rules, url)) urls.add(url)
      if (urls.size >= WEB_LIMITS.pages) break
    }
  }
  return { robots, urls: [...urls] }
}

/** A sitemap's address on `host` (`siteUrl` refuses `.xml`). */
function siteUrlOf(href: string, base: string, host: string): string | null {
  try {
    const url = new URL(href.trim(), base)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === host ? url.href : null
  } catch { return null }
}

// ---- A page's text ----

export type PageText = { title: string; text: string; links: string[]; noindex: boolean }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }
export const decodeEntities = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  }
  return ENTITIES[name.toLowerCase()] ?? whole
})

/** Elements whose text is not the page's content. */
const SKIP = 'script, style, noscript, template, svg, iframe, nav, header, footer, aside, form, button, select, dialog'
const BLOCK = 'p, div, section, li, dt, dd, tr, br, hr, blockquote, pre, table, ul, ol, dl, figure, figcaption, h4, h5, h6'

/**
 * The page's title, its content as text (the text of `<main>` or `<article>` when it has one, else of the body;
 * h1 to h3 become `##` headings so the text chunks like an article), its links, and whether it asks not to be indexed.
 */
export async function pageText(html: string, baseUrl: string, host: string): Promise<PageText> {
  let title = ''
  let ogTitle = ''
  let inTitle = 0
  let skip = 0
  let inMain = 0
  let sawMain = false
  let noindex = false
  let base = baseUrl
  const all: string[] = []
  const main: string[] = []
  const links = new Set<string>()
  const add = (piece: string) => {
    if (skip) return
    all.push(piece)
    if (inMain) main.push(piece)
  }
  // Counts an element's depth from its start tag to its end tag; one without an end tag (`<svg/>`) is left out.
  const nest = (element: Element, enter: () => void, leave: () => void) => {
    try { element.onEndTag(leave) } catch { return }
    enter()
  }
  const rewriter = new HTMLRewriter()
    .on('base[href]', { element: element => { try { base = new URL(element.getAttribute('href')!, baseUrl).href } catch { /* keep the page's */ } } })
    .on('title', { element: element => nest(element, () => inTitle++, () => inTitle--) })
    .on('meta', { element: element => {
      const name = (element.getAttribute('name') ?? '').toLowerCase()
      const content = element.getAttribute('content') ?? ''
      if ((name === 'robots' || name === AGENT_TOKEN) && /noindex|none/i.test(content)) noindex = true
      if ((element.getAttribute('property') ?? '').toLowerCase() === 'og:title') ogTitle = decodeEntities(content).trim()
    } })
    .on(SKIP, { element: element => nest(element, () => skip++, () => skip--) })
    .on('main, article, [role=main]', { element: element => nest(element, () => { inMain++; sawMain = true }, () => inMain--) })
    .on('h1, h2, h3', { element: element => nest(element, () => add('\n\n## '), () => add('\n\n')) })
    .on(BLOCK, { element: element => {
      if (element.tagName === 'li') return add('\n- ')
      add('\n\n')
      try { element.onEndTag(() => add('\n\n')) } catch { /* br, hr */ }
    } })
    .on('td, th', { element: () => add(' ') })
    .on('a[href]', { element: element => {
      if (/nofollow/i.test(element.getAttribute('rel') ?? '')) return
      const url = siteUrl(element.getAttribute('href')!, base, host)
      if (url) links.add(url)
    } })
    .onDocument({ text: chunk => {
      if (!chunk.text) return
      if (inTitle) { title += chunk.text; return }
      add(chunk.text.replace(/\s+/g, ' '))
    } })
  await rewriter.transform(new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).arrayBuffer()
  const text = tidy(decodeEntities((sawMain ? main : all).join(''))).slice(0, WEB_LIMITS.text)
  const pageTitle = decodeEntities(title).replace(/\s+/g, ' ').trim() || ogTitle || /^## (.+)$/m.exec(text)?.[1] || new URL(baseUrl).pathname
  return { title: pageTitle.slice(0, 200), text, links: [...links], noindex }
}

/** Trims every line, drops empty headings and list marks, and keeps at most one blank line between blocks. */
function tidy(text: string): string {
  return text.split('\n').map(line => line.trim()).filter(line => line !== '##' && line !== '-')
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Whether a fetched answer is an HTML page. */
export const htmlPage = (fetched: Extract<Fetched, { ok: true }>) => isHtml(fetched.contentType)
