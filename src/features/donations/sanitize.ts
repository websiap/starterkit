// Constrained rich text for campaign stories and updates (docs/donations/DESIGN.md §6). Runs where HTMLRewriter
// exists: the Worker and the Durable Object, never the browser (editor previews are rendered by the server).
//
// HTMLRewriter is used only as the HTML tokenizer; the output is written here from its events, never passed through.
// Its pass-through output cannot be trusted for this: an end tag with no open element (`</div>`) produces no event
// and would be copied as is, letting stored content close the page's own containers, and attribute values arrive
// with their character references undecoded (`java&#x73;cript:`). Writing the output ourselves gives:
// - only allowlisted elements, each with only its allowlisted, validated attributes;
// - balanced tags (an end tag closes only an element this output opened; whatever is open at the end is closed);
// - text with `<` and `>` escaped;
// - no comments, doctype, scripts or styles, and video only as an iframe built here from a YouTube or Vimeo id.
// Sanitizing sanitized content returns it unchanged, so it can be applied on save and again on migration.

export type SanitizeOptions = {
  /** The image URL to store for a typed `src`, or null to drop the image. Default: only this site's media paths. */
  image?: (src: string) => string | null
}

/** Elements dropped with everything inside them. */
const DROP = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math',
  'select', 'button', 'form', 'head', 'xmp', 'noembed', 'noframes', 'plaintext', 'video', 'audio', 'canvas', 'option'])
/** Elements kept, under the name written. Every other element is unwrapped: its content stays, the tag goes. */
const KEEP: Record<string, string> = {
  p: 'p', br: 'br', h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h4', h6: 'h4', ul: 'ul', ol: 'ol', li: 'li',
  strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 's', blockquote: 'blockquote', a: 'a', img: 'img',
}
const VOID = new Set(['br', 'img', 'area', 'base', 'col', 'hr', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'embed', 'param'])
/** Opening one of these closes an open paragraph, as a browser would. */
const BLOCK = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'blockquote', 'figure'])

const escapeText = (text: string) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
/** Decodes the character references an attribute value arrives with (numeric, and the basic named ones). */
function decodeAttribute(raw: string): string {
  return raw.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? whole
    const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '�'
  })
}

const BASE = 'https://site.invalid'
/** An http(s) URL or a path on this site, as written, or null. */
function safeLink(raw: string): string | null {
  const value = decodeAttribute(raw).trim()
  if (/[\u0000-\u001f\u007f\s]/.test(value)) return null
  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) {
    const url = new URL(value, BASE)
    return url.origin === BASE ? url.pathname + url.search + url.hash : null
  }
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null
  } catch { return null }
}

const defaultImage = (src: string) => {
  const path = safeLink(src)
  return path && path.startsWith('/api/media/') ? path : null
}

/** The embed URL for a YouTube or Vimeo player address, built from its id, or null. */
function videoEmbed(raw: string): string | null {
  const href = safeLink(raw)
  if (!href || href.startsWith('/')) return null
  const url = new URL(href)
  const host = url.hostname.replace(/^www\./, '')
  const youtube = (host === 'youtube.com' || host === 'youtube-nocookie.com') && /^\/embed\/([\w-]{11})$/.exec(url.pathname)
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}`
  const vimeo = host === 'player.vimeo.com' && /^\/video\/(\d{1,12})$/.exec(url.pathname)
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`
  return null
}

const iframe = (src: string) =>
  `<iframe src="${escapeAttribute(src)}" title="Video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="fullscreen; picture-in-picture" allowfullscreen></iframe>`

export async function sanitizeRichText(html: string, options: SanitizeOptions = {}): Promise<string> {
  const image = options.image ?? defaultImage
  const out: string[] = []
  /** Elements this output opened and has not closed, by written name. */
  const open: string[] = []
  /** Inside a dropped element: text and elements are skipped until it ends. */
  let dropping = 0

  const close = (name: string) => {
    const at = open.lastIndexOf(name)
    if (at < 0) return
    while (open.length > at) out.push(`</${open.pop()}>`)
  }
  const start = (name: string, attributes = '') => {
    if (BLOCK.has(name) && open.at(-1) === 'p') close('p')
    if (name === 'a') close('a')
    if (name === 'li' && open.lastIndexOf('li') > Math.max(open.lastIndexOf('ul'), open.lastIndexOf('ol'))) close('li')
    out.push(`<${name}${attributes}>`)
    if (!VOID.has(name)) open.push(name)
  }

  await new HTMLRewriter()
    .on('*', {
      element(element) {
        const tag = element.tagName
        // `<p/>` and `<script/>` open an element in HTML like `<p>`: only void elements have no end.
        const hasEnd = !VOID.has(tag)
        if (dropping || DROP.has(tag)) {
          // An approved video is the one dropped element that leaves something behind.
          const video = !dropping && tag === 'iframe' ? videoEmbed(element.getAttribute('src') ?? '') : null
          if (video) { if (open.at(-1) === 'p') close('p'); out.push(iframe(video)) }
          if (hasEnd) { dropping++; element.onEndTag(() => { dropping-- }) }
          return
        }
        const name = KEEP[tag]
        if (!name) return
        let attributes = ''
        if (name === 'a') {
          const href = safeLink(element.getAttribute('href') ?? '')
          if (!href) return
          attributes = href.startsWith('/') ? ` href="${escapeAttribute(href)}"` : ` href="${escapeAttribute(href)}" rel="noopener noreferrer nofollow ugc" target="_blank"`
        } else if (name === 'img') {
          const src = image(element.getAttribute('src') ?? '')
          if (!src) return
          const alt = decodeAttribute(element.getAttribute('alt') ?? '').slice(0, 300)
          attributes = ` src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" loading="lazy"`
          for (const size of ['width', 'height']) {
            const value = element.getAttribute(size)
            if (value && /^\d{1,4}$/.test(value)) attributes += ` ${size}="${value}"`
          }
        }
        start(name, attributes)
        if (hasEnd) element.onEndTag(() => close(name))
      },
    })
    .onDocument({
      text(text) { if (!dropping && text.text) out.push(escapeText(text.text)) },
    })
    .transform(new Response(html))
    .arrayBuffer()

  while (open.length) out.push(`</${open.pop()}>`)
  return out.join('')
}
