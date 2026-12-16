// Formatted text of the Teks block (SPEC 5): headings, paragraphs, lists, links, images, tables, and inline styles stay;
// scripts, event handlers, iframes, forms, and `javascript:` URLs go. Runs where HTMLRewriter exists: the Worker and
// the Durable Object, never the browser.
//
// Copied from the donations branch (`src/features/donations/sanitize.ts`): HTMLRewriter is used only as the
// tokenizer, and the output is written here from its events, never passed through. Its pass-through output cannot be
// trusted: an end tag with no open element (`</div>`) produces no event and would be copied as is, and attribute values
// arrive with their character references undecoded (`java&#x73;cript:`). Writing the output ourselves gives:
// - only allowlisted elements, each with only its allowlisted, validated attributes (styles by property and value);
// - balanced tags (an end tag closes only an element this output opened; whatever is open at the end is closed);
// - text with `<` and `>` escaped; no comments, doctype, scripts, styles, iframes, or forms.
// Sanitizing sanitized content returns it unchanged.

/** Elements dropped with everything inside them. */
const DROP = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'template', 'iframe', 'frame', 'frameset', 'object',
  'embed', 'svg', 'math', 'select', 'button', 'form', 'input', 'head', 'xmp', 'noembed', 'noframes', 'plaintext', 'video', 'audio',
  'canvas', 'option', 'link', 'meta', 'base'])
/** Elements kept, under the name written. Every other element is unwrapped: its content stays, the tag goes. */
const KEEP: Record<string, string> = {
  p: 'p', div: 'div', span: 'span', br: 'br', hr: 'hr', h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h4', h5: 'h4', h6: 'h4',
  ul: 'ul', ol: 'ol', li: 'li', strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 's', strike: 's', del: 's',
  sub: 'sub', sup: 'sup', code: 'code', pre: 'pre', blockquote: 'blockquote', a: 'a', img: 'img',
  table: 'table', caption: 'caption', thead: 'thead', tbody: 'tbody', tfoot: 'tfoot', tr: 'tr', th: 'th', td: 'td',
}
const VOID = new Set(['br', 'hr', 'img', 'area', 'base', 'col', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'embed', 'param'])
/** Opening one of these closes an open paragraph, as a browser would. */
const BLOCK = new Set(['p', 'div', 'h2', 'h3', 'h4', 'ul', 'ol', 'blockquote', 'pre', 'table', 'hr'])
/** Table parts close the cell or row still open before them, as a browser would. */
const CELL = new Set(['th', 'td'])

/** Inline style properties kept, and the values each may take. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*[\d.%\s,/]+\)|hsla?\(\s*[\d.%\sdeg,/]+\))$/i
const LENGTH = /^(0|\d{1,4}(\.\d{1,2})?(px|em|rem|%|pt))$/i
const LENGTHS = /^(0|\d{1,4}(\.\d{1,2})?(px|em|rem|%|pt))( (0|\d{1,4}(\.\d{1,2})?(px|em|rem|%|pt))){0,3}$/i
const STYLES: Record<string, (value: string) => boolean> = {
  'color': (v) => COLOR.test(v),
  'background-color': (v) => COLOR.test(v),
  'text-align': (v) => /^(left|right|center|justify|start|end)$/i.test(v),
  'font-weight': (v) => /^(normal|bold|bolder|lighter|[1-9]00)$/i.test(v),
  'font-style': (v) => /^(normal|italic|oblique)$/i.test(v),
  'text-decoration': (v) => /^(none|underline|line-through|overline)( (underline|line-through|overline))*$/i.test(v),
  'font-size': (v) => LENGTH.test(v) || /^(x{0,2}-?small|medium|x{0,3}-?large|smaller|larger)$/i.test(v),
  'line-height': (v) => LENGTH.test(v) || /^(normal|\d(\.\d{1,2})?)$/.test(v),
  'vertical-align': (v) => /^(top|middle|bottom|baseline)$/i.test(v),
  'width': (v) => LENGTH.test(v) || v === 'auto',
  'padding': (v) => LENGTHS.test(v),
  'border': (v) => /^(none|0|\d{1,2}px (solid|dashed|dotted|double) (#[0-9a-f]{3,8}|[a-z]{3,20}))$/i.test(v),
  'border-collapse': (v) => /^(collapse|separate)$/i.test(v),
}

const escapeText = (text: string) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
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
export function safeLink(raw: string): string | null {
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

/** The kept declarations of a style attribute, normalised (`color: red; font-weight: bold`), or ''. */
function safeStyle(raw: string): string {
  const kept: string[] = []
  for (const declaration of decodeAttribute(raw).split(';')) {
    const colon = declaration.indexOf(':')
    if (colon < 0) continue
    const property = declaration.slice(0, colon).trim().toLowerCase()
    const value = declaration.slice(colon + 1).trim().replace(/\s+/g, ' ').replace(/\s*!important$/i, '')
    const allowed = STYLES[property]
    if (allowed && value.length <= 60 && !/[\\"'<>;]|\/\*/.test(value) && allowed(value)) kept.push(`${property}: ${value}`)
  }
  return kept.join('; ')
}

export async function sanitizeHtml(html: string): Promise<string> {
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
  /** Closes `name` only when it is open inside the nearest `within` (a `<li>` of this list, not of an outer one). */
  const closeInside = (name: string, within: string[]) => {
    if (open.lastIndexOf(name) > Math.max(...within.map((w) => open.lastIndexOf(w)))) close(name)
  }
  const start = (name: string, attributes = '') => {
    if (BLOCK.has(name) && open.at(-1) === 'p') close('p')
    if (name === 'a') close('a')
    if (name === 'li') closeInside('li', ['ul', 'ol'])
    if (CELL.has(name)) { closeInside('td', ['tr', 'table']); closeInside('th', ['tr', 'table']) }
    if (name === 'tr') closeInside('tr', ['table', 'thead', 'tbody', 'tfoot'])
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
          const src = safeLink(element.getAttribute('src') ?? '')
          if (!src) return
          const alt = decodeAttribute(element.getAttribute('alt') ?? '').slice(0, 300)
          attributes = ` src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" loading="lazy"`
          for (const size of ['width', 'height']) {
            const value = element.getAttribute(size)
            if (value && /^\d{1,4}$/.test(value)) attributes += ` ${size}="${value}"`
          }
        } else if (CELL.has(name)) {
          for (const span of ['colspan', 'rowspan']) {
            const value = element.getAttribute(span)
            if (value && /^[1-9]\d?$/.test(value)) attributes += ` ${span}="${value}"`
          }
        }
        const style = safeStyle(element.getAttribute('style') ?? '')
        if (style) attributes += ` style="${escapeAttribute(style)}"`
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

/** Whether sanitized HTML shows something: text other than spaces, or an image. */
export const hasContent = (html: string) => html.includes('<img ') || html.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '') !== ''
