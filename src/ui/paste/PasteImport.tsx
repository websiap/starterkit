/** @jsxImportSource react */
import { useMemo, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, ClipboardPaste, Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { guessMapping, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/mapping'
import { parsePaste, toTsv } from '@/ui/paste/parse'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

/**
 * Import by pasting cells copied from Excel or Google Sheets, in four steps: paste, match columns to fields (guessed
 * from the header row), preview with the server's errors per cell, save. `preview` (a read) and `commit` (a write
 * that saves every row or none) both get the mapped records; the server checks everything again on commit.
 * `example` is copied by "Salin contoh" as a template to fill in a sheet.
 */
const NONE = '__none__'

export type { ImportField, ImportIssue, ImportRecord }

export function PasteImport({ open, onOpenChange, title, description, fields, example, maxRows = 1000, preview, commit, onDone }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  fields: ImportField[]
  /** A header row and one or two sample rows, in field order. */
  example?: string[][]
  maxRows?: number
  preview: (records: ImportRecord[]) => Promise<ImportIssue[]>
  /** Resolves with a sentence for the result ("120 kontak ditambahkan."). Throwing shows the error and stays. */
  commit: (records: ImportRecord[]) => Promise<string>
  onDone?: () => void
}) {
  const [step, setStep] = useState<'paste' | 'map' | 'preview' | 'done'>('paste')
  const [text, setText] = useState('')
  const [hasHeader, setHasHeader] = useState(true)
  const [mapping, setMapping] = useState<Record<string, number | null>>({})
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [issues, setIssues] = useState<ImportIssue[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState('')

  const cells = useMemo(() => parsePaste(text), [text])
  const width = Math.max(0, ...cells.map((row) => row.length))
  const headers = hasHeader && cells[0] ? Array.from({ length: width }, (_, i) => cells[0]![i] || t('Kolom {number}', { number: i + 1 })) : Array.from({ length: width }, (_, i) => t('Kolom {number}', { number: i + 1 }))
  const body = hasHeader ? cells.slice(1) : cells
  const records = useMemo(() => body.map((row) => Object.fromEntries(fields.map((field) => {
    const index = mapping[field.id]
    return [field.id, index === null || index === undefined ? '' : (row[index] ?? '')]
  }))), [body, fields, mapping])
  const included = records.map((record, row) => ({ record, row })).filter(({ row }) => !excluded.has(row))
  const missing = fields.filter((field) => field.required && (mapping[field.id] === null || mapping[field.id] === undefined))
  const blocking = issues.filter((issue) => !excluded.has(issue.row))

  function reset() {
    setStep('paste'); setText(''); setMapping({}); setExcluded(new Set()); setIssues([]); setError(null); setResult('')
  }

  function close(next: boolean) {
    if (busy) return
    onOpenChange(next)
    if (!next) setTimeout(reset, 300)
  }

  function toMap() {
    if (!body.length) return setError(t('Tidak ada baris data. Tempel judul kolom dan datanya.'))
    if (body.length > maxRows) return setError(t('Maksimal {maxRows} baris sekali impor; yang ditempel {length}. Bagi jadi beberapa kali.', { maxRows, length: body.length }))
    setError(null)
    setMapping(guessMapping(fields, headers))
    setStep('map')
  }

  async function check(nextExcluded = excluded) {
    setBusy(true); setError(null)
    try {
      const rows = records.map((record, row) => ({ record, row })).filter(({ row }) => !nextExcluded.has(row))
      const found = await preview(rows.map(({ record }) => record))
      // The server numbers rows in what it was sent; map them back to the pasted rows.
      setIssues(found.map((issue) => ({ ...issue, row: rows[issue.row]?.row ?? issue.row })))
      setStep('preview')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Gagal memeriksa data.'))
    } finally { setBusy(false) }
  }

  async function save() {
    setBusy(true); setError(null)
    try {
      setResult(await commit(included.map(({ record }) => record)))
      setStep('done')
      onDone?.()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('Gagal menyimpan.'))
    } finally { setBusy(false) }
  }

  async function copyExample() {
    if (!example) return
    try {
      await navigator.clipboard.writeText(toTsv(example))
      toast.success(t('Contoh disalin. Tempel di Excel atau Google Sheets, isi, lalu salin kembali ke sini.'))
    } catch { toast.error(t('Gagal menyalin contoh.')) }
  }

  const issueAt = (row: number, field?: string) => issues.find((issue) => issue.row === row && issue.field === field)
  const rowIssue = (row: number) => issues.filter((issue) => issue.row === row && (!issue.field || !fields.some((f) => f.id === issue.field)))

  return <Sheet open={open} onOpenChange={close}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-4xl">
      <SheetHeader className="border-b">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription>{description ?? t('Salin sel dari Excel atau Google Sheets, lalu tempel di sini.')}</SheetDescription>
        <ol className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs">
          {(['paste', 'map', 'preview', 'done'] as const).map((id, index) => <li key={id} className={cn('text-muted-foreground', step === id && 'font-medium text-foreground')}>
            {index + 1}. {{ paste: t('Tempel'), map: t('Cocokkan kolom'), preview: t('Periksa'), done: t('Selesai') }[id]}
          </li>)}
        </ol>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}

        {step === 'paste' && <>
          <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={12} autoFocus spellCheck={false}
            placeholder={`${t('Tempel di sini (Ctrl/⌘+V).')}\n\n${t('Baris pertama berisi judul kolom, misalnya:')}\n` + fields.map((field) => field.label).join('\t')}
            className="font-mono text-xs whitespace-pre" />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={hasHeader} onCheckedChange={(value) => setHasHeader(value === true)} />{t('Baris pertama adalah judul kolom')}</label>
            <span className="text-muted-foreground">{cells.length ? t('{length} baris, {width} kolom', { length: body.length, width }) : t('Belum ada data')}</span>
          </div>
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p className="font-medium">{t('Kolom yang dibaca')}</p>
            <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-muted-foreground sm:grid-cols-2">
              {fields.map((field) => <li key={field.id}>{field.label}{field.required && <span className="text-destructive"> *</span>}{field.hint && <span className="text-xs"> — {field.hint}</span>}</li>)}
            </ul>
            {example && <Button type="button" variant="link" size="sm" className="mt-1 h-auto px-0" onClick={copyExample}><Copy />{t('Salin contoh untuk diisi di spreadsheet')}</Button>}
          </div>
        </>}

        {step === 'map' && <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('Pilih kolom tempelan untuk setiap isian. Yang bertanda * wajib.')}</p>
          <div className="divide-y rounded-lg border">
            {fields.map((field) => <div key={field.id} className="grid items-center gap-2 p-3 sm:grid-cols-[1fr_16rem]">
              <div>
                <div className="text-sm font-medium">{field.label}{field.required && <span className="text-destructive"> *</span>}</div>
                {field.hint && <div className="text-xs text-muted-foreground">{field.hint}</div>}
              </div>
              <Select value={mapping[field.id] === null || mapping[field.id] === undefined ? NONE : String(mapping[field.id])}
                onValueChange={(value) => setMapping({ ...mapping, [field.id]: value === NONE ? null : Number(value) })}>
                <SelectTrigger className="w-full" aria-label={field.label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('— Tidak diisi —')}</SelectItem>
                  {headers.map((header, index) => <SelectItem key={index} value={String(index)}>{header}{body[0]?.[index] ? <span className="text-muted-foreground"> · {body[0][index]}</span> : null}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>)}
          </div>
        </div>}

        {step === 'preview' && <div className="space-y-3">
          {blocking.length
            ? <Alert variant="destructive"><AlertCircle /><AlertDescription>{t('{count} baris bermasalah. Perbaiki di spreadsheet lalu tempel ulang, atau lewati baris itu.', { count: new Set(blocking.map((issue) => issue.row)).size })}</AlertDescription></Alert>
            : <Alert><CheckCircle2 /><AlertDescription>{t('{count} baris siap disimpan.', { count: included.length })}</AlertDescription></Alert>}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr><th className="w-10 p-2 text-left">{t('Ikut')}</th><th className="w-10 p-2 text-right">#</th>{fields.map((field) => <th key={field.id} className="p-2 text-left font-medium whitespace-nowrap">{field.label}</th>)}</tr>
              </thead>
              <tbody>
                {records.map((record, row) => {
                  const skip = excluded.has(row)
                  const general = rowIssue(row)
                  return <tr key={row} className={cn('border-t align-top', skip && 'opacity-40')}>
                    <td className="p-2"><Checkbox checked={!skip} aria-label={t('Ikutkan baris {row}', { row: row + 1 })} onCheckedChange={(value) => {
                      const next = new Set(excluded)
                      if (value === true) next.delete(row); else next.add(row)
                      setExcluded(next)
                    }} /></td>
                    <td className="p-2 text-right text-muted-foreground tabular-nums">{row + 1}</td>
                    {fields.map((field, index) => {
                      const issue = issueAt(row, field.id)
                      return <td key={field.id} className={cn('p-2 whitespace-pre-wrap', issue && !skip && 'bg-destructive/10')}>
                        {record[field.id] || <span className="text-muted-foreground">—</span>}
                        {issue && !skip && <div className="mt-0.5 text-xs text-destructive">{issue.message}</div>}
                        {index === 0 && general.length > 0 && !skip && general.map((item, i) => <div key={i} className="mt-0.5 text-xs text-destructive">{item.message}</div>)}
                      </td>
                    })}
                  </tr>
                })}
              </tbody>
            </table>
          </div>
        </div>}

        {step === 'done' && <div className="flex flex-col items-center gap-3 py-12 text-center">
          <CheckCircle2 className="size-10 text-success" />
          <p className="font-medium">{result}</p>
        </div>}
      </div>

      <SheetFooter className="flex-row items-center justify-between border-t">
        <div>
          {(step === 'map' || step === 'preview') && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setError(null); setStep(step === 'preview' ? 'map' : 'paste') }}>{t('Kembali')}</Button>}
        </div>
        <div className="flex gap-2">
          {step !== 'done' && <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>{t('Batal')}</Button>}
          {step === 'paste' && <Button type="button" disabled={!cells.length} onClick={toMap}><ClipboardPaste />{t('Lanjut')}</Button>}
          {step === 'map' && <Button type="button" disabled={busy || missing.length > 0} title={missing.length ? t('Belum dipilih: {fields}', { fields: missing.map((f) => f.label).join(', ') }) : undefined} onClick={() => check()}>
            {busy && <Loader2 className="animate-spin" />}{t('Periksa')}
          </Button>}
          {step === 'preview' && <>
            {blocking.length > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => {
              const next = new Set([...excluded, ...blocking.map((issue) => issue.row)])
              setExcluded(next)
              void check(next)
            }}>{t('Lewati baris bermasalah')}</Button>}
            <Button type="button" disabled={busy || blocking.length > 0 || !included.length} onClick={save}>{busy && <Loader2 className="animate-spin" />}{t('Simpan {count} baris', { count: included.length })}</Button>
          </>}
          {step === 'done' && <>
            <Button type="button" variant="outline" onClick={reset}>{t('Impor lagi')}</Button>
            <Button type="button" onClick={() => close(false)}>{t('Tutup')}</Button>
          </>}
        </div>
      </SheetFooter>
    </SheetContent>
  </Sheet>
}
