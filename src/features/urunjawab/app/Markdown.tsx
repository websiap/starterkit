/** @jsxImportSource react */
import { renderMarkdown } from '../markdown'
import { PROSE } from './styles'

/** Markdown as the public pages show it. markdown-it escapes HTML (markdown.ts), so its result is safe to insert. */
export default function Markdown({ source }: { source: string }) {
  return <div className={PROSE} dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}
