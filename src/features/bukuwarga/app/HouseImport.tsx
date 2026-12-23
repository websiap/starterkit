/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { ClipboardPaste, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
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
  for (const issue of sheet?.issues ?? []) problems.set(`${issue.row}:${issue.field ?? 'number'}`, issue.message)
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
          {sheet && sheet.issues.length > 0 && <ErrorBox message={`${new Set(sheet.issues.map(issue => issue.row)).size} baris perlu diperbaiki di Excel. Belum ada yang disimpan.`} />}
          <table className="w-full text-sm">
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
