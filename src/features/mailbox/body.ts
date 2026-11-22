import type { InlineFile } from './server'

// Serving a stored HTML body (docs/mailbox/SPEC.md "Reading mail safely"). Taken from mailsiap (routes/emails.ts).

/** Types a `cid:` image may be inlined as. SVG is left out: it can carry script and links. */
const INLINEABLE = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'])
/** A body is built in memory and sent in one response: cap each image and all of them together. */
const MAX_INLINE_BYTES = 1_000_000
const MAX_INLINE_TOTAL = 5_000_000

const ANCHOR_TAG = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const TARGET_ATTR = /\starget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const REL_ATTR = /\srel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const HTTP_HREF = /\bhref\s*=\s*(?:"\s*https?:|'\s*https?:|https?:)/i

/**
 * Opens every http(s) link in a new tab: the body is sandboxed and cannot navigate its own frame, so without this a
 * click does nothing. `target` and `rel` are replaced, not kept: a message is attacker-controlled, and `rel="opener"`
 * would give the opened page a handle on the frame it came from.
 */
export function openLinksInNewTab(html: string): string {
  return html.replace(ANCHOR_TAG, (whole, attrs: string) => {
    if (!HTTP_HREF.test(attrs)) return whole
    return `<a${attrs.replace(TARGET_ATTR, '').replace(REL_ATTR, '')} target="_blank" rel="noopener noreferrer">`
  })
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * Replaces `src="cid:…"` with a `data:` URI of the matching attachment. Under `sandbox` the document has no origin, so
 * an authenticated request for the attachment could not carry the session cookie. A reference with no match (not an
 * allowed type, too big, file gone) stays as written.
 */
export async function inlineCidImages(html: string, files: InlineFile[], bucket: R2Bucket): Promise<string> {
  const refs = /src\s*=\s*(?:"cid:([^"]+)"|'cid:([^']+)'|cid:([^\s>]+))/gi
  const wanted = new Set([...html.matchAll(refs)].map(match => (match[1] ?? match[2] ?? match[3] ?? '').trim().toLowerCase()))
  if (!wanted.size) return html
  const resolved = new Map<string, string>()
  let budget = MAX_INLINE_TOTAL
  for (const file of files) {
    const cid = file.content_id.toLowerCase()
    const type = file.content_type.toLowerCase().split(';')[0]!.trim()
    if (!wanted.has(cid) || resolved.has(cid) || !INLINEABLE.has(type) || file.size_bytes > MAX_INLINE_BYTES || file.size_bytes > budget) continue
    const object = await bucket.get(file.r2_key)
    if (!object) continue
    const buffer = await object.arrayBuffer()
    budget -= buffer.byteLength
    resolved.set(cid, `data:${type};base64,${toBase64(buffer)}`)
  }
  return html.replace(refs, (whole, double, single, bare) => {
    const uri = resolved.get(String(double ?? single ?? bare ?? '').trim().toLowerCase())
    return uri ? `src="${uri}"` : whole
  })
}

/**
 * The headers that make a body safe to open (SPEC "Reading mail safely"). `sandbox` gives it a unique origin and no
 * scripting even when the URL is opened directly; `img-src` withholds remote images until `showImages`. Links need
 * `allow-popups` here as well as on the iframe (the two sandboxes intersect); no script can run to open a window, so
 * only a click by the reader does.
 */
export function bodyHeaders(showImages: boolean): HeadersInit {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': [
      "default-src 'none'",
      "style-src 'unsafe-inline'",
      showImages ? "img-src 'self' data: https: http:" : "img-src 'self' data:",
      'font-src data:',
      'sandbox allow-popups allow-popups-to-escape-sandbox',
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  }
}
