/** @jsxImportSource react */
import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RefreshCw } from 'lucide-react'
import { Toaster } from '@/ui/components/sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import type { KioskState } from '../../contract'
import CustomerDisplay from './CustomerDisplay'
import KitchenDisplay from './KitchenDisplay'
import WaiterDisplay from './WaiterDisplay'
import { Qr } from './Qr'

const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

function PairingScreen({ code, expiresAt, busy, error, onRefresh }: {
  code: string | null
  expiresAt: string | null
  busy: boolean
  error: string
  onRefresh: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const remaining = expiresAt ? Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000)) : 0
  const mins = Math.floor(remaining / 60)
  const secs = String(remaining % 60).padStart(2, '0')
  const pairUrl = code ? `${location.origin}/app/resto/go/screens?code=${code}` : ''

  return <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">
    <Card className="w-full max-w-lg">
      <CardHeader className="text-center">
        <CardTitle className="text-2xl">Pasangkan layar</CardTitle>
        <CardDescription>Pindai kode QR dari HP admin/supervisor, atau masukkan kode 6 angka di menu <strong>Layar</strong>.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center gap-6">
        {error && <p role="alert" className="w-full rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">{error}</p>}
        {code ? <>
          <div className="rounded-xl border bg-white p-3 shadow-xs">
            <Qr value={pairUrl} label={`Kode QR pemasangan ${code}`} className="size-44" />
          </div>
          <div className="text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Kode pemasangan</p>
            <p className="mt-1 font-mono text-5xl font-bold tracking-widest tabular-nums">{formatCode(code)}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              {remaining > 0 ? `Berlaku ${mins}:${secs} · menunggu persetujuan…` : 'Kode kedaluwarsa. Buat kode baru.'}
            </p>
          </div>
        </> : <p className="py-12 text-sm text-muted-foreground">Membuat kode pemasangan…</p>}
        <Button variant="outline" onClick={onRefresh} disabled={busy}>
          <RefreshCw className="size-4" />{busy ? 'Membuat kode…' : 'Buat kode baru'}
        </Button>
      </CardContent>
    </Card>
  </div>
}

function KioskApp() {
  const [state, setState] = useState<KioskState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const requestCode = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/kiosk/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const body = await res.json() as (KioskState & { error?: string })
      if (!res.ok) { setError(body.error ?? 'Gagal membuat kode pemasangan.'); return }
      setState(body)
    } catch {
      setError('Tidak dapat terhubung ke server.')
    } finally {
      setBusy(false)
    }
  }, [])

  const checkState = useCallback(async () => {
    try {
      const res = await fetch('/api/kiosk/state', { cache: 'no-store' })
      if (!res.ok) return
      const next = await res.json() as KioskState
      if (next.status === 'new') {
        await requestCode()
      } else {
        setState(next)
      }
    } catch { /* retry on next poll */ }
  }, [requestCode])

  useEffect(() => { void checkState() }, [checkState])

  useEffect(() => {
    if (state?.status !== 'pending') return
    const timer = setInterval(() => void checkState(), 3000)
    return () => clearInterval(timer)
  }, [state?.status, checkState])

  const handleRevoked = useCallback(() => {
    setState(null)
    void requestCode()
  }, [requestCode])

  if (state?.status === 'paired') {
    if (state.screen.kind === 'kitchen') {
      return <>
        <KitchenDisplay
          screenName={state.screen.name}
          outletName={state.screen.outletName}
          outletCode={state.screen.outletCode}
          onRevoked={handleRevoked}
        />
        <Toaster position="top-center" />
      </>
    }
    if (state.screen.kind === 'waiter') {
      return <>
        <WaiterDisplay
          screenName={state.screen.name}
          outletName={state.screen.outletName}
          outletCode={state.screen.outletCode}
          onRevoked={handleRevoked}
        />
        <Toaster position="top-center" />
      </>
    }
    return <CustomerDisplay outletName={state.screen.outletName} onRevoked={handleRevoked} />
  }

  return <PairingScreen
    code={state?.status === 'pending' ? state.code : null}
    expiresAt={state?.status === 'pending' ? state.expiresAt : null}
    busy={busy}
    error={error}
    onRefresh={() => void requestCode()}
  />
}

const root = document.getElementById('spa-root')
if (root) createRoot(root).render(<KioskApp />)
