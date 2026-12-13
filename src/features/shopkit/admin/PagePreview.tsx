/** @jsxImportSource react */
// Loaded on demand: markdown-it stays out of the admin's first bundle. The same renderer as the store.
import { renderPage } from '@/features/shopkit/markdown'

export default function PagePreview({ source }: { source: string }) {
  return <div className={PROSE} dangerouslySetInnerHTML={{ __html: renderPage(source) }} />
}

const PROSE = ['leading-relaxed [overflow-wrap:anywhere] [&>*+*]:mt-3 [&>:first-child]:mt-0',
  '[&_h1]:mt-5 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold',
  '[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_img]:rounded-xl',
  '[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1',
  '[&_th]:border [&_th]:px-2 [&_td]:border [&_td]:px-2'].join(' ')
