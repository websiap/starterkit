/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Download, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { Skeleton } from '@/ui/components/skeleton'
import { RequestError, queryClient, request, type Workspace } from '@/ui/shared'
import { getPublicSettings } from '@/ui/site'
import { ARCHIVE_LIMIT_TEXT, HERITG_APP_BYTES, IMPORT_LIMITS, IMPORT_ROWS_WARN, MAX_ARCHIVE_BYTES, TransferError, importRows, importTooLarge, type ExportData, type ImportDone, type ImportStaged } from '../contract'
import type { FamilyRelationship, Person, RelationshipLanguage } from '../shared/types'
import { photoDataUrls, uploadPhoto } from './api'
import { Field } from './edit/common'
import { attachPhotos, exportArchive, exportGedcomText, importProblem, photoExportTooLarge, readImportFile, type ImportedTree, type TreeSnapshot } from './transfer/adapters'
import { DEFAULT_EXPORT_PRIVACY_SELECTION, type ExportPrivacySelection } from './transfer/exportPrivacy'
import { buildChartSvg, chartSvgToPng } from './tree/chartExport'
import { PHOTO_MAX_BYTES } from '../photo-file'
import { downloadBlob, downloadText, processImage, safeFilename } from './tree/images'
import { prepareTree } from './tree/treePreparation'

const EXPORT_URL = '/api/silsilah/export'
const CHUNK_BYTES = 300_000
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const PRIVACY: { key: keyof ExportPrivacySelection; label: string }[] = [
  { key: 'birthDates', label: 'Tanggal lahir' },
  { key: 'relationshipDates', label: 'Tanggal menikah dan bercerai' },
  { key: 'photos', label: 'Foto' },
  { key: 'ages', label: 'Usia (bila tanggal lahir disembunyikan)' },
  { key: 'notesAndAddress', label: 'Catatan dan alamat (GEDCOM)' },
]

/** Splits records into chunks of at most `IMPORT_LIMITS.chunk` records and about `CHUNK_BYTES` of JSON. */
function chunked<T>(records: T[]): T[][] {
  const chunks: T[][] = []
  let current: T[] = []
  let bytes = 0
  for (const record of records) {
    const size = JSON.stringify(record).length
    if (current.length && (current.length >= IMPORT_LIMITS.chunk || bytes + size > CHUNK_BYTES)) { chunks.push(current); current = []; bytes = 0 }
    current.push(record)
    bytes += size
  }
  if (current.length) chunks.push(current)
  return chunks
}

/** A photo as the server accepts it: JPEG, PNG, or WebP of at most 64 KB; anything else is cropped and shrunk to a JPEG first. */
async function uploadable(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob()
  if (PHOTO_TYPES.includes(blob.type) && blob.size <= PHOTO_MAX_BYTES) return dataUrl
  return processImage(new File([blob], 'foto', { type: blob.type }))
}

