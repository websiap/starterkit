// The article of a web page, for the app's reader view (docs/keepit/SPEC.md, "Background work"): Readability finds it, and
// what is kept is written again here, element by element. The app puts the result in a page as it is, so nothing
// passes that is not on the lists below. No SQL: crawl.ts calls this between its locked steps.
import { isProbablyReaderable, Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom/worker'
import { publicUrl } from './page'

export type Article = { html: string; text: string }

/** Longer articles have no reader view. */
const HTML_MAX = 1024 * 1024
/** What of its text can be found by searching. */
const TEXT_MAX = 200_000
/** Less is a menu, a login form, or "enable JavaScript". */
const TEXT_MIN = 100
/** Front pages of news sites take Readability seconds and are no article: from this size on, a page must look like one. */
const LARGE = 3000
const ELEMENTS_MAX = 30_000
const DEPTH_MAX = 200

/** Dropped with everything inside. */
const DROP = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'canvas', 'video', 'audio', 'source', 'track',
  'form', 'input', 'button', 'select', 'textarea', 'head', 'title', 'link', 'meta', 'base', 'xmp', 'noembed', 'noframes', 'plaintext'])
/** Kept, under the name given. Anything else gives way to its content. */
const KEEP = new Map<string, string>([
  ...['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'code', 'kbd', 'samp', 'strong', 'b', 'em', 'i', 'u', 's',
    'del', 'ins', 'mark', 'small', 'sub', 'sup', 'cite', 'q', 'figure', 'figcaption', 'div', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'a', 'img',
  ].map((name): [string, string] => [name, name]),
  ['section', 'div'], ['article', 'div'], ['main', 'div'], ['header', 'div'], ['details', 'div'], ['summary', 'p'],
])
const VOID = new Set(['br', 'hr', 'img'])
/** Words on either side of one of these are not one word. */
const INLINE = new Set(['a', 'code', 'kbd', 'samp', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'cite', 'q'])

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attribute = (name: string, value: string) => ` ${name}="${escapeText(value).replace(/"/g, '&quot;')}"`
/** A small whole number, as an attribute. */
const count = (element: Element, name: string) => {
  const value = element.getAttribute(name)
  return value && /^\d{1,4}$/.test(value) ? attribute(name, value) : ''
}

/** The attributes an element keeps; null when it is nothing without the one it lacks. */
function attributes(element: Element, name: string, base: string): string | null {
  if (name === 'a') {
    const href = (element.getAttribute('href') ?? '').trim()
    if (/^mailto:[^\s]+$/i.test(href)) return attribute('href', href)
    // A place in the same page: its target has no name any more.
    const url = href.startsWith('#') ? null : publicUrl(href, base)
    return url && attribute('href', url)
  }
  if (name === 'img') {
    const src = publicUrl(element.getAttribute('src') ?? '', base)
    return src && attribute('src', src) + attribute('alt', (element.getAttribute('alt') ?? '').slice(0, 1000)) + count(element, 'width') + count(element, 'height')
  }
  if (name === 'td' || name === 'th') return count(element, 'colspan') + count(element, 'rowspan')
  return name === 'ol' ? count(element, 'start') : ''
}

/** Writes what is inside `root` again, as HTML and as text. Addresses are read against `base`. */
export function rewrite(root: Node, base: string): Article {
  const html: string[] = []
  const text: string[] = []
  const visit = (node: Node, depth: number) => {
    if (node.nodeType === 3) {
      html.push(escapeText(node.textContent ?? ''))
      text.push(node.textContent ?? '')
      return
    }
    if (node.nodeType !== 1 || depth > DEPTH_MAX) return
    const element = node as Element
    const tag = element.tagName.toLowerCase()
    if (DROP.has(tag)) return
    const name = KEEP.get(tag)
    const kept = name === undefined ? null : attributes(element, name, base)
    if (kept !== null) html.push(`<${name}${kept}>`)
    if (name !== undefined && !INLINE.has(name)) text.push(' ')
    if (name !== undefined && VOID.has(name)) return
    for (const child of element.childNodes) visit(child, depth + 1)
    if (kept !== null) html.push(`</${name}>`)
    if (name !== undefined && !INLINE.has(name)) text.push(' ')
  }
  for (const child of root.childNodes) visit(child, 0)
  return { html: html.join('').trim(), text: text.join('').replace(/\s+/g, ' ').trim() }
}

/** Where pages keep the address of a picture that loads when it comes into view. */
const LAZY = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-actualsrc', 'data-srcset', 'srcset']

function showLazyImages(document: Document) {
  for (const image of document.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? ''
    if (src && src !== '#' && !src.startsWith('data:')) continue
    const found = LAZY.map(name => image.getAttribute(name)?.trim().split(/\s+/)[0]).find(value => value && !value.startsWith('data:'))
    if (found) image.setAttribute('src', found)
  }
}

/** The page's article, or null when it has none worth showing. Never throws. */
export function readArticle(page: string, pageUrl: string): Article | null {
  try {
    // linkedom makes no `<body>` for a page that leaves it out.
    const source = /<body[\s>]/i.test(page) ? page : `<!doctype html><html><head></head><body>${page}</body></html>`
    const document = parseHTML(source).document as unknown as Document
    if (document.querySelectorAll('*').length > LARGE && !isProbablyReaderable(document)) return null
    const base = publicUrl(document.querySelector('base[href]')?.getAttribute('href') ?? '', pageUrl) ?? pageUrl
    showLazyImages(document)
    const found = new Readability<Node>(document, { charThreshold: 200, maxElemsToParse: ELEMENTS_MAX, serializer: node => node }).parse()
    if (!found?.content) return null
    const { html, text } = rewrite(found.content, base)
    if (text.length < TEXT_MIN || new TextEncoder().encode(html).length > HTML_MAX) return null
    return { html, text: text.slice(0, TEXT_MAX) }
  } catch (error) {
    console.warn('No article found', error instanceof Error ? error.message : error)
    return null
  }
}
