/** @jsxImportSource react */
// Import from an .xlsx file or pasted cells (SPEC 5). The file is read here and never sent; the server says for each row
// whether it is new, changed, or wrong before anything is saved.
import { useRef, useState } from 'react'
import { AlertCircle, FileSpreadsheet, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Textarea } from '@/ui/components/textarea'
import { guessMapping } from '@/ui/paste/mapping'
import { parsePaste } from '@/ui/paste/parse'
import { request } from '@/ui/shared'
import { LIMITS, type ImportedRow } from '../../contract'
import { NATIVE_SELECT } from '../bank/Fields'
import { useWords } from '../words'

type Field = 'number' | 'name' | 'group'
type Row = Record<Field, string>
type Mapping = Record<Field, number | null>
type Checked = { rows: (Row & ImportedRow)[]; groups: string[] }
const STATES = { new: 'Baru', changed: 'Berubah', same: 'Sudah ada', wrong: 'Salah' }
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Gagal. Coba lagi.'

/** Sends the rows in parts, so one request stays small. */
async function sendAll(rows: Row[], commit: boolean, step: (done: number) => void) {
  const results: ImportedRow[] = [], groups = new Map<string, string>()
  for (let i = 0; i < rows.length; i += LIMITS.importRows) {
    const part = await request<{ rows: ImportedRow[]; groups: string[] }>('/api/ujian/participants/import', 'POST', { rows: rows.slice(i, i + LIMITS.importRows).map(({ number, name, group }) => ({ number, name, group })), commit })
    results.push(...part.rows)
    for (const group of part.groups) if (!groups.has(group.toLowerCase())) groups.set(group.toLowerCase(), group)
    step(Math.min(rows.length, i + LIMITS.importRows))
  }
  return { results, groups: [...groups.values()] }
}

