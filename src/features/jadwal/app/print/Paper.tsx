/** @jsxImportSource react */
// Paper: what is printed is its own document at the end of <body>, and the app itself is not printed, so its layout
// cannot cut a row or add an empty page. After `usecase/ruangujian`, `app/print/Paper.tsx`.
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BrandLogo } from '@/features/brand/Logo'
import { brandOf } from '@/features/brand/brand'
import { usePublicSettings } from '@/ui/site'
import type { DraftInfo, State } from '../../contract'
import { byId } from '../../data'
import { when } from '../bits'

// A sheet is as high as the page inside its margins, less a millimetre for rounding, so each one is exactly one page.
const style = (wide: boolean) => `
.paper { background: #fff; color: #000; font-size: 9pt; line-height: 1.2 }
.paper .sheet { height: ${wide ? 189 : 276}mm; overflow: hidden; display: flex; flex-direction: column }
.paper .codes { font-size: 7.5pt; line-height: 1.35 }
.paper section + section { break-before: page }
@media screen { .print-doc { display: none } }
@media print {
  @page { size: A4 ${wide ? 'landscape' : 'portrait'}; margin: 10mm }
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important }
  body:has(> .print-doc) > *:not(.print-doc) { display: none !important }
  .print-doc { print-color-adjust: exact; -webkit-print-color-adjust: exact }
}`

/** `preview` is the first sheet; `children` are all of them, and only they are printed. */
export function Paper({ wide, preview, children }: { wide: boolean; preview: ReactNode; children: ReactNode }) {
  return <><style>{style(wide)}</style>
    <div className="overflow-x-auto rounded-xl border bg-muted p-3 [contain:inline-size] sm:p-6"><div className="paper mx-auto shadow-sm" style={{ width: wide ? '297mm' : '210mm', padding: '10mm' }}>{preview}</div></div>
    {createPortal(<div className="paper print-doc">{children}</div>, document.body)}</>
}

/** The top of a sheet: the school, what this is, the term, and whether it is in effect. */
export function Letterhead({ state, info, title, note }: { state: State; info: DraftInfo; title: string; note: string }) {
  const { logo } = brandOf(usePublicSettings()), { school, city } = state.about
  return <header className="mb-[3mm] flex items-end justify-between gap-[6mm] border-b-2 border-black pb-[2.5mm]">
    <div className="flex min-w-0 items-center gap-[4mm]">{logo && <BrandLogo logo={{ ...logo, dark: logo.light }} alt="" className="h-[14mm] w-auto max-w-[40mm] object-contain" />}
      <div className="min-w-0"><p className="truncate text-[9pt]">{[school, city].filter(Boolean).join(', ')}</p><h2 className="line-clamp-2 text-[15pt] leading-tight font-bold">{title}</h2><p className="truncate text-[9pt]">{note}</p></div></div>
    <div className="shrink-0 text-right text-[8.5pt]">{info.status === 'draft' && <p className="mb-[1mm] inline-block border-2 border-black px-[3mm] py-[0.5mm] text-[12pt] font-bold">DRAF</p>}<p>{byId(state.terms, state.term)?.name}</p>
      <p>{info.status === 'draft' ? 'Belum diterbitkan' : `Terbit ${when(info.publishedAt!)}`}{info.status === 'archived' && ' (sudah diganti)'}</p></div>
  </header>
}
