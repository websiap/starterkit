/** @jsxImportSource react */
import { Fragment, useRef, useState } from 'react'
import { ClipboardPaste, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { guessMapping, type ImportField, type ImportIssue, type ImportRecord } from '@/ui/paste/mapping'
import { PasteImport } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { ErrorBox } from './bits'

const FIELDS: ImportField[] = [
  { id: 'number', label: 'Nomor rumah', required: true, aliases: ['nomor', 'no', 'no rumah', 'rumah', 'blok'] },
  { id: 'rt', label: 'RT' },
  { id: 'headName', label: 'Kepala rumah', required: true, aliases: ['nama', 'kepala keluarga', 'kk', 'pemilik'] },
  { id: 'phone', label: 'WhatsApp', aliases: ['no wa', 'nomor wa', 'wa', 'hp', 'no hp', 'nomor hp', 'telepon'] },
  { id: 'status', label: 'Status', hint: 'dihuni atau kosong. Kosongkan untuk dihuni.' },
  { id: 'billedFrom', label: 'Mulai ditagih', aliases: ['ditagih sejak'], hint: 'Bulan seperti 2026-07. Kosongkan untuk bulan ini.' },
  { id: 'openingArrears', label: 'Tunggakan awal', aliases: ['tunggakan', 'sisa tunggakan'], hint: 'Utang sebelum memakai aplikasi. Hanya admin yang bisa mengisinya.' },
]
const EXAMPLE = [['Nomor rumah', 'RT', 'Kepala rumah', 'WhatsApp', 'Status', 'Mulai ditagih', 'Tunggakan awal'], ['A-01', '07', 'Hendra Wijaya', '0812 3456 7890', 'dihuni', '', '150000'], ['A-02', '07', 'Rumah kosong', '', 'kosong', '', '']]

const preview = async (records: ImportRecord[]) => (await request<{ issues: ImportIssue[] }>('/api/bukuwarga/houses/import', 'POST', { records })).issues
const commit = async (records: ImportRecord[]) => `${(await request<{ created: number }>('/api/bukuwarga/houses/import', 'POST', { records, commit: true })).created} rumah ditambahkan.`

/** The two ways a list of houses comes in: pasted cells, or an .xlsx file read here in the browser. */
export function HouseImport() {
  const [pasting, setPasting] = useState(false)
  const [sheet, setSheet] = useState<{ name: string; records: ImportRecord[]; issues: ImportIssue[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  async function pick(file: File) {
    setBusy(true)
    try {
      const rows = await (await import('./xlsx-read')).readFirstSheet(file)
      const mapping = guessMapping(FIELDS, rows[0] ?? [])
      const missing = FIELDS.filter(field => field.required && mapping[field.id] === null)
      if (missing.length) throw new Error(`Baris pertama harus berisi judul kolom. Tidak ditemukan: ${missing.map(field => field.label).join(', ')}.`)
      const records = rows.slice(1).map(row => Object.fromEntries(FIELDS.map(field => [field.id, mapping[field.id] === null ? '' : row[mapping[field.id]!] ?? ''])))
      if (!records.length) throw new Error('Tidak ada baris data di sheet pertama.')
      setSheet({ name: file.name, records, issues: await preview(records) })
    } catch (error) { toast.error((error as Error).message) }
    finally { setBusy(false) }
  }

  async function save() {
    if (!sheet) return
    setBusy(true)
    try { toast.success(await commit(sheet.records)); setSheet(null) } catch (error) { toast.error((error as Error).message) }
    finally { setBusy(false) }
  }

  const problems = new Map<string, string>()
  const issuesByRow = new Map<number, ImportIssue[]>()
  for (const issue of sheet?.issues ?? []) {
    problems.set(`${issue.row}:${issue.field ?? 'number'}`, issue.message)
    const list = issuesByRow.get(issue.row) ?? []
    list.push(issue)
    issuesByRow.set(issue.row, list)
  }
  const errorRowCount = issuesByRow.size
  const mobileRows = sheet
    ? sheet.records.map((record, row) => ({ record, row, issues: issuesByRow.get(row) ?? [] }))
      .sort((a, b) => Number(b.issues.length > 0) - Number(a.issues.length > 0) || a.row - b.row)
    : []
  const extraFields = FIELDS.filter(field => field.id !== 'number' && field.id !== 'rt' && field.id !== 'headName')
  return <>
    <Button variant="outline" onClick={() => setPasting(true)}><ClipboardPaste />Tempel daftar</Button>
    <Button variant="outline" disabled={busy} onClick={() => picker.current?.click()}><FileSpreadsheet />Impor Excel</Button>
    <input ref={picker} type="file" className="hidden" aria-label="Berkas Excel" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void pick(file) }} />
    <PasteImport open={pasting} onOpenChange={setPasting} title="Tempel daftar rumah" description="Salin dari Excel atau Google Sheets, lalu tempel di sini." fields={FIELDS} example={EXAMPLE} preview={preview} commit={commit} />
    <Sheet open={sheet !== null} onOpenChange={open => { if (!open && !busy) setSheet(null) }}>
      <SheetContent className="w-full gap-0 sm:max-w-3xl">
        <SheetHeader className="border-b pr-14"><SheetTitle>Impor {sheet?.name}</SheetTitle>
          <SheetDescription>{sheet?.records.length} baris dari sheet pertama. Berkas dibaca di perangkat ini dan tidak diunggah.</SheetDescription></SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
          {errorRowCount > 0 && <ErrorBox message={`${errorRowCount} baris perlu diperbaiki di Excel. Belum ada yang disimpan.`} />}
          {sheet && <ul className="space-y-2.5 sm:hidden" aria-label="Pratinjau impor">
            {mobileRows.map(({ record, row, issues }) => {
              const extras = extraFields.filter(field => record[field.id])
              const hasIssues = issues.length > 0
              return <li key={row} className={cn('rounded-lg border p-3 text-sm', hasIssues && 'border-destructive/50 bg-destructive/5')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="break-words font-medium">{record.number || '–'}{record.rt ? ` · RT ${record.rt}` : ''}</div>
                    <div className="text-xs text-muted-foreground">Baris {row + 2}</div>
                  </div>
                  {hasIssues
                    ? <Badge variant="destructive">{issues.length > 1 ? `${issues.length} masalah` : 'Bermasalah'}</Badge>
                    : <Badge variant="outline">Siap</Badge>}
                </div>
                <div className="mt-1.5 break-words">{record.headName || '–'}</div>
                {hasIssues && <ul className="mt-2 space-y-1 border-t border-destructive/20 pt-2 text-xs text-destructive">
                  {issues.map((issue, index) => {
                    const label = FIELDS.find(field => field.id === (issue.field ?? 'number'))?.label
                    return <li key={index} className="break-words">{label ? <span className="font-medium">{label}: </span> : null}{issue.message}</li>
                  })}
                </ul>}
                {extras.length > 0 && <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t pt-2 text-xs">
                  {extras.map(field => <Fragment key={field.id}>
                    <dt className="text-muted-foreground">{field.label}</dt>
                    <dd className={cn('min-w-0 break-words', problems.has(`${row}:${field.id}`) && 'font-medium text-destructive')}>{record[field.id]}</dd>
                  </Fragment>)}
                </dl>}
              </li>
            })}
          </ul>}
          <table className="hidden w-full text-sm sm:table">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="p-2 font-normal">Baris</th>{FIELDS.map(field => <th key={field.id} className="p-2 font-normal">{field.label}</th>)}</tr></thead>
            <tbody>{sheet?.records.map((record, row) => <tr key={row} className="border-b align-top">
              <td className="p-2 text-muted-foreground">{row + 2}</td>
              {FIELDS.map(field => { const problem = problems.get(`${row}:${field.id}`); return <td key={field.id} className={cn('p-2', problem && 'bg-destructive/10')}>{record[field.id] || '–'}{problem && <div className="text-xs text-destructive">{problem}</div>}</td> })}
            </tr>)}</tbody>
          </table>
        </div>
        <SheetFooter className="border-t"><Button disabled={busy || !sheet || sheet.issues.length > 0} onClick={() => void save()}>Simpan {sheet?.records.length} rumah</Button></SheetFooter>
      </SheetContent>
    </Sheet>
  </>
}