export function Import({ open, onClose }: { open: boolean; onClose: () => void }) {
  const words = useWords(), who = words.participant.toLowerCase(), team = words.group.toLowerCase(), picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(''), [cells, setCells] = useState<string[][] | null>(null), [mapping, setMapping] = useState<Mapping>({ number: 0, name: 1, group: 2 }), [header, setHeader] = useState(true)
  const [checked, setChecked] = useState<Checked | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState('')
  const fields: { id: Field; label: string; aliases: string[] }[] = [{ id: 'number', label: 'Nomor', aliases: ['NIS', 'NISN', 'No Peserta', 'Nomor Peserta', 'No Ujian', 'Nomor Induk', 'NIP', 'NIK', 'ID'] }, { id: 'name', label: 'Nama', aliases: ['Nama Lengkap', 'Nama Siswa', 'Nama Peserta'] }, { id: 'group', label: words.group, aliases: ['Kelas', 'Kelompok', 'Grup', 'Rombel', 'Rombongan Belajar'] }]
  const reset = () => { setText(''); setCells(null); setChecked(null); setError('') }
  const close = () => { if (!busy) { onClose(); reset() } }

  async function check(all: string[][], map: Mapping, skip: boolean) {
    setCells(all); setMapping(map); setHeader(skip); setChecked(null); setError('')
    if (map.number === null || map.name === null) return
    const rows = (skip ? all.slice(1) : all).map(cell => ({ number: cell[map.number!] ?? '', name: cell[map.name!] ?? '', group: map.group === null ? '' : cell[map.group] ?? '' })).filter(row => row.number || row.name)
    if (!rows.length) return setError('Tidak ada baris data yang terbaca.')
    if (rows.length > LIMITS.importTotal) return setError(`Paling banyak ${LIMITS.importTotal.toLocaleString('id-ID')} baris sekali impor. Berkas ini berisi ${rows.length.toLocaleString('id-ID')}.`)
    setBusy('Memeriksa…')
    try {
      const { results, groups } = await sendAll(rows, false, () => {}), seen = new Set<string>()
      // The server sees one part at a time; a number doubled across parts is found here.
      setChecked({ groups, rows: rows.map((row, i) => { const key = row.number.trim().toLowerCase(), twice = seen.has(key); seen.add(key); return { ...row, ...(twice && results[i]!.state !== 'wrong' ? { state: 'wrong' as const, field: 'number' as const, message: 'Nomor ini muncul dua kali di berkas.' } : results[i]!) } }) })
    } catch (reason) { setError(messageOf(reason)) } finally { setBusy('') }
  }
  function take(all: string[][]) {
    if (!all.length) return setError('Tidak ada baris data yang terbaca.')
    const guess = guessMapping(fields, all[0]!) as Mapping, known = guess.number !== null || guess.name !== null
    void check(all, known ? guess : { number: 0, name: 1, group: all[0]!.length > 2 ? 2 : null }, known)
  }
  async function read(file: File) {
    setBusy('Membaca berkas…'); setError('')
    try { const { readFirstSheet } = await import('./xlsx-read'); take(await readFirstSheet(file)) } catch (reason) { setError(messageOf(reason)); setBusy('') }
  }
  async function save() {
    const rows = checked!.rows.filter(row => row.state === 'new' || row.state === 'changed')
    let saved = 0
    setBusy('Menyimpan…'); setError('')
    try {
      await sendAll(rows, true, done => { saved = done; setBusy(`Menyimpan ${done} dari ${rows.length}…`) })
      toast.success(`${rows.length} ${who} disimpan.`); onClose(); reset()
    } catch (reason) { setError(`${messageOf(reason)}${saved ? ` ${saved} baris pertama sudah tersimpan. Mengulang impor ini aman.` : ''}`) } finally { setBusy('') }
  }
  const count = (state: ImportedRow['state']) => checked?.rows.filter(row => row.state === state).length ?? 0, ready = count('new') + count('changed'), width = Math.max(0, ...(cells ?? []).slice(0, 50).map(row => row.length))
  const sorted = checked && [...checked.rows.map((row, i) => ({ row, i }))].sort((a, b) => Number(b.row.state === 'wrong') - Number(a.row.state === 'wrong') || a.i - b.i)
  return <Sheet open={open} onOpenChange={next => { if (!next) close() }}><SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
    <SheetHeader className="border-b pr-14"><SheetTitle>Impor {who}</SheetTitle><SheetDescription>Tiga kolom: nomor, nama, dan {team}. Tidak ada yang disimpan sebelum kamu memeriksanya.</SheetDescription></SheetHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
      {error && <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"><AlertCircle className="mt-0.5 size-4 shrink-0" />{error}</p>}
      {!cells ? <>
        <div className="space-y-2 rounded-xl border border-dashed p-6 text-center"><Button disabled={!!busy} onClick={() => picker.current?.click()}><FileSpreadsheet />Pilih berkas Excel</Button><p className="text-xs text-muted-foreground">Berkas .xlsx, lembar pertama. Berkasnya dibaca di perangkat ini dan tidak diunggah.</p>
          <input ref={picker} type="file" accept=".xlsx" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file) }} /></div>
        <div className="space-y-2"><Label htmlFor="import-text">Atau tempel dari Excel atau Google Sheets</Label><Textarea id="import-text" rows={8} spellCheck={false} className="font-mono text-xs whitespace-pre" placeholder={`Nomor\tNama\t${words.group}\n1001\tAni Lestari\tXI IPA 1`} value={text} onChange={event => setText(event.target.value)} /></div>
      </> : <>
        <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-3">{fields.map(field => <div key={field.id} className="space-y-1.5"><Label htmlFor={`map-${field.id}`}>{field.label}</Label><select id={`map-${field.id}`} disabled={!!busy} className={`${NATIVE_SELECT} w-full`} value={mapping[field.id] ?? ''} onChange={event => void check(cells, { ...mapping, [field.id]: event.target.value === '' ? null : Number(event.target.value) }, header)}><option value="">{field.id === 'group' ? 'Tidak diisi' : 'Pilih kolom…'}</option>{Array.from({ length: width }, (_, i) => <option key={i} value={i}>{header && cells[0]![i] || `Kolom ${i + 1}`}</option>)}</select></div>)}</div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" disabled={!!busy} checked={header} onChange={event => void check(cells, mapping, event.target.checked)} />Baris pertama adalah judul kolom</label></div>
        {(mapping.number === null || mapping.name === null) && <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm">Pilih kolom untuk nomor dan nama.</p>}
        {checked && <><p className="text-sm">{[count('new') && `${count('new')} baru`, count('changed') && `${count('changed')} berubah`, count('same') && `${count('same')} sudah ada`, count('wrong') && `${count('wrong')} salah dan dilewati`].filter(Boolean).join(', ')}.{checked.groups.length > 0 && ` ${words.group} baru: ${checked.groups.join(', ')}.`}</p>
          <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{fields.map(field => <th key={field.id} className="p-2 font-medium">{field.label}</th>)}<th className="p-2 font-medium">Status</th></tr></thead>
            <tbody className="divide-y">{sorted!.slice(0, 200).map(({ row, i }) => <tr key={i} className="align-top">{fields.map(field => <td key={field.id} className={`p-2 break-words ${row.field === field.id ? 'bg-destructive/10' : ''}`}>{row[field.id] || <span className="text-muted-foreground">Kosong</span>}{row.field === field.id && <span className="block text-xs text-destructive">{row.message}</span>}</td>)}<td className="p-2"><Badge variant={row.state === 'wrong' ? 'destructive' : row.state === 'same' ? 'outline' : 'secondary'}>{STATES[row.state]}</Badge></td></tr>)}</tbody></table></div>
          {checked.rows.length > 200 && <p className="text-xs text-muted-foreground">Ditampilkan 200 dari {checked.rows.length} baris. Yang salah ditampilkan lebih dulu.</p>}</>}</>}
    </div>
    <SheetFooter className="flex-row items-center justify-between border-t"><div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">{busy ? <><Loader2 className="size-4 animate-spin" />{busy}</> : cells && <Button variant="ghost" onClick={reset}>Ganti data</Button>}</div>
      <div className="flex gap-2"><Button variant="outline" disabled={!!busy} onClick={close}>Batal</Button>{cells ? <Button disabled={!!busy || !ready} onClick={() => void save()}>{ready ? `Simpan ${ready} ${who}` : 'Simpan'}</Button> : <Button disabled={!!busy || !text.trim()} onClick={() => take(parsePaste(text))}>Periksa</Button>}</div></SheetFooter>
  </SheetContent></Sheet>
}
