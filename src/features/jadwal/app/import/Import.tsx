/** @jsxImportSource react */
// Import from an .xlsx file or pasted cells (SPEC 5 and 7). The file is read here and never sent; the server says for
// each row whether it is new, changed, or wrong before anything is saved.
import { useRef, useState } from 'react'
import { AlertCircle, FileSpreadsheet, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { guessMapping } from '@/ui/paste/mapping'
import { parsePaste } from '@/ui/paste/parse'
import { cn } from '@/ui/utils'
import { LIMITS, type ImportKind, type ImportedRow } from '../../contract'
import { Check, Field, SELECT } from '../bits'
import { post, useSchool } from '../school'

type Column = { id: string; label: string; required?: boolean; aliases?: string[] }
const NAME: Column = { id: 'name', label: 'Nama', required: true, aliases: ['Nama Lengkap', 'Nama Guru', 'Nama Kelas', 'Nama Mapel', 'Nama Ruang', 'Guru', 'Kelas', 'Mapel', 'Mata Pelajaran', 'Ruang', 'Rombel'] }, CODE: Column = { id: 'code', label: 'Kode' }
/** The columns in the order the server reads them, and two rows to copy. */
const KINDS: Record<ImportKind, { word: string; hint: string; columns: Column[]; example: string[][] }> = {
  teachers: { word: 'guru', hint: 'Beberapa mapel dipisah koma.', columns: [NAME, CODE, { id: 'subjects', label: 'Mapel', aliases: ['Mata Pelajaran', 'Mengajar', 'Bidang Studi'] }, { id: 'load', label: 'Beban', aliases: ['Jam', 'Beban Jam', 'JTM'] }], example: [['Agus Salim', 'AGS', 'Matematika, IPA', '24'], ['Rina Wati', '', 'B. Inggris', '']] },
  classes: { word: 'kelas', hint: 'Pola jam, ruang, dan guru kelas harus sudah ada.', columns: [NAME, CODE, { id: 'level', label: 'Tingkat' }, { id: 'bell', label: 'Pola jam', aliases: ['Jam'] }, { id: 'room', label: 'Ruang tetap', aliases: ['Ruang', 'Ruangan'] }, { id: 'teacher', label: 'Guru kelas', aliases: ['Wali Kelas'] }], example: [['VII-A', '', 'VII', '', '', ''], ['VII-B', '', 'VII', '', '', '']] },
  subjects: { word: 'mapel', hint: 'Kolom Yang mengajar berisi guru mapel, guru kelas, atau tanpa guru.', columns: [NAME, CODE, { id: 'teaching', label: 'Yang mengajar', aliases: ['Pengajar'] }], example: [['Matematika', 'MTK', ''], ['Upacara', '', 'tanpa guru']] },
  rooms: { word: 'ruang', hint: 'Muat adalah berapa kelas bisa memakainya sekaligus.', columns: [NAME, CODE, { id: 'capacity', label: 'Muat', aliases: ['Kapasitas'] }], example: [['Lab IPA', '', '1'], ['Lapangan', '', '2']] },
  lessons: { word: 'pelajaran', hint: 'Tanda + berarti bersama: beberapa kelas, guru, atau ruang sekaligus. Ruang yang dipisah koma dipilih salah satu.', columns: [{ id: 'class', label: 'Kelas', required: true, aliases: ['Rombel', 'Nama Kelas'] }, { id: 'subject', label: 'Mapel', required: true, aliases: ['Mata Pelajaran', 'Nama Mapel'] }, { id: 'teacher', label: 'Guru', aliases: ['Nama Guru', 'Pengajar'] }, { id: 'blocks', label: 'Pembagian jam', required: true, aliases: ['Blok', 'Pembagian', 'Jam'] }, { id: 'room', label: 'Ruang', aliases: ['Ruangan'] }], example: [['VII-A', 'Matematika', 'Agus Salim', '2+2+1', ''], ['VII-A + VII-B', 'PJOK', '', '2', 'Lapangan']] },
}
const STATES = { new: 'Baru', changed: 'Berubah', same: 'Sudah ada', wrong: 'Salah' }
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Gagal. Coba lagi.')
type Checked = { cells: string[]; result: ImportedRow }[]

export function Import({ kind, open, onClose }: { kind: ImportKind; open: boolean; onClose: () => void }) {
  const { state, change } = useSchool(), { word, hint, columns, example } = KINDS[kind], picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(''), [cells, setCells] = useState<string[][] | null>(null), [mapping, setMapping] = useState<(number | null)[]>([]), [header, setHeader] = useState(true)
  const [checked, setChecked] = useState<Checked | null>(null), [skip, setSkip] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const reset = () => { setText(''); setCells(null); setChecked(null); setSkip(false); setError('') }, close = () => { if (!busy) { onClose(); reset() } }
  const incomplete = columns.filter((column, i) => column.required && mapping[i] == null)

  async function check(all: string[][], map: (number | null)[], first: boolean) {
    setCells(all); setMapping(map); setHeader(first); setChecked(null); setSkip(false); setError('')
    if (columns.some((column, i) => column.required && map[i] === null)) return
    const rows = (first ? all.slice(1) : all).map(row => map.map(at => (at === null ? '' : (row[at] ?? '').trim().slice(0, 200)))).filter(row => row.some(Boolean))
    if (!rows.length) return setError('Tidak ada baris data yang terbaca.')
    if (rows.length > LIMITS.importRows) return setError(`Paling banyak ${LIMITS.importRows.toLocaleString('id-ID')} baris sekali impor. Data ini berisi ${rows.length.toLocaleString('id-ID')}.`)
    setBusy('Memeriksa…')
    try { const { result } = await post('importRows', state.term, { kind, rows, commit: false }); setChecked(rows.map((cells, i) => ({ cells, result: result.rows[i]! }))) } catch (reason) { setError(messageOf(reason)) } finally { setBusy('') }
  }
  function take(all: string[][]) {
    if (!all.length) return setError('Tidak ada baris data yang terbaca.')
    const guess = guessMapping(columns, all[0]!), map = columns.map(({ id }) => guess[id] ?? null), known = map.some(at => at !== null)
    void check(all, known ? map : columns.map((_, i) => (i < all[0]!.length ? i : null)), known)
  }
  async function read(file: File) {
    setBusy('Membaca berkas…'); setError('')
    try { const { readFirstSheet } = await import('./xlsx-read'), rows = await readFirstSheet(file); setBusy(''); take(rows) } catch (reason) { setError(messageOf(reason)); setBusy('') }
  }
  const count = (which: ImportedRow['state']) => checked?.filter(({ result }) => result.state === which).length ?? 0, wrong = count('wrong'), ready = count('new') + count('changed')
  async function save() {
    setBusy('Menyimpan…'); setError('')
    try { await change('importRows', { kind, rows: checked!.filter(({ result }) => result.state !== 'wrong').map(({ cells }) => cells), commit: true }); toast.success(`${ready} ${word} disimpan.`); onClose(); reset() } catch (reason) { setError(messageOf(reason)) } finally { setBusy('') }
  }
  const width = Math.max(0, ...(cells ?? []).slice(0, 50).map(row => row.length)), sorted = checked && [...checked].sort((a, b) => Number(b.result.state === 'wrong') - Number(a.result.state === 'wrong'))
  const tsv = [columns.map(({ label }) => label), ...example].map(row => row.join('\t')).join('\n')
  return <Sheet open={open} onOpenChange={next => { if (!next) close() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-3xl">
    <SheetHeader className="border-b pr-14"><SheetTitle>Impor {word}</SheetTitle><SheetDescription>Kolom: {columns.map(({ label }) => label).join(', ')}. {hint}</SheetDescription></SheetHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}
      {!cells ? <>
        <div className="space-y-2 rounded-xl border border-dashed p-6 text-center"><Button disabled={!!busy} onClick={() => picker.current?.click()}><FileSpreadsheet />Pilih berkas Excel</Button><p className="text-xs text-muted-foreground">Berkas .xlsx, lembar pertama. Berkasnya dibaca di perangkat ini dan tidak diunggah.</p>
          <input ref={picker} type="file" accept=".xlsx" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file) }} /></div>
        <Field label="Atau tempel dari Excel atau Google Sheets" hint="Yang belum ada ditambahkan. Yang nama atau kodenya sama diperbarui, dan kotak yang kosong tidak mengubah apa-apa.">{id => <Textarea id={id} rows={8} spellCheck={false} className="font-mono text-xs whitespace-pre" placeholder={tsv} value={text} onChange={event => setText(event.target.value)} />}</Field>
      </> : <>
        <div className="grid gap-3 sm:grid-cols-3">{columns.map((column, i) => <Field key={column.id} label={column.label}>{id => <select id={id} disabled={!!busy} className={`${SELECT} w-full`} value={mapping[i] ?? ''} onChange={event => void check(cells, mapping.map((at, j) => (i === j ? (event.target.value === '' ? null : Number(event.target.value)) : at)), header)}><option value="">{column.required ? 'Pilih kolom…' : 'Tidak diisi'}</option>{Array.from({ length: width }, (_, at) => <option key={at} value={at}>{(header && cells[0]![at]) || `Kolom ${at + 1}`}</option>)}</select>}</Field>)}</div>
        <Check label="Baris pertama adalah judul kolom" disabled={!!busy} checked={header} onChange={event => void check(cells, mapping, event.target.checked)} />
        {incomplete.length > 0 && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">Pilih kolom untuk {incomplete.map(({ label }) => label).join(' dan ')}.</p>}
        {checked && <><p className="text-sm" role="status">{[count('new') && `${count('new')} baru`, count('changed') && `${count('changed')} berubah`, count('same') && `${count('same')} sudah ada`, wrong && `${wrong} salah`].filter(Boolean).join(', ')}.</p>
          {wrong > 0 && <Check label={`Lewati ${wrong} baris yang salah`} hint="Atau perbaiki datanya, lalu impor lagi." checked={skip} onChange={event => setSkip(event.target.checked)} />}
          <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{columns.map(({ id, label }) => <th key={id} className="p-2 font-medium">{label}</th>)}<th className="p-2 font-medium">Status</th></tr></thead>
            <tbody className="divide-y">{sorted!.slice(0, 200).map(({ cells, result }, i) => <tr key={i} className="align-top">{cells.map((cell, at) => { const bad = result.state === 'wrong' && result.column === at; return <td key={at} className={cn('p-2 break-words', bad && 'bg-destructive/10')}>{cell || <span className="text-muted-foreground">–</span>}{bad && <span className="block text-xs text-destructive">{result.message}</span>}</td> })}
              <td className="p-2"><Badge variant={result.state === 'wrong' ? 'destructive' : result.state === 'same' ? 'outline' : 'secondary'}>{STATES[result.state]}</Badge></td></tr>)}</tbody></table></div>
          {checked.length > 200 && <p className="text-xs text-muted-foreground">Ditampilkan 200 dari {checked.length} baris. Yang salah ditampilkan lebih dulu.</p>}</>}</>}
    </div>
    <SheetFooter className="flex-row items-center justify-between border-t"><div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">{busy ? <><Loader2 className="size-4 animate-spin" />{busy}</> : cells ? <Button variant="ghost" onClick={reset}>Ganti data</Button> : <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(tsv).then(() => toast.success('Contoh disalin. Tempel di Excel, lalu isi.'))}>Salin contoh</Button>}</div>
      <div className="flex gap-2"><Button variant="outline" disabled={!!busy} onClick={close}>Batal</Button>{cells ? <Button disabled={!!busy || !ready || (wrong > 0 && !skip)} onClick={() => void save()}>{ready ? `Simpan ${ready} ${word}` : 'Simpan'}</Button> : <Button disabled={!!busy || !text.trim()} onClick={() => take(parsePaste(text))}>Periksa</Button>}</div></SheetFooter>
  </SheetContent></Sheet>
}
