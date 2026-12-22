// Reading a web page for its preview (docs/keepit/SPEC.md, "Background work"): fetching within limits, and the page's
// own description of itself. No SQL: crawl.ts calls this between its locked steps.
import { decodeEntities } from './entities'
import { fileType, IMAGE_TYPES, type FileType } from './files'

const USER_AGENT = 'Mozilla/5.0 (compatible; Keepit/1.0; link preview)'
const TIMEOUT_MS = 10_000
const REDIRECTS = 5
export const HTML_MAX = 2 * 1024 * 1024
const IMAGE_MAX = 5 * 1024 * 1024
const URL_MAX = 8000

// ---- Addresses

/** Whether a host is one only a private network knows. The runtime writes every form of an IPv4 address as a.b.c.d. */
function isPrivate(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '')
  // An IPv6 address in a link is all but always a local one.
  if (host.startsWith('[')) return true
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])]
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19))
  }
  return !host.includes('.') || /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host)
}

/** An http(s) address on the public internet, read against `base`; null for anything else. */
export function publicUrl(href: string, base?: string): string | null {
  const trimmed = href.trim()
  if (!trimmed || !URL.canParse(trimmed, base)) return null
  const url = new URL(trimmed, base)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || isPrivate(url.hostname)) return null
  return url.href.length <= URL_MAX ? url.href : null
}

// ---- Fetching

type Fetched = { ok: true; url: string; contentType: string; bytes: Uint8Array; complete: boolean } | Failed
/** `retry`: another time may work. `refused`: the site is there, but not for a program like this one. */
type Failed = { ok: false; retry: boolean; refused: boolean }

/** Reads a body up to `max` bytes. */
async function readLimited(response: Response, max: number): Promise<{ bytes: Uint8Array; complete: boolean }> {
  const parts: Uint8Array[] = []
  let size = 0
  const reader = response.body?.getReader()
  let ended = !reader
  while (reader && size <= max) {
    const { done, value } = await reader.read()
    if (done) { ended = true; break }
    parts.push(value)
    size += value.byteLength
  }
  if (!ended) await reader!.cancel().catch(() => {})
  const bytes = new Uint8Array(Math.min(size, max))
  let offset = 0
  for (const part of parts) {
    const piece = part.subarray(0, bytes.length - offset)
    bytes.set(piece, offset)
    offset += piece.length
  }
  return { bytes, complete: ended && size <= max }
}

/** GETs a public address. `maxOf` says how much of an answer of that type to read. */
async function get(start: string, accept: string, maxOf: (contentType: string) => number): Promise<Fetched> {
  // One limit for the whole way, redirects and body included.
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = publicUrl(start)
  try {
    for (let hop = 0; url && hop <= REDIRECTS; hop++) {
      const response: Response = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': USER_AGENT, Accept: accept } })
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel()
        url = publicUrl(response.headers.get('Location') ?? '', url)
        continue
      }
      if (!response.ok) {
        await response.body?.cancel()
        return { ok: false, retry: response.status === 408 || response.status === 429 || response.status >= 500, refused: [401, 403, 406, 429].includes(response.status) }
      }
      const contentType = (response.headers.get('Content-Type') ?? '').toLowerCase()
      return { ok: true, url, contentType, ...await readLimited(response, maxOf(contentType)) }
    }
  } catch {
    return { ok: false, retry: true, refused: false }
  }
  return { ok: false, retry: false, refused: false }
}

// ---- What a page says about itself

export type Metadata = {
  title: string | null
  description: string | null
  imageUrl: string | null
  favicon: string | null
  author: string | null
  publisher: string | null
  datePublished: string | null
  dateModified: string | null
}
const NOTHING: Metadata = { title: null, description: null, imageUrl: null, favicon: null, author: null, publisher: null, datePublished: null, dateModified: null }

