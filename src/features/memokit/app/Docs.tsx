/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'

import type { Doc } from '@/features/memokit/contract'
import { LOCALE } from '@/locale'
type DocSummary = Omit<Doc, 'content'>
type Space = { id: number; slug: string; title: string }
type DocList = DocSummary[]
const DOCS = '/api/memokit/docs'
const SPACES = '/api/memokit/spaces'

export default function Docs() {
  const { data: docs, error } = useQuery<DocList>({ queryKey: [DOCS] })
  const { data: spaces } = useQuery<Space[]>({ queryKey: [SPACES] })
  const [space, setSpace] = useState('')
  const [query, setQuery] = useState('')
  const labels = new Map((spaces ?? []).map((item) => [item.id, item.title]))
  const filtered = docs?.filter((doc) => (!space || doc.space_id === Number(space)) && (!query || `${doc.title} ${doc.slug}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())))
  return <div className="space-y-6">
    <PageHeader title="Dokumen" description="Catatan Markdown dengan tautan [[slug]] dan memori terkait." actions={<Button asChild><Link to="/app/docs/create/new"><Plus />Dokumen baru</Link></Button>} />
    <div className="flex flex-col gap-3 sm:flex-row"><Input aria-label="Cari dokumen" placeholder="Cari judul atau slug…" value={query} onChange={(event) => setQuery(event.target.value)} /><select aria-label="Filter ruang" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-64" value={space} onChange={(event) => setSpace(event.target.value)}><option value="">Semua ruang</option>{spaces?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></div>
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {!docs && !error && <p role="status">Memuat dokumen…</p>}
    {filtered?.length === 0 && <div className="rounded-lg border border-dashed p-8 text-center"><FileText className="mx-auto mb-2 size-8 text-muted-foreground" /><p className="text-sm text-muted-foreground">{docs?.length ? 'Tidak ada dokumen yang cocok.' : 'Belum ada dokumen.'}</p></div>}
    {filtered && filtered.length > 0 && <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{filtered.map((doc) => <li key={doc.id}><Link to={`/app/docs/${encodeURIComponent(doc.slug)}`} className="block h-full rounded-lg border p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><div className="flex items-start justify-between gap-3"><h2 className="break-words font-medium">{doc.title}</h2>{doc.space_id && <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs">{labels.get(doc.space_id) ?? 'Ruang'}</span>}</div><p className="mt-2 break-all font-mono text-xs text-muted-foreground">{doc.slug}</p><p className="mt-3 text-xs text-muted-foreground">Diperbarui {new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' }).format(new Date(doc.updated_at))}</p></Link></li>)}</ul>}
  </div>
}
/** Render a deliberately small Markdown subset as React nodes: no HTML parsing or raw HTML is ever enabled. */
export function Markdown({ source }: { source: string }) {
  const lines = source.split(/\r?\n/)
  const blocks: React.ReactNode[] = []
  let paragraph: string[] = []
  let code: string[] | null = null
  const flush = () => { if (paragraph.length) { blocks.push(<p key={`p${blocks.length}`} className="mb-3 whitespace-pre-wrap break-words">{inline(paragraph.join('\n'))}</p>); paragraph = [] } }
  for (const line of lines) {
    if (line.startsWith('```')) { flush(); if (code) { blocks.push(<pre key={`c${blocks.length}`} className="mb-3 max-w-full overflow-x-auto rounded-md bg-muted p-3 text-sm"><code>{code.join('\n')}</code></pre>); code = null } else code = []; continue }
    if (code) { code.push(line); continue }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line)
    if (heading) { flush(); const Tag = `h${heading[1].length}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'; blocks.push(<Tag key={`h${blocks.length}`} className="mb-2 mt-4 break-words font-semibold">{inline(heading[2])}</Tag>); continue }
    if (!line.trim()) flush()
    else paragraph.push(line)
  }
  if (code) blocks.push(<pre key={`c${blocks.length}`} className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-sm"><code>{code.join('\n')}</code></pre>)
  flush()
  return <div className="min-w-0">{blocks}</div>
}

function inline(text: string): React.ReactNode[] {
  const result: React.ReactNode[] = []
  const token = /\[\[[a-z0-9-]+\]\]|`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/g
  let last = 0
  for (const match of text.matchAll(token)) {
    const index = match.index!
    if (index > last) result.push(text.slice(last, index))
    const value = match[0]
    if (value.startsWith('`')) result.push(<code key={index} className="rounded bg-muted px-1">{value.slice(1, -1)}</code>)
    else if (value.startsWith('**')) result.push(<strong key={index}>{value.slice(2, -2)}</strong>)
    else {
      if (value.startsWith('[[')) {
        const slug = value.slice(2, -2)
        result.push(<Link key={index} to={`/app/docs/${slug}`} className="text-primary underline">{slug}</Link>)
        last = index + value.length
        continue
      }
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(value)!
      const href = safeHref(link[2])
      result.push(href ? <a key={index} href={href} className="text-primary underline" target={/^(https?:|mailto:)/i.test(href) ? '_blank' : undefined} rel="noreferrer">{link[1]}</a> : link[1])
    }
    last = index + value.length
  }
  if (last < text.length) result.push(text.slice(last))
  return result
}

function safeHref(href: string): string | null {
  const value = href.trim()
  if (!value || /[\u0000-\u0020]/.test(value) || /^\/\//.test(value)) return null
  if (/^(https?:|mailto:)/i.test(value)) return value
  if (/^[a-z][a-z\d+.-]*:/i.test(value)) return null
  return value
}
