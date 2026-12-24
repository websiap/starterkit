/** @jsxImportSource react */
// Printing (SPEC 13), after `usecase/school-payment` `app/print.tsx`: what goes on paper is its own document at the end of
// <body>, and the app itself is not printed, so its layout cannot cut a row or add an empty page.
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import { BrandLogo } from '@/features/brand/Logo'
import { brandOf } from '@/features/brand/brand'
import { Button } from '@/ui/components/button'
import { PageHeader } from '@/ui/page'
import { usePublicSettings, useSiteTitle } from '@/ui/site'

const STYLE = `
.paper { background: #fff; color: #000; font-size: 10pt; line-height: 1.35 }
.paper table { width: 100%; border-collapse: collapse }
.paper thead { display: table-header-group }
.paper tr, .paper .whole { break-inside: avoid }
.paper th, .paper td { border: 0.5pt solid #555; padding: 0.9mm 2mm; text-align: left; overflow-wrap: anywhere }
.paper th { font-weight: 600; background: #eee }
.paper .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums }
.paper section + section { break-before: page }
@media screen { .print-doc { display: none } .paper section + section { margin-top: 12mm; border-top: 1px dashed #999; padding-top: 12mm } }
@media print {
  @page { size: A4 portrait; margin: 12mm 10mm }
  html, body { background: #fff !important; height: auto !important; min-height: 0 !important; overflow: visible !important }
  body:has(> .print-doc) > *:not(.print-doc) { display: none !important }
  .print-doc { print-color-adjust: exact; -webkit-print-color-adjust: exact }
}`

/** The page around a paper: what to print, the button, and how it will look. `preview` when all of it is too long to show. */
export function PrintPage({ back, title, description, controls, note, ready, preview, children }: { back: { to: string; label: string }; title: string; description?: string; controls?: ReactNode; note?: ReactNode; ready: boolean; preview?: ReactNode; children: ReactNode }) {
  return <div className="space-y-5"><style>{STYLE}</style>
    <PageHeader back={back} title={title} description={description} actions={<Button disabled={!ready} onClick={() => print()}><Printer />Cetak</Button>} />
    {controls && <div className="flex flex-wrap items-center gap-3">{controls}</div>}
    {note && <p className="text-sm text-muted-foreground">{note}</p>}
    {ready ? <><div className="overflow-x-auto rounded-xl border bg-muted p-3 sm:p-6"><div className="paper mx-auto w-[210mm] px-[10mm] py-[12mm] shadow-sm">{preview ?? children}</div></div>{createPortal(<div className="paper print-doc">{children}</div>, document.body)}</> : children}
  </div>
}

export function Letterhead({ title, facts = [] }: { title: string; facts?: [string, string][] }) {
  const settings = usePublicSettings(), { logo } = brandOf(settings), city = settings['ujian.city'], name = useSiteTitle()
  return <header className="mb-[4mm]">
    <div className="flex items-center justify-center gap-[4mm] border-b-2 border-black pb-[3mm]">{logo && <BrandLogo logo={logo} alt="" className="h-[14mm] w-auto max-w-[40mm] object-contain" />}<div className="text-center"><p className="text-[14pt] font-bold break-words uppercase">{name}</p>{city && <p>{city}</p>}</div></div>
    <h2 className="mt-[4mm] text-center text-[12pt] font-bold uppercase">{title}</h2>
    {facts.length > 0 && <dl className="mt-[3mm] grid grid-cols-[28mm_1fr] gap-x-[2mm]">{facts.map(([label, value]) => <div key={label} className="contents"><dt>{label}</dt><dd className="break-words">: {value}</dd></div>)}</dl>}
  </header>
}
/** Places to sign, two beside each other at most. An empty name leaves a line. */
export function Signatures({ role, names, above }: { role: string; names: string[]; above?: string }) {
  return <div className="mt-[4mm] flex flex-wrap justify-end gap-x-[10mm] gap-y-[6mm]">{names.map((name, i) => <div key={i} className="whole w-[70mm] text-center">{above && <p>{above}</p>}<p>{role}</p><p className="mt-[14mm] break-words">{name || '(                                        )'}</p></div>)}</div>
}