/** Text for people: decoded, on one line, at most `max` characters; null when nothing is left. */
const line = (text: string | undefined, max: number) => decodeEntities(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null

function isoDate(text: string | undefined): string | null {
  const date = new Date(text?.trim() || NaN)
  // Longer: a year outside 0 to 9999, which no longer sorts as text.
  return !Number.isNaN(date.getTime()) && date.toISOString().length === 24 ? date.toISOString() : null
}

/** The page as text, in the encoding its header, its byte order mark, or its own `<meta>` names; else UTF-8. */
export function decodePage(bytes: Uint8Array, contentType: string): string {
  const head = () => new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined
  const label = bom ?? /charset=["']?([\w-]+)/.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(head())?.[1] ?? 'utf-8'
  try { return new TextDecoder(label).decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}

/** Text nobody sees, or only without JavaScript. */
const UNSEEN = ['script', 'style', 'noscript', 'template', 'title']

/** `letters`: about how much text the page shows as it is, spaces aside. */
export async function readMetadata(html: string, pageUrl: string): Promise<Metadata & { letters: number }> {
  // The first of each counts.
  const meta = new Map<string, string>()
  const icons = new Map<string, string>()
  let base = pageUrl
  let title = ''
  let titles = 0
  let inTitle = false
  let letters = 0
  const lettersOf = (chunk: { text: string }) => chunk.text.replace(/\s+/g, '').length
  const rewriter = new HTMLRewriter()
    .on('base[href]', { element: element => { base = publicUrl(element.getAttribute('href')!, pageUrl) ?? base } })
    .on('title', {
      // Drawings (svg) have titles too: only the first one is the page's.
      element: () => { inTitle = ++titles === 1 },
      text: chunk => { if (inTitle) title += chunk.text },
    })
    .on('meta[content]', { element: element => {
      const name = (element.getAttribute('property') ?? element.getAttribute('name') ?? element.getAttribute('itemprop') ?? '').toLowerCase()
      const content = element.getAttribute('content')!
      if (name && content.trim() && !meta.has(name)) meta.set(name, content)
    } })
    .on('link[rel][href]', { element: element => {
      for (const rel of element.getAttribute('rel')!.toLowerCase().split(/\s+/)) if (!icons.has(rel)) icons.set(rel, element.getAttribute('href')!)
    } })
    .onDocument({ text: chunk => { letters += lettersOf(chunk) } })
  for (const name of UNSEEN) rewriter.on(name, { text: chunk => { letters -= lettersOf(chunk) } })
  await rewriter.transform(new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })).arrayBuffer()

  const first = (...names: string[]) => names.map(name => meta.get(name)).find(value => value !== undefined)
  const address = (href: string | undefined) => (href === undefined ? null : publicUrl(decodeEntities(href), base))
  // `article:author` is often the address of a profile.
  const author = [meta.get('author'), meta.get('article:author')].find(value => value && !/^https?:/i.test(value.trim()))
  return {
    letters,
    title: line(first('og:title', 'twitter:title'), 1000) ?? line(title, 1000),
    description: line(first('og:description', 'twitter:description', 'description'), 5000),
    imageUrl: address(first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src')),
    favicon: address(icons.get('icon') ?? icons.get('apple-touch-icon')),
    author: line(author, 500),
    publisher: line(first('og:site_name', 'application-name'), 500),
    datePublished: isoDate(first('article:published_time', 'datepublished', 'date')),
    dateModified: isoDate(first('article:modified_time', 'og:updated_time', 'datemodified')),
  }
}

// ---- A link

type Image = { bytes: Uint8Array; type: FileType }
/**
 * `html`: the page itself, to find its article in (article.ts); null for a file. `url`: where the redirects ended.
 * `empty`: the page shows next to no text as it is, so it is probably built by its JavaScript.
 */
export type ReadPage = { ok: true; url: string; html: string | null; empty: boolean; metadata: Metadata; image: Image | null }
export type Page = ReadPage | Failed

/** Fewer letters than this is "Loading…" or "Enable JavaScript". */
const LETTERS_MIN = 200

const image = (fetched: Fetched): Image | null => {
  if (!fetched.ok || !fetched.complete) return null
  const type = fileType(fetched.bytes)
  return type && (IMAGE_TYPES as readonly string[]).includes(type) ? { bytes: fetched.bytes, type } : null
}

const isHtml = (contentType: string) => !contentType || contentType.includes('html')
const isImage = (contentType: string) => contentType.startsWith('image/')

/** Reads a link: its metadata and its picture. Never throws. */
export async function readPage(url: string): Promise<Page> {
  const fetched = await get(url, 'text/html,application/xhtml+xml,*/*;q=0.8', type => (isHtml(type) ? HTML_MAX : isImage(type) ? IMAGE_MAX : 0))
  if (!fetched.ok) return fetched
  if (!isHtml(fetched.contentType)) {
    // A file: its name is all there is to say, and an image is its own picture.
    const name = new URL(fetched.url).pathname.split('/').at(-1)!
    let title = name
    try { title = decodeURIComponent(name) } catch { /* not encoded: as it is */ }
    const picture = isImage(fetched.contentType)
    return { ok: true, url: fetched.url, html: null, empty: false, metadata: { ...NOTHING, title: title.slice(0, 1000) || null, imageUrl: picture ? fetched.url : null }, image: picture ? image(fetched) : null }
  }
  return readHtml(decodePage(fetched.bytes, fetched.contentType), fetched.url)
}

/** What a page that is already here says about itself, with its picture. */
export async function readHtml(html: string, url: string): Promise<ReadPage> {
  const { letters, ...metadata } = await readMetadata(html, url)
  return {
    ok: true, url, html, empty: letters < LETTERS_MIN, metadata,
    image: metadata.imageUrl ? image(await get(metadata.imageUrl, 'image/*', () => IMAGE_MAX)) : null,
  }
}