function ExportCard({ data }: { data: ExportData }) {
  const [privacy, setPrivacy] = useState<ExportPrivacySelection>(DEFAULT_EXPORT_PRIVACY_SELECTION)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<string>()
  const [bigFile, setBigFile] = useState(false)
  const tooLarge = photoExportTooLarge(data.people)
  const terminology = ((getPublicSettings()['silsilah.terminology'] as string | undefined) ?? 'id') as RelationshipLanguage

  const snapshot = async (withPhotos: boolean): Promise<TreeSnapshot> => {
    const urls = withPhotos ? await photoDataUrls(data.people.flatMap((person) => (person.photoKey ? [person.photoKey] : []))) : new Map<string, string>()
    return { title: data.title, people: withPhotos ? attachPhotos(data.people, urls) : data.people, relationships: data.relationships }
  }

  async function run(label: string, work: () => Promise<void>) {
    setBusy(label)
    try {
      await work()
      toast.success('Berkas diunduh.')
    } catch (error) {
      // Only messages written for the person are shown; the parsers' own are English, for developers.
      console.error(error)
      toast.error(error instanceof TransferError ? error.message : 'Ekspor gagal. Coba lagi.')
    } finally {
      setBusy(undefined)
    }
  }

  const chart = async () => {
    const full = await snapshot(privacy.photos)
    const scene = prepareTree({
      requestKey: 'export', people: full.people, relationships: full.relationships, layoutSelectionId: undefined,
      generationLimits: { ancestors: null, descendants: null }, language: 'id', relationshipLanguage: terminology, controlsVisible: false,
    })
    return buildChartSvg(scene.geometryLayout, data.title, undefined, 'id', scene.connectionPlan, privacy)
  }

  const heritg = async (withPhotos: boolean) => {
    const bytes = await exportArchive(await snapshot(withPhotos), password)
    setBigFile(bytes.byteLength > HERITG_APP_BYTES)
    downloadBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), safeFilename(data.title, 'heritg'))
  }

  const png = async () => {
    const scene = await chart()
    try {
      downloadBlob(await chartSvgToPng(scene), safeFilename(data.title, 'png'))
    } catch (error) {
      if (error instanceof TransferError) throw error
      throw new TransferError('Gambar PNG tidak bisa dibuat di perangkat ini. Coba SVG.', { cause: error })
    }
  }

  const empty = data.people.length === 0
  return <Card>
    <CardHeader>
      <CardTitle>Ekspor</CardTitle>
      <CardDescription>Berkas .heritg adalah cadangan lengkap (orang, hubungan, dan foto). Pilihan privasi berlaku untuk GEDCOM, PNG, dan SVG.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-6">
      <div className="grid gap-2 sm:grid-cols-2">
        {PRIVACY.map(({ key, label }) => <label className="flex items-center gap-2 text-sm" key={key}>
          <Checkbox checked={privacy[key] === true} onCheckedChange={(checked) => setPrivacy({ ...privacy, [key]: checked === true })} />{label}
        </label>)}
      </div>
      <div className="space-y-2">
        <Field hint="Kosongkan bila tidak perlu. Tanpa kata sandi, siapa pun yang memegang berkasnya bisa membukanya." htmlFor="ie-password" label="Kata sandi berkas .heritg (opsional)">
          <Input autoComplete="new-password" id="ie-password" onChange={(event) => setPassword(event.target.value)} type="password" value={password} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {tooLarge
            ? <Button disabled={Boolean(busy)} onClick={() => void run('heritg', () => heritg(false))}><Download />{busy === 'heritg' ? 'Menyiapkan…' : '.heritg tanpa foto'}</Button>
            : <Button disabled={empty || Boolean(busy)} onClick={() => void run('heritg', () => heritg(true))}><Download />{busy === 'heritg' ? 'Menyiapkan…' : '.heritg'}</Button>}
          <Button disabled={empty || Boolean(busy)} onClick={() => void run('gedcom', async () => downloadText(exportGedcomText(await snapshot(false), privacy), safeFilename(data.title, 'ged'), 'text/plain;charset=utf-8'))} variant="outline"><Download />GEDCOM 7</Button>
          <Button disabled={empty || Boolean(busy)} onClick={() => void run('png', png)} variant="outline"><Download />PNG</Button>
          <Button disabled={empty || Boolean(busy)} onClick={() => void run('svg', async () => downloadBlob(new Blob([(await chart()).svg], { type: 'image/svg+xml;charset=utf-8' }), safeFilename(data.title, 'svg')))} variant="outline"><Download />SVG</Button>
        </div>
        {tooLarge ? <p className="text-sm text-destructive" role="alert">{tooLarge}</p> : null}
        {bigFile ? <p className="text-sm text-muted-foreground">Berkas ini lebih besar dari 32 MB, jadi mungkin tidak bisa dibuka di aplikasi HERITG asli. Di sini tetap bisa diimpor.</p> : null}
      </div>
    </CardContent>
  </Card>
}

type Progress = { label: string; done: number; total: number }

