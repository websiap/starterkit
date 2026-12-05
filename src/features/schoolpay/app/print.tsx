/** @jsxImportSource react */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ReceiptSchool } from '../contract'
import { useMe } from './me'

// Printing (receipts, savings slips and statements, reports). A paper is its own document, mounted at the end of
// <body> only while printing: the app is not shown on paper at all (display: none, not just hidden), so nothing of
// the screen layout, its scroll areas or an open drawer can add blank pages or cut the paper. On screen it never shows.

/** A CSS string literal: the text quoted, with quotes and backslashes escaped. */
const cssString = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const STYLE = (size: 'A4' | 'A5', footer: string | null) => `
@media screen { .print-doc { display: none } }
@media print {
  @page { size: ${size} portrait; margin: ${size === 'A4' ? '14mm 12mm 16mm' : '8mm 8mm 10mm'};
    ${footer === null ? '' : `@bottom-left { content: ${cssString(footer)}; font-size: 7.5pt; color: #444 }
    @bottom-right { content: "Halaman " counter(page) " dari " counter(pages); font-size: 7.5pt; color: #444 }`} }
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important }
  body:has(> .print-doc) > *:not(.print-doc) { display: none !important }
  .print-doc { display: block; color: #000; font-size: ${size === 'A4' ? '9.5pt' : '9pt'}; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact }
  .print-doc table { width: 100%; border-collapse: collapse }
  .print-doc thead { display: table-header-group }
  .print-doc th { text-align: left; font-weight: 600; border-bottom: 0.75pt solid #000; padding: 2pt 4pt; vertical-align: bottom }
  .print-doc td { border-bottom: 0.5pt solid #bbb; padding: 2pt 4pt; vertical-align: top }
  .print-doc tfoot td { border-top: 0.75pt solid #000; border-bottom: 0; font-weight: 600 }
  .print-doc tr { break-inside: avoid }
  .print-doc .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums }
  .print-doc .muted { color: #555 }
  .print-doc section { break-inside: auto }
  .print-doc h2, .print-doc h3 { break-after: avoid }
  .print-doc .page-break { break-before: page }
  .print-doc .demo-stamp { position: fixed; top: 42%; left: 0; right: 0; text-align: center; font-size: 64pt; font-weight: 700; letter-spacing: 8pt; color: rgba(200, 0, 0, 0.16); transform: rotate(-28deg); pointer-events: none }
}`

/**
 * The paper: `size` A4 (reports) or A5 (receipts, slips); `footer` (who printed it and when) and page numbers go in
 * the page margin. Mount it only while printing (`usePrint`).
 */
export function PrintDocument({ size, footer = null, children }: { size: 'A4' | 'A5'; footer?: string | null; children: ReactNode }) {
  // Sample data (SPEC 13.2) is stamped CONTOH on every page.
  const demo = !!useMe().me?.demo
  return createPortal(<div className="print-doc"><style>{STYLE(size, footer)}</style>{demo && <div className="demo-stamp" aria-hidden>CONTOH</div>}{children}</div>, document.body)
}

/**
 * What is being printed (a value of the caller's choice), or null. `print(value)` mounts its paper, opens the print
 * dialog once React has drawn it, and unmounts it after printing.
 */
export function usePrint<T>() {
  const [printing, setPrinting] = useState<T | null>(null)
  useEffect(() => {
    if (printing === null) return
    const done = () => setPrinting(null)
    window.addEventListener('afterprint', done)
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => window.print()) })
    return () => { window.removeEventListener('afterprint', done); cancelAnimationFrame(frame) }
  }, [printing])
  const print = useCallback((value: T) => setPrinting(value), [])
  return { printing, print }
}

/** `Dicetak oleh admin, 5 Desember 2026 10.21`, for a report's footer. */
export const printedBy = (username: string) =>
  `Dicetak oleh ${username || '–'}, ${new Date().toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`

/** The school's name and address over a rule, then the report's title and what it covers. */
export function Letterhead({ school, title, subtitle }: { school: ReceiptSchool; title: string; subtitle?: ReactNode }) {
  return (
    <header className="mb-4">
      <div className="border-b-2 border-black pb-2">
        <p className="text-[13pt] font-bold uppercase">{school.schoolName}</p>
        {school.schoolAddress && <p className="whitespace-pre-line">{school.schoolAddress}</p>}
      </div>
      <h1 className="mt-3 text-center text-[12pt] font-bold uppercase">{title}</h1>
      {subtitle && <p className="text-center">{subtitle}</p>}
    </header>
  )
}

/** Two signature blocks with a line for the name, side by side. */
export function Signatures({ left, right, date }: { left: { role: string; name?: string }; right: { role: string; name?: string }; date?: string }) {
  const block = (who: { role: string; name?: string }, dated = false) => (
    <div className="text-center">
      <p className={dated ? '' : 'invisible'}>{date ?? '-'}</p>
      <p>{who.role}</p>
      <p className="mt-14">( {who.name || <span className="inline-block w-40" />} )</p>
    </div>
  )
  return <div className="mt-8 grid grid-cols-2 gap-8 break-inside-avoid">{block(left)}{block(right, true)}</div>
}
