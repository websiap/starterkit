/** @jsxImportSource react */
import { useState, type ChangeEvent } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Upload } from 'lucide-react'
import { IMPORT_FREE_DAY, IMPORT_GAP_MS, IMPORT_LISTS_MAX, type ImportedLists, type ImportProblem, type ImportResult } from '@/features/keepit/contract'
import { batchesOf, readImportFile, type ImportFile } from '@/features/keepit/import-file'
import { LOCALE } from '@/locale'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'

const PROBLEMS: Record<ImportProblem, string> = { address: 'alamatnya bukan http atau https', content: 'isinya terlalu panjang atau rusak' }
const number = (value: number) => value.toLocaleString(LOCALE)
function readingTime(links: number) {
  const minutes = Math.ceil(links * IMPORT_GAP_MS / 60_000)
  return `sekitar ${minutes <= 90 ? `${minutes} menit` : minutes <= 36 * 60 ? `${Math.ceil(minutes / 60)} jam` : `${number(Math.ceil(minutes / 1440))} hari`}`
}

type Outcome = { added: number; existing: number; refused: { title: string; problem: ImportProblem }[]; skipped: string[] }

/** `/app/import`: the file is read here, in the browser, and sent in pieces. */
export default function Import() {
  const [file, setFile] = useState<ImportFile | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState<number | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const busy = sent !== null
  useUnsaved(false, busy)

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const chosen = input.files?.[0]
    setFile(null); setError(''); setOutcome(null)
    if (!chosen) return
    setName(chosen.name)
    try {
      const read = readImportFile(await chosen.text())
      if (!read.bookmarks.length) throw new Error('Tidak ada tautan atau catatan di berkas ini.')
      if (read.lists.length > IMPORT_LISTS_MAX) throw new Error(`Berkas ini berisi ${number(read.lists.length)} daftar. Batasnya ${number(IMPORT_LISTS_MAX)}.`)
      setFile(read)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Berkas tidak bisa dibaca.') }
    // Else choosing the same file again would not count as a change.
    input.value = ''
  }

  async function start({ lists, bookmarks }: ImportFile) {
    setSent(0); setError('')
    const result: Outcome = { added: 0, existing: 0, refused: [], skipped: [] }
    const refuse = (index: number, problem: ImportProblem) => {
      const { title, url, text } = bookmarks[index]!
      result.refused.push({ title: (title || url || text || '').slice(0, 200), problem })
    }
    try {
      const made: ImportedLists = lists.length ? await request<ImportedLists>('/api/keepit/import/lists', 'POST', { lists }) : { ids: {}, skipped: [] }
      result.skipped = made.skipped
      const { batches, tooLarge } = batchesOf(bookmarks.map(({ lists: refs, ...bookmark }) => ({ ...bookmark, listIds: refs.flatMap(ref => made.ids[ref] ?? []) })))
      tooLarge.forEach(index => refuse(index, 'content'))
      let done = 0
      for (const batch of batches) {
        const answer = await request<ImportResult>('/api/keepit/import/bookmarks', 'POST', { bookmarks: batch.map(item => item.body) })
        result.added += answer.added
        result.existing += answer.existing
        answer.refused.forEach(({ index, problem }) => refuse(batch[index]!.index, problem))
        done += batch.length
        setSent(done)
      }
      setOutcome(result)
      setFile(null)
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : 'Impor terhenti.'} ${number(result.added)} bookmark sudah masuk. Mulai lagi dengan berkas yang sama: yang sudah ada tidak digandakan.`)
    } finally { setSent(null) }
  }

  const links = file?.bookmarks.filter(bookmark => bookmark.type === 'link').length ?? 0
  return <div className="max-w-3xl space-y-6">
    <PageHeader back={{ to: '/app/bookmarks', label: 'Bookmark' }} title="Impor bookmark" description="Dari ekspor bookmark browser (HTML) atau ekspor Karakeep (JSON)." />
    <Card><CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="import-file">Berkas</Label>
        <Input id="import-file" type="file" accept=".html,.htm,.json,text/html,application/json" disabled={busy} onChange={choose} aria-describedby="import-help" />
        <p id="import-help" className="text-sm text-muted-foreground">Folder menjadi daftar. Tag, catatan, dan tanggal ikut. Ekspor Karakeep tidak berisi gambar, PDF, dan highlight, jadi ketiganya tidak ikut.</p>
      </div>
      {file && <div className="space-y-3 border-t pt-4 text-sm">
        <p><span className="break-all">{name}</span>: <strong>{number(file.bookmarks.length)}</strong> bookmark dan <strong>{number(file.lists.length)}</strong> daftar ditemukan.{file.files > 0 && ` ${number(file.files)} gambar atau PDF dilewati.`}</p>
        {links > 0 && <p className="text-muted-foreground">Bookmark langsung bisa dipakai. Gambar dan isi {number(links)} tautan dibaca bertahap di latar belakang, {readingTime(links)}.</p>}
        {file.bookmarks.length > IMPORT_FREE_DAY && <p>Berkas ini besar. Pada paket gratis Cloudflare, jatah tulis harian bisa habis di tengah impor, dan server baru bisa menyimpan lagi keesokan harinya. Kalau itu terjadi, ulangi dengan berkas yang sama.</p>}
        {sent === null ? <Button onClick={() => void start(file)}><Upload />Mulai impor</Button> : <div className="space-y-2">
          <progress className="h-2 w-full accent-primary" max={file.bookmarks.length} value={sent} aria-label="Kemajuan impor" />
          <p role="status">{number(sent)} dari {number(file.bookmarks.length)}. Jangan tutup halaman ini.</p>
        </div>}
      </div>}
    </CardContent></Card>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {outcome && <Card role="status"><CardContent className="space-y-3 text-sm">
      <p className="flex items-center gap-2 text-base font-medium"><CircleCheck className="size-5 text-primary" />Impor selesai</p>
      <p>{number(outcome.added)} ditambahkan, {number(outcome.existing)} sudah ada, {number(outcome.refused.length)} ditolak.</p>
      {outcome.skipped.length > 0 && <p>Daftar yang tidak bisa dibuat: {outcome.skipped.join(', ')}.</p>}
      {outcome.refused.length > 0 && <details><summary className="cursor-pointer font-medium">Yang ditolak</summary>
        <ul className="mt-2 max-h-80 list-disc space-y-1 overflow-y-auto pl-5">{outcome.refused.map(({ title, problem }, index) => <li key={index} className="break-all">{title}: {PROBLEMS[problem]}</li>)}</ul>
      </details>}
      <Button asChild><Link to="/app/bookmarks">Lihat bookmark</Link></Button>
    </CardContent></Card>}
  </div>
}