function ImportCard({ data }: { data: ExportData }) {
  const navigate = useNavigate()
  const file = useRef<HTMLInputElement>(null)
  const [bytes, setBytes] = useState<Uint8Array>()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [parsed, setParsed] = useState<ImportedTree>()
  const [confirmTitle, setConfirmTitle] = useState('')
  const [progress, setProgress] = useState<Progress>()
  const [problem, setProblem] = useState<string>()
  const filled = data.people.length > 0

  async function parse(source: Uint8Array, secret: string) {
    setProblem(undefined)
    setParsed(undefined)
    try {
      const tree = await readImportFile(source, secret)
      setNeedsPassword(false)
      const tooLarge = importTooLarge(tree.people.length, tree.relationships.length)
      if (!tree.people.length) setProblem('Berkas ini tidak berisi orang.')
      else if (tooLarge) setProblem(tooLarge)
      else setParsed(tree)
    } catch (error) {
      const failed = importProblem(error, Boolean(secret))
      if (failed.password) setNeedsPassword(true)
      setProblem(failed.message)
    }
  }

  async function choose(selected: File | undefined) {
    if (!selected) return
    // Checked before the file is read into memory.
    if (selected.size > MAX_ARCHIVE_BYTES) {
      setName(selected.name)
      setParsed(undefined)
      setNeedsPassword(false)
      setProblem(`Berkas ini lebih besar dari ${ARCHIVE_LIMIT_TEXT}, jadi tidak bisa diimpor. Ekspor lagi tanpa foto, lalu impor berkas itu.`)
      return
    }
    let source: Uint8Array
    try {
      source = new Uint8Array(await selected.arrayBuffer())
    } catch {
      setProblem('Berkas ini tidak bisa dibaca di perangkat ini. Coba di komputer.')
      return
    }
    setBytes(source)
    setName(selected.name)
    setPassword('')
    setConfirmTitle('')
    await parse(source, '')
  }

  async function run() {
    if (!parsed) return
    const importId = crypto.randomUUID()
    const mode = filled ? 'replace' : 'fill'
    const people = parsed.people.map(({ photoUrl: _photo, ...person }) => person)
    const peopleChunks = chunked(people)
    const relationshipChunks = chunked<FamilyRelationship>(parsed.relationships)
    const requests: { people?: Person[]; relationships?: FamilyRelationship[] }[] = [...peopleChunks.map((chunk) => ({ people: chunk })), ...relationshipChunks.map((chunk) => ({ relationships: chunk }))]
    try {
      for (const [index, part] of requests.entries()) {
        setProgress({ label: 'Mengirim data…', done: index, total: requests.length })
        const last = index === requests.length - 1
        await request<ImportStaged | ImportDone>('/api/silsilah/import', 'POST', { importId, mode, ...part, total: { people: people.length, relationships: parsed.relationships.length }, ...(last ? { last: true, confirmTitle } : {}) })
      }
    } catch (error) {
      setProgress(undefined)
      setProblem(error instanceof RequestError ? error.message : 'Impor gagal. Silsilah tidak berubah.')
      return
    }
    // The records are in. Photos follow one by one: a photo that fails does not undo the import.
    const withPhotos = parsed.people.filter((person) => person.photoUrl)
    let failed = 0
    for (const [index, person] of withPhotos.entries()) {
      setProgress({ label: 'Mengunggah foto…', done: index, total: withPhotos.length })
      try { await uploadPhoto(person.id, await uploadable(person.photoUrl!)) } catch { failed += 1 }
    }
    setProgress(undefined)
    void queryClient.invalidateQueries()
    toast.success(`${parsed.people.length} orang diimpor.${failed ? ` ${failed} foto tidak bisa diunggah.` : ''}`)
    navigate('/app')
  }

  const mustType = filled && confirmTitle.trim() !== data.title.trim()
  const heavy = parsed && importRows(
    { people: parsed.people.length, relationships: parsed.relationships.length, photos: parsed.people.filter((person) => person.photoUrl).length },
    filled ? data.people.length + data.relationships.length : 0,
  ) > IMPORT_ROWS_WARN
  return <Card>
    <CardHeader>
      <CardTitle>Impor</CardTitle>
      <CardDescription>Paling banyak <strong>{IMPORT_LIMITS.people.toLocaleString('id-ID')} orang</strong> dan {IMPORT_LIMITS.relationships.toLocaleString('id-ID')} hubungan sekali impor. Pilih berkas .heritg, cadangan JSON HERITG, atau GEDCOM; isinya diperiksa dulu di perangkat ini dan baru dikirim setelah Anda menekan Impor.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={Boolean(progress)} onClick={() => file.current?.click()} variant="outline"><Upload />Pilih berkas</Button>
        <span className="text-sm text-muted-foreground">{name || 'Belum ada berkas.'}</span>
        <input accept=".heritg,.zip,.json,.ged,.gedcom,.txt" className="hidden" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = '' }} ref={file} type="file" />
      </div>
      {needsPassword && bytes ? <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void parse(bytes, password) }}>
        <Field htmlFor="ie-open" label="Kata sandi berkas"><Input autoComplete="off" id="ie-open" onChange={(event) => setPassword(event.target.value)} type="password" value={password} /></Field>
        <Button type="submit" variant="outline">Buka</Button>
      </form> : null}
      {problem ? <p className="text-sm text-destructive" role="alert">{problem}</p> : null}
      {parsed ? <div className="space-y-4 rounded-lg border p-4">
        <p className="text-sm"><strong>{parsed.title || 'Tanpa judul'}</strong>: {parsed.people.length.toLocaleString('id-ID')} orang, {parsed.relationships.length.toLocaleString('id-ID')} hubungan, {parsed.people.filter((person) => person.photoUrl).length.toLocaleString('id-ID')} foto.</p>
        {parsed.skippedTrees > 0 ? <p className="text-sm text-muted-foreground">Berkas ini berisi {parsed.skippedTrees + 1} pohon. Hanya yang terbesar diimpor.</p> : null}
        {filled ? <div className="space-y-2">
          <p className="text-sm text-destructive">Silsilah ini sudah berisi {data.people.length.toLocaleString('id-ID')} orang. Mengimpor <strong>mengganti seluruh isinya</strong>. Akun dan hak menyunting tetap; akun yang tertaut ke orang yang hilang dilepas. Cadangan dulu dengan ekspor .heritg.</p>
          <Field htmlFor="ie-confirm" label={`Ketik judul silsilah untuk melanjutkan: ${data.title}`}><Input autoComplete="off" id="ie-confirm" onChange={(event) => setConfirmTitle(event.target.value)} value={confirmTitle} /></Field>
        </div> : <p className="text-sm text-muted-foreground">Silsilah ini masih kosong; isinya akan diisi dari berkas.</p>}
        {progress ? <div aria-live="polite" className="space-y-1"><p className="text-sm">{progress.label} {progress.done}/{progress.total}</p><div className="h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }} /></div></div> : null}
        {heavy ? <p className="text-sm font-medium text-destructive">Impor sebesar ini bisa menghabiskan jatah harian paket gratis, sehingga sampai pukul 07.00 WIB tidak ada yang bisa masuk atau menyimpan apa pun.</p> : null}
        <Button disabled={Boolean(progress) || mustType} onClick={() => void run()}>{filled ? 'Ganti silsilah' : 'Impor'}</Button>
      </div> : null}
    </CardContent>
  </Card>
}

/** Export for everyone; import for admins. */
export default function ImportExportPage() {
  const { user } = useOutletContext<Workspace>()
  const data = useQuery({ queryKey: [EXPORT_URL], queryFn: () => request<ExportData>(EXPORT_URL) })
  if (data.isLoading || !data.data) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-64 w-full" /></div>
  return <div className="space-y-6">
    <PageHeader title="Impor & ekspor" description="Simpan salinan silsilah, atau pindahkan dari aplikasi lain." />
    <ExportCard data={data.data} />
    {user.role === 'admin' ? <ImportCard data={data.data} /> : <p className="text-sm text-muted-foreground">Mengimpor hanya bisa dilakukan admin.</p>}
  </div>
}
