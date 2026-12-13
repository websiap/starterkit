/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link as RouterLink } from 'react-router-dom'
import { Copy } from 'lucide-react'
import type { ListPage } from '@/features/list/contract'
import type { Link } from '@/features/pintaslink/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { QrSheet } from './QrSheet'
import { ReadyDialog } from './ReadyDialog'
import { API, copy, useBase, withoutScheme } from './shared'
import { StatsView } from './StatsView'
import { TopLinks } from './TopLinks'

export default function Home() {
  const [destination, setDestination] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState<Link | null>(null)
  const [showing, setShowing] = useState<Link | null>(null)
  const { data: recent } = useQuery<ListPage<Link>>({ queryKey: [`${API}/links?size=5`] })
  const base = useBase()

  async function shorten(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { setReady(await request<Link>(`${API}/links`, 'POST', { destination })); setDestination('') }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal membuat link.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Beranda" />
    <Card><CardContent>
      <form onSubmit={shorten} className="space-y-3">
        <label htmlFor="quick-destination" className="block font-medium">Pendekkan link</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input id="quick-destination" required inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="Tempel alamat yang panjang di sini" value={destination} onChange={(event) => setDestination(event.target.value)} />
          <Button type="submit" disabled={busy}>{busy ? 'Membuat…' : 'Pendekkan'}</Button>
        </div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <p className="text-sm text-muted-foreground">Ingin kode, judul, atau tag sendiri? <RouterLink to="/app/links?baru=1" className="text-primary underline-offset-4 hover:underline">Pakai form lengkap</RouterLink>.</p>
      </form>
    </CardContent></Card>
    <section className="space-y-4" aria-label="Kunjungan 30 hari terakhir">
      <div className="flex items-center justify-between"><h2 className="font-semibold">30 hari terakhir</h2><Button variant="ghost" size="sm" asChild><RouterLink to="/app/analytics">Lihat analytics</RouterLink></Button></div>
      <StatsView compact endpoint={`${API}/stats`}>{(stats) => stats.top.length > 0 && <TopLinks top={stats.top.slice(0, 5)} />}</StatsView>
    </section>
    <Card>
      <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Link terbaru</CardTitle><Button variant="ghost" size="sm" asChild><RouterLink to="/app/links">Semua link</RouterLink></Button></CardHeader>
      <CardContent>
        {recent?.items.length === 0 && <p className="text-sm text-muted-foreground">Belum ada link. Tempel alamat pertama Anda di atas.</p>}
        <ul className="divide-y">{recent?.items.map((link) => <li key={link.id} className="flex items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1"><RouterLink to={`/app/links/${link.id}`} className="block truncate font-medium hover:text-primary">{link.title}</RouterLink><p className="truncate text-sm text-primary">{withoutScheme(base)}/{link.code}</p></div>
          <Button variant="ghost" size="icon" aria-label={`Salin link ${link.code}`} onClick={() => void copy(`${base}/${link.code}`)}><Copy /></Button>
        </li>)}</ul>
      </CardContent>
    </Card>
    {showing && <QrSheet key={showing.id} link={showing} onClose={() => setShowing(null)} />}
    <ReadyDialog link={ready} onClose={() => setReady(null)} onQr={() => { setShowing(ready); setReady(null) }} />
  </div>
}
