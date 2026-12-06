/** @jsxImportSource react */
// Loaded on demand (markdown-it stays out of the admin's first bundle). Same renderer as the public site.
import { renderMarkdown } from '@/features/blog/markdown'

export default function MarkdownPreview({ source }: { source: string }) {
  return <div className={PROSE} dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />
}

const PROSE = ['leading-relaxed [overflow-wrap:anywhere] [&>*+*]:mt-3 [&>:first-child]:mt-0',
  '[&_h1]:mt-5 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:mt-4 [&_h3]:text-lg [&_h3]:font-bold',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_img]:rounded-md',
  '[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground',
  '[&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3',
  '[&_th]:border [&_th]:px-2 [&_td]:border [&_td]:px-2'].join(' ')
