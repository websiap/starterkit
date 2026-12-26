// Formatted text as the creator types it, in descriptions and text blocks (SPEC 25): what counts as plain text, line breaks, and the text and images in
// sanitised HTML. Browser-safe; the sanitising itself (sanitize.ts) runs in the Worker.
const TAG = /<\/?[a-z][a-z0-9]*(\s[^<>]*)?\/?>/i
const BLOCK = 'p|div|h[1-6]|ul|ol|li|table|caption|thead|tbody|tfoot|tr|td|th|blockquote|hr|br'
const ENDS_IN_BLOCK = new RegExp(`</?(${BLOCK})(\\s[^<>]*)?/?>$`, 'i'), STARTS_WITH_BLOCK = new RegExp(`^</?(${BLOCK})[\\s/>]`, 'i')

/** Whether text holds any tag at all. */
export const hasTag = (text: string) => TAG.test(text)

/** Plain text as HTML that shows the same: `<` and `&` as typed, and every line break. Never '' for text; '' for ''. */
export const plainToHtml = (text: string) =>
  text && `<p>${breakLines(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))}</p>`

/** Line breaks typed between words become `<br>`; those that only set tags apart stay as they are. */
export function breakLines(html: string): string {
  if (/<pre[\s>]/i.test(html)) return html
  return html.replace(/[ \t]*\n[ \t\n]*/g, (gap, at: number) =>
    (ENDS_IN_BLOCK.test(html.slice(0, at)) || STARTS_WITH_BLOCK.test(html.slice(at + gap.length)) ? '\n' : '<br>\n'.repeat(gap.split('\n').length - 1)))
}

/** The HTML of a description or text block as typed: plain text when it holds no tag at all. */
export const typedHtml = (typed: string) => {
  const text = typed.replace(/\r\n?/g, '\n').trim()
  return hasTag(text) ? breakLines(text) : plainToHtml(text)
}

/** Stored HTML as a form opens it: without any tag (a text block of version 1) in a paragraph, so that saving never takes its `&amp;` for typed text. */
export const formHtml = (html: string) => (html && !hasTag(html) ? `<p>${html}</p>` : html)

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
/** The text of sanitised HTML in one line, for the page's meta description. */
export const plainText = (html: string) => html.replace(/<[^>]*>/g, (tag) => (/^<\/?(strong|em|u|s|sub|sup|code|a|span)\b/.test(tag) ? '' : ' '))
  .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? whole
    const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
  }).replace(/\s+/g, ' ').trim()

/** The keys of uploaded images shown in formatted text. */
export const imagesIn = (html: string) => [...html.matchAll(/\/media\/(m-[0-9a-f]{32}\.(?:webp|jpg|png|gif))/g)].map((m) => m[1]!)
