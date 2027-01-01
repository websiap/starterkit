/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Plus, Store } from 'lucide-react'
import { MERCHANT_LIMITS, type Merchant } from '@/features/gb/merchants/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { readiness } from './readiness'
import { setupReady, type GobizSetup } from '@/features/gb/gobiz/contract'
import { errorText } from './format'

function NewMerchant({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { const merchant = await request<Merchant>('/api/admin/merchants', 'POST', { name }); await navigate(`/admin/merchants/${merchant.id}`) }
    catch (error) { setError(errorText(error, 'Gagal membuat merchant.')); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="grid gap-4">
        <DialogHeader><DialogTitle>Merchant baru</DialogTitle><DialogDescription>Satu merchant untuk satu website atau toko. API key, callback, dan outlet diatur sesudahnya.</DialogDescription></DialogHeader>
        <div className="grid gap-2"><Label htmlFor="merchant-name">Nama</Label><Input id="merchant-name" autoFocus required maxLength={MERCHANT_LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} placeholder="Misal: Toko Barokah" disabled={busy} /></div>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Membuat…' : 'Buat merchant'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export default function MerchantList() {
  const { data, error } = useQuery<Merchant[]>({ queryKey: ['/api/admin/merchants'] })
  const { data: setup } = useQuery<GobizSetup>({ queryKey: ['/api/admin/gobiz'] })
  const [creating, setCreating] = useState(false)

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Merchant</h1><p className="text-sm text-muted-foreground">Tiap merchant (satu website atau toko) punya API key dan callback sendiri, dan semuanya memakai satu koneksi GoBiz. Uang pembeli selalu masuk langsung ke outlet Anda.</p></div>
      <Button onClick={() => setCreating(true)}><Plus />Merchant baru</Button>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <p role="status" className="text-sm text-muted-foreground">Memuat merchant…</p>}
    {data?.length === 0 && <Card><CardContent className="flex flex-col items-center gap-3 py-12 text-center">
      <Store className="size-8 text-muted-foreground" />
      <p className="font-medium">Belum ada merchant.</p>
      <p className="max-w-md text-sm text-muted-foreground">Buat satu untuk website Anda, lalu buat API key dan callback-nya.</p>
      <Button onClick={() => setCreating(true)}><Plus />Merchant baru</Button>
    </CardContent></Card>}
    {!!data?.length && <div className="grid gap-3">
      {data.map((merchant) => {
        const steps = readiness(merchant, setupReady(setup))
        const done = steps.filter((step) => step.done).length
        return <Link key={merchant.id} to={`/admin/merchants/${merchant.id}`} className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 break-words font-medium sm:truncate">{merchant.name}</span>{!merchant.active && <Badge variant="secondary">Nonaktif</Badge>}</div>
              <p className="truncate text-sm text-muted-foreground"><span className="font-mono text-xs">{merchant.id}</span></p>
            </div>
            <Badge className="shrink-0" variant={done === steps.length ? 'default' : 'outline'}>{done === steps.length ? 'Siap terima bayar' : `${done}/${steps.length} langkah`}</Badge>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>
      })}
    </div>}
    {creating && <NewMerchant onClose={() => setCreating(false)} />}
  </div>
}
