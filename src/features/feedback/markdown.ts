// Markdown written by visitors and staff (post bodies, help articles, changelog entries) to HTML: the one renderer of
// the portal, the widget, and the staff previews (Worker and browser). Copied from
// `usecase/lms`. No raw HTML: markdown-it escapes tags. Links must be http(s) or mailto; images are off (an image could
// load any outside URL).
import MarkdownIt from 'markdown-it'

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

/** Plain text of markdown for a meta description: marks removed, whitespace folded, cut at a word. */
export function plainText(source: string, limit = 160): string {
  const text = source.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#>*_`~|-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length <= limit) return text
  const cut = text.slice(0, limit)
  const at = cut.lastIndexOf(' ')
  return `${(at > limit * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`
}
