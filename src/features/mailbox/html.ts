// Text helpers for received HTML, used by the email hook. Taken from mailsiap (packages/app/src/lib/sanitize.ts).

/*
 * stripActiveContent removes what could execute and nothing else: `<script>` blocks, `on*` attributes, and
 * `javascript:`/`vbscript:` URLs. The layout an email was designed with is kept.
 *
 * This is NOT a security boundary. It is regex over HTML, and HTML has more ways to write a handler than a regex can
 * list (`<img/onerror=…>`, entity-encoded schemes, `srcdoc`, `<meta http-equiv=refresh>`). What stops scripts is the
 * CSP with `sandbox` on the body response and the sandboxed iframe that frames it (docs/mailbox/SPEC.md "Reading mail
 * safely"). Never relax either on the strength of this function.
 */
const SCRIPT_BLOCK = /<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi
const EVENT_ATTR = /\son[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi
const SCRIPT_URL_ATTR = /\s(href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript)\s*:[^"]*"|'\s*(?:javascript|vbscript)\s*:[^']*'|(?:javascript|vbscript)\s*:[^\s>]*)/gi

export function stripActiveContent(html: string): string {
  return html.replace(SCRIPT_BLOCK, '').replace(EVENT_ATTR, '').replace(SCRIPT_URL_ATTR, '')
}

/** `<img>` tags whose source is a remote URL: what the reading pane offers to show. `cid:` and `data:` do not count. */
export function countRemoteImages(html: string): number {
  return html.match(/<img\b[^>]*\bsrc\s*=\s*(?:"|')?\s*https?:/gi)?.length ?? 0
}

/** Rough plain text of an HTML body, for search and the snippet when a message has no text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}
