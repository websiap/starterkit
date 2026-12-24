/** @jsxImportSource react */
// The text of questions, options, and passages: Markdown without HTML, `$…$` formulas, and `![](file:<id>)` images.
// It builds React elements and never sets HTML, except what KaTeX makes from a formula (it escapes its input).
import { Fragment, createContext, useContext, useEffect, useState, type ReactNode } from 'react'

/** Where an image or clip is loaded from: a staff route, or the participant's own attempt. */
export const FileUrl = createContext<(id: string) => string>(id => `/api/ujian/files/${id}`)

type Katex = typeof import('katex').default
let katex: Katex | null = null, loading: Promise<Katex> | null = null
/** KaTeX and its fonts, fetched only when a text has a formula. */
const load = () => loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([module]) => katex = module.default).catch(error => { loading = null; throw error })

export function Formula({ source, block = false }: { source: string; block?: boolean }) {
  const [ready, setReady] = useState(katex !== null)
  useEffect(() => { let on = true; if (!ready) load().then(() => { if (on) setReady(true) }, () => {}); return () => { on = false } }, [ready])
  if (!ready || !katex) return <code>{source}</code>
  return <span className={block ? 'block overflow-x-auto py-1' : undefined} dangerouslySetInnerHTML={{ __html: katex.renderToString(source, { throwOnError: false, displayMode: block, maxExpand: 200, strict: false }) }} />
}
function Picture({ id }: { id: string }) {
  const url = useContext(FileUrl), [failed, setFailed] = useState(false)
  if (failed) return <span className="my-2 inline-block rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">Gambar tidak bisa dimuat. <button type="button" className="underline underline-offset-2" onClick={() => setFailed(false)}>Coba lagi</button></span>
  return <img src={url(id)} alt="Gambar soal" className="my-2 block h-auto max-h-96 w-auto max-w-full rounded-lg border bg-white" onError={() => setFailed(true)} />
}

type Blank = (n: number) => ReactNode
const INLINE = /(\$\$[^$]+\$\$|\$[^$\n]+\$|!\[[^\]]*\]\(file:[A-Za-z0-9_-]+\)|\[\[\d{1,2}\]\]|`[^`\n]+`|\*\*[^\n]+?\*\*|\*[^*\n]+\*)/
function inline(text: string, blank?: Blank): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith('$$')) return <Formula key={i} source={part.slice(2, -2)} block />
    if (part.startsWith('$')) return <Formula key={i} source={part.slice(1, -1)} />
    if (part.startsWith('![')) return <Picture key={i} id={part.slice(part.indexOf('(file:') + 6, -1)} />
    if (part.startsWith('[[')) return <Fragment key={i}>{blank ? blank(Number(part.slice(2, -2))) : '____'}</Fragment>
    if (part.startsWith('`')) return <code key={i} className="rounded bg-muted px-1">{part.slice(1, -1)}</code>
    if (part.startsWith('**')) return <strong key={i}>{inline(part.slice(2, -2), blank)}</strong>
    return <em key={i}>{inline(part.slice(1, -1), blank)}</em>
  })
}
const lines = (list: string[], blank?: Blank) => list.map((line, i) => <Fragment key={i}>{i > 0 && <br />}{inline(line, blank)}</Fragment>)
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim())

/** Paragraphs, lists, tables, bold, italic. Anything else shows as it was typed. */
export function RichText({ text, blank }: { text: string; blank?: Blank }) {
  const blocks = text.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)
  return <div className="space-y-3 break-words">{blocks.map((block, i) => {
    const list = block.split('\n')
    if (list.length > 1 && list.every(line => line.trim().startsWith('|'))) {
      const rows = list.map(cells), head = rows[1]?.every(cell => /^:?-+:?$/.test(cell)) ? rows[0]! : null
      return <div key={i} className="overflow-x-auto"><table className="border-collapse text-[0.95em]">
        {head && <thead><tr>{head.map((cell, n) => <th key={n} className="border px-2 py-1 text-left font-semibold">{inline(cell, blank)}</th>)}</tr></thead>}
        <tbody>{rows.slice(head ? 2 : 0).map((row, r) => <tr key={r}>{row.map((cell, n) => <td key={n} className="border px-2 py-1">{inline(cell, blank)}</td>)}</tr>)}</tbody></table></div>
    }
    if (list.every(line => /^\s*[-•] /.test(line))) return <ul key={i} className="list-disc space-y-1 pl-6">{list.map((line, n) => <li key={n}>{inline(line.replace(/^\s*[-•] /, ''), blank)}</li>)}</ul>
    if (list.every(line => /^\s*\d+[.)] /.test(line))) return <ol key={i} className="list-decimal space-y-1 pl-6" start={Number(/\d+/.exec(list[0]!)![0])}>{list.map((line, n) => <li key={n}>{inline(line.replace(/^\s*\d+[.)] /, ''), blank)}</li>)}</ol>
    return <div key={i}>{lines(list, blank)}</div>
  })}</div>
}
/** The same text on one line of a list: no pictures, no breaks. */
export function BriefText({ text }: { text: string }) {
  return <>{inline(text.replace(/!\[[^\]]*\]\(file:[^)]+\)/g, '🖼').replace(/\$\$/g, '$').replace(/\s+/g, ' ').trim())}</>
}
