/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { CircleAlert, CircleCheck, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { PageHeader } from '@/ui/page'
import { request, RequestError, useUnsaved } from '@/ui/shared'
import type { Editor } from '../contract'
import type { ImportItem } from '../lynk-map'
import type { Imported } from '../products'

const API = '/api/admin/kios/impor'
type State = { state: 'busy' } | { state: 'done'; productId: number; notes: number } | { state: 'failed'; error: string }
const failure = (e: unknown) => {
  const data = e instanceof RequestError ? e.data as { stop?: boolean; retryAfter?: number } : {}
  return { error: e instanceof Error ? e.message : 'Permintaan gagal. Coba lagi.', stop: data.stop === true, retryAfter: data.retryAfter ?? null }
}

/** Import of digital products from lynk.id (SPEC 21): `/admin/halaman/impor?halaman=<id>`. The key lives in this page's memory only. */
export default function Impor() {
  const { data } = useQuery<Editor>({ queryKey: ['/api/admin/kios/halaman'] })
  const [params] = useSearchParams()
  const [key, setKey] = useState('')
  const [target, setTarget] = useState(params.get('halaman') ?? '')
  const [list, setList] = useState<{ items: ImportItem[]; complete: boolean } | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [states, setStates] = useState<Record<string, State>>({})
  const [busy, setBusy] = useState<'list' | 'import' | null>(null)
  const [wait, setWait] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [finished, setFinished] = useState(false)
  // Leaving the page, or "Berhenti", ends the import after the product in progress.
  const stopped = useRef(false)
  useEffect(() => { stopped.current = false; return () => { stopped.current = true } }, [])
  useUnsaved(false, busy === 'import')

  /** One request; at lynk.id's limit it waits as long as the answer says, and goes on. Null: stopped while waiting. */
  async function patient<T>(path: string, body: object): Promise<T | null> {
    for (;;) {
      try { return await request<T>(`${API}/${path}`, 'POST', body) } catch (e) {
        const { retryAfter } = failure(e)
        if (retryAfter === null) throw e
        for (let left = retryAfter; left > 0 && !stopped.current; left--) { setWait(left); await new Promise((r) => setTimeout(r, 1000)) }
        setWait(null)
        if (stopped.current) return null
      }
    }
  }

  async function find() {
    stopped.current = false
    setBusy('list'); setError(''); setFinished(false); setStates({})
    try {
      const found = await patient<{ items: ImportItem[]; complete: boolean }>('daftar', { key })
      if (found) { setList(found); setChosen(new Set(found.items.filter((i) => !i.reason && !i.imported).map((i) => i.id))) }
    } catch (e) { setError(failure(e).error); setList(null) } finally { setBusy(null) }
  }

  async function run() {
    if (!list || !pageId) return
    stopped.current = false
    setBusy('import'); setError('')
    const mark = (id: string, state: State) => setStates((s) => ({ ...s, [id]: state }))
    for (const { id } of list.items.filter((i) => chosen.has(i.id))) {
      if (stopped.current) break
      mark(id, { state: 'busy' })
      try {
        const made = await patient<Imported>('produk', { key, id, pageId })
        if (!made) { setStates(({ [id]: _, ...rest }) => rest); break }
        mark(id, { state: 'done', productId: made.productId, notes: made.notes?.length ?? 0 })
        setChosen((c) => new Set([...c].filter((x) => x !== id)))
      } catch (e) {
        const { error: why, stop } = failure(e)
        mark(id, { state: 'failed', error: why })
        if (stop) { setError(why); break }
      }
    }
    setBusy(null); setFinished(true)
  }

  const pages = data?.pages ?? []
  const pageId = (pages.find((p) => String(p.id) === target) ?? pages.find((p) => p.home))?.id
  const possible = list?.items.filter((i) => !i.reason) ?? [], impossible = list?.items.filter((i) => i.reason) ?? []
  const open = possible.filter((i) => !i.imported && states[i.id]?.state !== 'done')
  const done = Object.values(states).filter((s) => s.state === 'done').length, failed = Object.values(states).filter((s) => s.state === 'failed').length
  const waiting = wait !== null && <p role="status" className="text-sm text-muted-foreground">Terlalu banyak permintaan ke lynk.id. Dilanjutkan dalam {wait} detik.</p>

  return <div className="space-y-6 pb-10">
    <PageHeader title="Impor produk" description="Salin produk digital Anda dari lynk.id. Tidak ada yang berubah di akun lynk.id Anda." />
    <div className="max-w-2xl space-y-4">
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      {finished && <Alert role="status">
        <AlertTitle>{done} produk diimpor{failed ? `, ${failed} gagal` : ''}</AlertTitle>
        <AlertDescription>
          <p>Produk yang diimpor masih tersembunyi dan bertanda "Perlu dilengkapi". Buka satu per satu dari <Link className="text-primary underline underline-offset-4" to={`/admin/halaman?halaman=${pageId}`}>Halaman Saya</Link>.</p>
          <p>Jika sudah selesai mengimpor, cabut API key ini di lynk.id.</p>
        </AlertDescription>
      </Alert>}

      <Card>
        <CardHeader><CardTitle className="text-base">API key lynk.id</CardTitle><CardDescription>Buat di lynk.id: Settings, Integrations, API Keys. Key hanya dipakai selama halaman ini terbuka dan tidak disimpan.</CardDescription></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void find() }}>
            <div className="space-y-2"><Label htmlFor="i-key">API key</Label>
              <Input id="i-key" type="password" autoComplete="off" spellCheck={false} placeholder="lynk_sk_..." value={key} disabled={busy !== null} onChange={(e) => setKey(e.target.value)} /></div>
            <Button type="submit" variant={list ? 'outline' : 'default'} disabled={busy !== null || !key.trim()}>{busy === 'list' && <Loader2 className="animate-spin" />}{list ? 'Muat ulang daftar' : 'Tampilkan produk'}</Button>
            {busy === 'list' && waiting}
          </form>
        </CardContent>
      </Card>

      {list && <Card>
        <CardHeader><CardTitle className="text-base">Pilih produk</CardTitle><CardDescription>Produk yang disembunyikan atau belum diterbitkan di lynk.id tidak muncul di sini.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {!list.complete && <p className="text-sm">Daftar ini belum lengkap: jumlah produk di akun itu terlalu banyak untuk dibaca sekaligus.</p>}
          {possible.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada produk digital yang bisa diimpor.</p> : <>
            {open.length > 1 && <div className="flex items-center gap-2 text-sm"><Checkbox id="i-all" disabled={busy !== null} checked={open.every((i) => chosen.has(i.id))}
              onCheckedChange={(on) => setChosen(new Set(on === true ? open.map((i) => i.id) : []))} /><Label htmlFor="i-all">Pilih semua ({open.length})</Label></div>}
            <ul className="divide-y rounded-lg border" aria-label="Produk di lynk.id">
              {possible.map((i) => {
                const s = states[i.id], was = i.imported && s?.state !== 'done'
                return <li key={i.id} className="flex items-start gap-3 p-3">
                  <Checkbox id={`i-${i.id}`} className="mt-0.5" disabled={busy !== null || was || s?.state === 'done'} checked={chosen.has(i.id)}
                    onCheckedChange={(on) => setChosen((c) => { const next = new Set(c); if (on === true) next.add(i.id); else next.delete(i.id); return next })} />
                  <div className="min-w-0 flex-1 text-sm">
                    <Label htmlFor={`i-${i.id}`} className="block leading-snug font-medium [overflow-wrap:anywhere]">{i.name}</Label>
                    <p className="text-muted-foreground">{i.price}</p>
                    {s?.state === 'failed' && <p className="flex items-center gap-1 text-destructive"><CircleAlert className="size-4 shrink-0" />{s.error}</p>}
                    {s?.state === 'done' && <Link className="text-primary underline underline-offset-4" to={`/admin/halaman/produk/${s.productId}`}>Lengkapi produk</Link>}
                  </div>
                  {s?.state === 'busy' && <Loader2 className="size-4 shrink-0 animate-spin" aria-label="Sedang diimpor" />}
                  {s?.state === 'done' && <CircleCheck className="size-4 shrink-0 text-primary" aria-label="Diimpor" />}
                  {was && <Badge variant="secondary">Sudah diimpor</Badge>}
                </li>
              })}
            </ul>
            {pages.length > 1 && <div className="space-y-2"><Label htmlFor="i-page">Halaman tujuan</Label>
              <select id="i-page" disabled={busy !== null} className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30" value={pageId} onChange={(e) => setTarget(e.target.value)}>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select></div>}
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy !== null || chosen.size === 0} onClick={() => void run()}>{busy === 'import' && <Loader2 className="animate-spin" />}{busy === 'import' ? `Mengimpor, sisa ${chosen.size}` : `Impor ${chosen.size} produk`}</Button>
              {busy === 'import' && <Button variant="outline" onClick={() => { stopped.current = true }}>Berhenti</Button>}
            </div>
            {busy === 'import' && waiting}
          </>}
          {impossible.length > 0 && <details className="text-sm">
            <summary className="cursor-pointer">Tidak bisa diimpor ({impossible.length})</summary>
            <ul className="mt-2 space-y-2">{impossible.map((i) => <li key={i.id}><p className="[overflow-wrap:anywhere]">{i.name}</p><p className="text-muted-foreground">{i.reason}</p></li>)}</ul>
          </details>}
        </CardContent>
      </Card>}

      <Card>
        <CardHeader><CardTitle className="text-base">Yang perlu Anda lengkapi sendiri</CardTitle><CardDescription>lynk.id tidak memberikan data ini. Setiap produk tetap tersembunyi sampai Anda menampilkannya.</CardDescription></CardHeader>
        <CardContent className="text-sm"><ul className="list-disc space-y-1.5 pl-4">
          <li>File atau link setiap produk dan add-on. Tanpa itu, produk tidak bisa ditampilkan.</li>
          <li>Jumlah stok, jika stoknya terbatas.</li>
          <li>Pertanyaan nomor telepon, jika di lynk.id tidak wajib. lynk.id hanya memberi tahu isian yang wajib, jadi di sini nomor telepon tidak ditanyakan.</li>
          <li>Harga, jika di lynk.id sedang ada diskon: yang disalin adalah harga saat diimpor.</li>
          <li>Gambar di dalam deskripsi. Gambarnya masih dimuat dari server lynk.id, jadi unggah di sini sebelum menutup akun itu.</li>
          <li>Pesan setelah membeli, teks tombol, jadwal tampil, dan tata letak.</li>
          <li>Voucher, ulasan, statistik, produk tersembunyi, kelas, event, jenis produk lain, serta blok link, teks, gambar, dan video.</li>
          <li><strong>Pembeli dan pesanan lama tidak ikut.</strong> Mereka tetap membuka pembeliannya di lynk.id, jadi pertahankan akun itu sampai semua pembeli punya filenya.</li>
        </ul></CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Kioslink tidak berafiliasi dengan lynk.id.</p>
    </div>
  </div>
}
