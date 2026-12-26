// Copied from usecase/lms. Markdown from admins (product descriptions) to HTML, Worker side. No raw HTML: markdown-it escapes
// tags. Links must be http(s) or mailto; images are off (an image could load any outside URL).
import MarkdownIt from 'markdown-it'
import { MEDIA_KEY } from './contract'

const md = new MarkdownIt({ html: false, linkify: true, typographer: false })
md.disable('image')
md.validateLink = (url: string) => /^(https?:\/\/|mailto:)/i.test(url.trim())
// Links open in a new tab, without handing the opener over.
md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  tokens[index]!.attrSet('target', '_blank')
  tokens[index]!.attrSet('rel', 'noopener noreferrer nofollow')
  return self.renderToken(tokens, index, options)
}

export const renderMarkdown = (source: string) => md.render(source)

// Halaman Tambahan: the same, plus links inside the store (`/produk`, same tab) and images uploaded to it.
const pageMd = new MarkdownIt({ html: false, linkify: true, typographer: false })
const inStore = (url: string) => /^\/(?![/\\])/.test(url)
pageMd.validateLink = (url: string) => md.validateLink(url) || inStore(url.trim())
pageMd.renderer.rules.link_open = (tokens, index, options, env, self) =>
  inStore(String(tokens[index]!.attrGet('href') ?? '')) ? self.renderToken(tokens, index, options) : md.renderer.rules.link_open!(tokens, index, options, env, self)
pageMd.renderer.rules.image = (tokens, index) => {
  const src = String(tokens[index]!.attrGet('src') ?? '')
  const alt = pageMd.utils.escapeHtml(tokens[index]!.content)
  return src.startsWith('/media/') && MEDIA_KEY.test(src.slice(7)) ? `<img src="${src}" alt="${alt}" loading="lazy">` : alt
}
export const renderPage = (source: string) => pageMd.render(source)

/** Plain text of markdown for a meta description: marks removed, whitespace folded, cut at a word. */
export function plainText(source: string, limit = 160): string {
  const text = source.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:>|[-+]\s)\s*/gm, ' ').replace(/-{2,}|[#*_`~|]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length <= limit) return text
  const cut = text.slice(0, limit)
  const at = cut.lastIndexOf(' ')
  return `${(at > limit * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`
}
