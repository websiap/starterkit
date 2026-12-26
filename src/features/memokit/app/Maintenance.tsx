/** @jsxImportSource react */
import { useState, type ChangeEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, RefreshCw, Sparkles, Upload } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, send, type Workspace } from '@/ui/shared'
import { useOutletContext, Link } from 'react-router-dom'
import { LOCALE } from '@/locale'

type Status = {
  enabled: boolean; index: 'on' | 'off' | 'emptying' | 'empty'; pending: number; indexed: number
  lastRun: { kind: string; status: string; summary_json: string; finished_at: string } | null
  orphans: { id: number; content: string }[]
  near_duplicates: { first_id: number; second_id: number; similarity: number }[]
}
type ImportResult = { imported: number; skipped: number; redacted: boolean }
const ENDPOINT = '/api/memokit'

export default function Maintenance() {
  const { data, error } = useQuery<Status>({
    queryKey: [`${ENDPOINT}/status`],
    // Emptying goes on in the background; show its end without a reload.
    refetchInterval: query => query.state.data?.index === 'emptying' ? 15_000 : false,
  })
  const { user } = useOutletContext<Workspace>()
  const [jsonl, setJsonl] = useState('')
  const [failure, setFailure] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function trigger(action: 'sync' | 'dream') {
    setBusy(true); setFailure(''); setMessage('')
    try {
      const result = await request<{vectors?: {error?:string}}>(`${ENDPOINT}/${action}`, 'POST', {})
      setMessage(action === 'sync' ? 'Sinkronisasi vektor selesai.' : 'Siklus perawatan selesai.')
      if (result.vectors?.error) setFailure(result.vectors.error)
    }
    catch (e) { setFailure(e instanceof Error ? e.message : 'Operasi gagal.') }
    finally { setBusy(false) }
  }
  async function exportData() {
    setFailure('')
    try {
      const response = await send(`${ENDPOINT}/export`)
      if (!response.ok) { const body = await response.json().catch(() => ({})) as { error?: string }; throw new Error(body.error ?? 'Ekspor gagal.') }
      const blob = await response.blob(); const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'memokit.jsonl'; anchor.click(); URL.revokeObjectURL(url)
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Ekspor gagal.') }
  }
  async function importData() {
    setBusy(true); setFailure(''); setMessage('')
    try { const result = await request<ImportResult>(`${ENDPOINT}/import`, 'POST', { jsonl }); setMessage(`${result.imported} item diimpor; ${result.skipped} duplikat dilewati.${result.redacted ? ' Rahasia disamarkan.' : ''}`); setJsonl('') }
    catch (e) { setFailure(e instanceof Error ? e.message : 'Impor gagal.') }
    finally { setBusy(false) }
  }
  function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 512 * 1024) { setFailure('Berkas impor maksimal 512 KiB.'); event.target.value = ''; return }
    void file.text().then(setJsonl).catch(() => setFailure('Berkas tidak dapat dibaca.'))
  }
  return <div className="max-w-4xl space-y-6">
    <PageHeader title="Perawatan" description="Periksa indeks semantik, jalankan perawatan, dan pindahkan data JSONL." />
    {(error || failure) && <Alert variant="destructive" role="alert"><AlertDescription>{failure || error?.message}</AlertDescription></Alert>}{message && <Alert role="status"><AlertDescription>{message}</AlertDescription></Alert>}
    <Card><CardContent className="space-y-4">
      <h2 className="font-semibold">Indeks semantik</h2>
      {data ? <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-md bg-muted p-3"><dt className="text-xs text-muted-foreground">Layanan</dt><dd className="font-medium">{data.enabled ? 'Aktif' : 'Tidak aktif'}</dd></div>
        <div className="rounded-md bg-muted p-3"><dt className="text-xs text-muted-foreground">Sudah diindeks</dt><dd className="font-medium">{data.indexed}</dd></div>
        <div className="rounded-md bg-muted p-3"><dt className="text-xs text-muted-foreground">Menunggu</dt><dd className="font-medium">{data.pending}</dd></div>
      </dl> : !error && <p role="status">Memuat status…</p>}
      {data && !data.enabled && <p className="text-sm text-muted-foreground">{
        data.index === 'emptying' ? 'Pencarian semantik dimatikan. Isi indeks sedang dihapus sedikit demi sedikit. Anda tidak perlu menunggu di halaman ini. Catatan dan dokumen Anda tetap ada.'
          : data.index === 'empty' ? 'Pencarian semantik dimatikan dan indeksnya sudah kosong. Pencarian kata kunci tetap tersedia. Jika dinyalakan lagi di Pengaturan, indeks diisi ulang secara otomatis.'
            : 'Pencarian semantik belum aktif. Pencarian kata kunci tetap tersedia.'}</p>}
      {data?.lastRun && <p className="text-sm text-muted-foreground">Terakhir: {data.lastRun.kind === 'dream_cycle' ? 'Siklus perawatan' : 'Sinkronisasi vektor'} — {data.lastRun.status === 'ok' ? 'berhasil' : 'gagal'} ({new Date(data.lastRun.finished_at).toLocaleString(LOCALE)})</p>}
      {user.role === 'admin' && <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || !data?.enabled} onClick={() => trigger('sync')}><RefreshCw />Sinkronkan vektor</Button>
        <Button type="button" disabled={busy} onClick={() => trigger('dream')}><Sparkles />Jalankan siklus perawatan</Button>
      </div>}
    </CardContent></Card>
    {!!data?.near_duplicates.length && <Card><CardContent><h2 className="font-semibold">Kandidat duplikat</h2>
      {data.near_duplicates.map(pair => <p key={`${pair.first_id}:${pair.second_id}`} className="mt-2 text-sm">
        <Link className="underline" to={`/app?view=${pair.first_id}`}>Memori #{pair.first_id}</Link> dan <Link className="underline" to={`/app?view=${pair.second_id}`}>#{pair.second_id}</Link> · {Math.round(pair.similarity * 100)}% serupa
      </p>)}
    </CardContent></Card>}
    <Card><CardContent><h2 className="font-semibold">Memori yatim</h2><p className="mb-3 mt-1 text-sm text-muted-foreground">Kandidat untuk ditinjau; tidak ada data yang dihapus otomatis.</p>{data?.orphans.length ? <ul className="space-y-3">{data.orphans.map((memory) => <li key={memory.id} className="rounded-md border p-3"><a className="text-sm font-medium text-primary underline" href={`/app?view=${memory.id}`}>Memori #{memory.id}</a><p className="mt-1 break-words text-sm">{memory.content}</p></li>)}</ul> : data && <p className="text-sm text-muted-foreground">Tidak ada kandidat yatim.</p>}</CardContent></Card>
    <Card><CardContent className="space-y-4"><div><h2 className="font-semibold">Ekspor dan impor JSONL</h2><p className="mt-1 text-sm text-muted-foreground">Ekspor berisi ruang, memori, dokumen, relasi, dan Daftar Tolak. Impor maksimal 512 KiB; buat ekspor cadangan sebelum menggabungkan data.</p></div><Button type="button" variant="outline" onClick={exportData}><Download />Unduh ekspor JSONL</Button><div className="space-y-2"><label htmlFor="import-file" className="text-sm font-medium">Pilih berkas .jsonl</label><input id="import-file" type="file" accept=".jsonl,application/x-ndjson,text/plain" className="block w-full max-w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2" onChange={loadFile} /></div><div className="space-y-2"><label htmlFor="jsonl" className="text-sm font-medium">Atau tempel JSONL</label><Textarea id="jsonl" className="min-h-40 max-w-full resize-y font-mono text-xs" value={jsonl} onChange={(event) => setJsonl(event.target.value)} placeholder={'{"type":"space",…}'} /></div><Button type="button" disabled={busy || !jsonl.trim()} onClick={importData}><Upload />{busy ? 'Mengimpor…' : 'Impor JSONL'}</Button></CardContent></Card>
  </div>
}
